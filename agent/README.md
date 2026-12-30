# agent/

Sara's half: phone calls, understanding speech and choosing drone commands.

| File | What it's for |
|---|---|
| `AGENTS.md` | Rules for the AI editor in this folder |
| `TASKS.md` | What to build, in order |
| `TWILIO.md` | Twilio setup, messages and prices |
| `.env.example` | Settings to copy into `.env` |

Planned layout:

```
agent/
  calls/          Twilio calls, webhooks, limits
  relay/          Conversation Relay WebSocket
  brain/          language model, prompt, tools
  safety/         confirmations and keypad
  drone_client/   talks to the drone API
  fake_drone/     stands in for Adish's half
  tests/
```

Add the commands to install, run and test here once S4 works.
