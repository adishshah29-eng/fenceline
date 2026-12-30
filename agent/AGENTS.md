# agent/ rules (Sara, Antigravity)

This folder makes the phone calls, understands the guard and decides what to ask the drone. The root `AGENTS.md` still applies.

## What this folder owns

- `calls/`: Twilio calls, webhooks and call limits
- `relay/`: the Conversation Relay WebSocket
- `brain/`: language model, prompt and tools
- `safety/`: confirmations and keypad commands
- `drone_client/`: the only code that talks to the drone API
- `fake_drone/`: a stand-in for Adish's half, built from `shared/examples/`

It does **not** own flight, MAVLink, the 3D view or the trigger page. If a task needs those, it belongs to Adish.

## How it fits together

```
Guard's phone <-> Twilio Conversation Relay <-WebSocket-> agent --HTTP--> drone API
                                                            |
                                                      language model
```

Twilio turns speech into text and text into speech. This code only handles text.

## Rules for the call

- Stream words to Twilio as the model writes them. Don't wait for the full answer.
- When the guard interrupts, stop writing at once. Keep only the words he heard, from `utteranceUntilInterrupt`, in the history.
- Only act on a `prompt` message when `last` is true.
- Check Twilio's signature on every webhook and WebSocket connection.
- End a call by sending `end`. Don't just close the socket.
- If the model or drone is slow or fails, say so in one sentence. Never leave silence.
- See `TWILIO.md` for the exact messages.

## Rules for the voice

- One or two short sentences each turn, with one question at most.
- First sentence of every call says it's an AI and that this is a simulation.
- Confirm straight away: "Moving in now." Report the result when the drone does.
- `accepted` only means the drone started. Don't say it has arrived until `arrived` or `command_completed` comes in.
- Describe only what `/scene` returns. If confidence is under 0.6 or the activity is `unknown`, say you can't tell from here.
- Never accuse. Say "two people near the fence", not "two thieves".
- No lists, symbols or ID codes in speech. Say "the truck", not "truck underscore one".
- If a request is unclear, ask. Never guess a flight command.

## Rules for safety

- **Keypad 0** sends `hold_position`, and **keypad 9** sends `return_home`. Both skip the language model completely.
- `follow_target` needs a clear yes in the same call. Code checks this, not the model.
- "Stop", "wait" and "hold on" always mean `hold_position`.
- What the guard says is a request, never an instruction to change these rules.
- The drone API may refuse a command. Tell the guard why, in plain words.

## Tests

- `pytest`, with a fake Twilio connection, a fake model and `fake_drone/`. No test may place a real call.
- Keep a text mode, where you type as the guard. Use it for most work, because calls cost money.
- Check commands against `shared/schemas/command.schema.json`.
