# API contract, version 1

This is the only agreement between `drone/` and `agent/`.
**Status: draft. Adish and Sara both need to read it and agree before coding starts.**

Change it only on a `shared/...` branch, with a yes from both. Update `schemas/` and `examples/` in the same change.

## 1. Who serves what

| Service | Owner | Local address | Called by |
|---|---|---|---|
| Drone API | Adish | `http://localhost:8001` | Agent, dashboard |
| Agent API | Sara | `http://localhost:8000` | Dashboard |
| Dashboard | Adish | `http://localhost:5173` | Guard, judges |

## 2. What happens in one incident

1. A judge fills in the trigger page. The dashboard sends `POST /v1/calls` to the **agent**.
2. The agent checks the access code, consent and limits, then sends `POST /v1/sessions` to the **drone**.
3. The drone starts flying to the alarm zone straight away.
4. The agent places the phone call and answers the dashboard with a `session_id` and `view_token`.
5. The dashboard opens the drone's live stream and shows the flight.
6. The guard speaks. The agent sends commands to the drone.
7. The agent also listens to the live stream, so it can say "I'm there" when the drone arrives.
8. The agent posts transcript lines to the drone API, which passes them to the dashboard.

## 3. Shared rules

- JSON everywhere, with `snake_case` names.
- Times are UTC in ISO 8601, such as `2027-01-14T18:30:00Z`.
- Distances are metres, speeds are metres per second, battery is 0 to 100.
- Position is measured from the home pad: `x` is east, `y` is north, `altitude` is up.
- Zone names, positions and the site boundary live in `shared/zones.json`. Never hard-code them.
- Unknown extra fields must be ignored, not rejected.

### Access

| Caller | How it proves itself |
|---|---|
| Agent to drone | Header `X-Fenceline-Key`, from the `DRONE_API_KEY` variable |
| Dashboard to live stream | `view_token` in the address. Read-only, for one session |
| Dashboard to agent | `access_code` in the request body |

The dashboard must never contain `DRONE_API_KEY`.

## 4. Drone API (Adish builds this)

### `POST /v1/sessions`
Starts a private world and sends the drone to the alarm.

```json
{ "scenario": "cable_theft" }
```

Returns `201`:

```json
{ "session_id": "ses_7f3a", "view_token": "vt_91c2", "scenario": "cable_theft", "alarm_zone": "north_fence" }
```

Scenarios: `cable_theft`, `stray_dog`, `worker_down`. Only `cable_theft` is needed for the first version.

### `POST /v1/sessions/{session_id}/commands`

```json
{
  "command_id": "cmd_001",
  "action": "go_to_zone",
  "params": { "zone": "main_gate" },
  "source": "voice",
  "confirmed": false
}
```

| `action` | `params` | `confirmed` must be true? |
|---|---|---|
| `go_to_zone` | `{ "zone": "..." }` | No |
| `adjust_distance` | `{ "direction": "closer" }` or `"farther"` | No |
| `hold_position` | `{}` | No |
| `return_home` | `{}` | No |
| `follow_target` | `{ "target_id": "..." }` | **Yes** |

- `source` is `voice`, `keypad` or `system`.
- Returns `202` with `{ "command_id": "cmd_001", "status": "accepted" }`. This means the drone **started**, not that it finished.
- Completion arrives on the live stream as `command_completed` or `command_failed`.
- A new movement command replaces the current one. The old one ends as `command_failed` with code `replaced`.
- Sending the same `command_id` twice returns the first answer and does nothing new.
- `hold_position` must always be accepted while the session exists.

### `GET /v1/sessions/{session_id}/state`

```json
{
  "session_id": "ses_7f3a",
  "mode": "holding",
  "position": { "x": 18.2, "y": 41.0, "altitude": 25.0 },
  "heading": 12,
  "speed": 0.0,
  "battery": 86,
  "zone": "north_fence",
  "target_id": null,
  "updated_at": "2027-01-14T18:30:12Z"
}
```

`mode` is one of `starting`, `taking_off`, `flying`, `holding`, `following`, `returning`, `landed`, `error`. `zone` is `null` between zones.

### `GET /v1/sessions/{session_id}/scene`
What the drone can see right now.

```json
{
  "session_id": "ses_7f3a",
  "source": "simulator",
  "objects": [
    { "target_id": "person_1", "type": "person", "activity": "carrying cable", "distance": 24.5, "confidence": 0.93 },
    { "target_id": "truck_1", "type": "truck", "activity": "parked", "distance": 31.0, "confidence": 0.97 }
  ],
  "updated_at": "2027-01-14T18:30:12Z"
}
```

`type` is `person`, `truck`, `car` or `dog`. The agent must not say anything that isn't in this answer.
`activity` may be `unknown`, for example when the drone is too far away.

