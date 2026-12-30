# drone/ rules (Adish, Claude Code)

This folder makes the drone fly and puts it on screen. The root `AGENTS.md` still applies.

## What this folder owns

- `api/`: the drone API from `shared/API.md`, in Python
- `api/mavlink/`: all pymavlink code. Nothing outside this folder imports pymavlink
- `api/world/`: people, vehicles, alarm scenes and what the drone can see
- `dashboard/`: 3D view, live transcript and trigger page
- `assets/`: Blender source files. Exported `.glb` files go in `dashboard/public/models/`

It does **not** own phone calls, Twilio, the language model or speech. If a task needs those, it belongs to Sara.

## How it fits together

```
agent (Sara) --HTTP--> drone API --pymavlink--> ArduPilot simulator
                          |
                          +--WebSocket--> dashboard (Three.js)
```

- ArduPilot's simulator (SITL) works out how the drone flies.
- `world/` works out where people and vehicles are. SITL knows nothing about them.
- The API joins both and sends one live stream.

## Rules for flying code

- Connect only to the simulator. Refuse to start if `MAVLINK_URL` isn't a local or container address.
- Check boundary, altitude, distance and battery in `api/safety.py` before any MAVLink message goes out. Read limits from `shared/zones.json`.
- `hold_position` jumps ahead of every other command.
- One task reads MAVLink messages for each connection. Nothing else calls `recv_match`.
- Never use `time.sleep` in API code, because it freezes every session.
- Always wait for the acknowledgement of a command, with a timeout.
- MAVLink's `z` points **down**. Convert in one place only, `api/mavlink/convert.py`, and test it.
- See `MAVLINK.md` for the exact messages.

## Rules for the dashboard

- TypeScript, Vite and plain Three.js. No React unless Adish asks for it.
- It only shows what the live stream says. It never decides where the drone is.
- Stream updates arrive 5 times a second. Smooth the movement between them.
- Three.js uses `y` as up. Site `(x, y, altitude)` becomes Three.js `(x, altitude, -y)`. Convert in one place only.
- Never put `DRONE_API_KEY` in dashboard code. Anyone can read it there.
- Keep each `.glb` under 2 MB and the whole scene smooth on an ordinary laptop.
- Use only models we made or whose licence allows it. List each one in `assets/CREDITS.md`.
- Always show the word "Simulated" on the 3D view.

## Tests

- `pytest` for the API. Use a fake MAVLink connection so tests run without the simulator.
- Check API answers against `shared/schemas/`.
- Mark tests that need the real simulator with `@pytest.mark.sitl`, so they can be skipped.