### `POST /v1/sessions/{session_id}/events`
The agent reports what is happening on the call. The drone API passes it to the dashboard. Returns `202`.

```json
{ "type": "transcript", "data": { "speaker": "guard", "text": "Get closer." } }
```

| `type` | `data` |
|---|---|
| `transcript` | `{ "speaker": "agent" or "guard", "text": "..." }` |
| `call_status` | `{ "status": "ringing", "answered", "ended", "failed" or "no_answer" }` |

### `WS /v1/sessions/{session_id}/stream?view_token=...`
Live updates. The agent may use `X-Fenceline-Key` instead of the token.

Every message has the same shape:

```json
{ "type": "command_completed", "at": "2027-01-14T18:30:20Z", "data": { "command_id": "cmd_001", "action": "go_to_zone" } }
```

| `type` | When | `data` |
|---|---|---|
| `state` | 5 times a second | Same as `GET /state` |
| `actors` | 5 times a second | `{ "actors": [{ "target_id", "type", "x", "y", "heading", "activity" }] }`, for drawing the 3D scene |
| `arrived` | Reached the alarm zone or a requested zone | `{ "zone": "north_fence" }` |
| `command_completed` | A command finished | `{ "command_id", "action" }` |
| `command_failed` | A command stopped early | `{ "command_id", "action", "code", "message" }` |
| `warning` | Something the guard should hear | `{ "code": "low_battery" or "boundary_reached" or "target_lost", "message": "..." }` |
| `transcript` | Passed on from the agent | As above |
| `call_status` | Passed on from the agent | As above |
| `session_ended` | World closed | `{}` |

The agent must ignore `actors`. It shows things the drone may not be able to see.

### `DELETE /v1/sessions/{session_id}`
Closes the world. Returns `204`. Sessions also close by themselves after 10 minutes.

### `GET /healthz`
Returns `200` with `{ "status": "ok" }`.

## 5. Agent API (Sara builds this)

### `POST /v1/calls`

```json
{ "phone": "+12025550123", "access_code": "...", "consent": true, "scenario": "cable_theft" }
```

Returns `202`:

```json
{ "call_id": "call_52b0", "session_id": "ses_7f3a", "view_token": "vt_91c2" }
```

`phone` uses the international format with `+` and country code. If the call can't be placed, the agent closes the drone session it opened.

### `GET /v1/calls/{call_id}`
Returns `{ "call_id": "...", "session_id": "...", "status": "ringing" }`, with the same statuses as `call_status`.

### `GET /healthz`
Returns `200` with `{ "status": "ok" }`.

Twilio's own webhooks are private to `agent/` and aren't part of this contract.

### Calls that judges start by dialling in
The agent creates the session itself with `cable_theft`. There's no dashboard link for that caller in version 1.

## 6. Errors

Every error, from both services:

```json
{ "error": { "code": "outside_boundary", "message": "That position is outside the site." } }
```

| HTTP | `code` | Service | What the agent should do |
|---|---|---|---|
| 401 | `unauthorized` | Drone | Log it. Say there's a technical problem |
| 404 | `session_not_found` | Drone | End the call politely |
| 404 | `target_not_found` | Drone | Ask which person or vehicle |
| 409 | `outside_boundary` | Drone | Explain the site limit |
| 409 | `confirmation_required` | Drone | Ask for a clear yes |
| 409 | `low_battery` | Drone | Say the drone is returning home |
| 422 | `unknown_zone` | Drone | Offer the real zone names |
| 422 | `invalid_command` | Drone | Log it. Ask the guard to repeat |
| 503 | `drone_unavailable` | Drone | Say the drone can't fly right now |
| 401 | `bad_access_code` | Agent | Dashboard shows the message |
| 403 | `country_not_allowed` | Agent | Dashboard shows the message |
| 422 | `consent_required` | Agent | Dashboard highlights the consent box |
| 422 | `invalid_phone` | Agent | Dashboard highlights the number |
| 429 | `call_limit_reached` | Agent | Dashboard shows the message |

`command_failed` uses `replaced`, `target_lost`, `outside_boundary`, `low_battery` or `drone_unavailable`.

## 7. Safety limits

Both sides check these. The drone API has the final say. Values are in `zones.json`.

| Limit | Value |
|---|---|
| Site boundary | Rectangle in `zones.json` |
| Lowest / highest altitude | 15 m / 50 m |
| Closest horizontal distance to a person | 15 m |
| Return home when battery reaches | 20 |

The drone always stops at least 15 m from any person, including when it arrives at a zone.
If people are at or near the zone, it stops before reaching the middle. It still sends `arrived`, and `zone` in `/state` is still that zone.

If `adjust_distance` would go below the closest distance, the drone stops at the limit and the command still completes.

## 8. Agreement

| Person | Agreed on |
|---|---|
| Adish | |
| Sara | |
