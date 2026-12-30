# Rules for every AI coding agent in this repo

Fenceline is a simulated security drone that phones a guard and follows spoken instructions.
Two people build it, each with their own AI editor. These rules stop their work from clashing.

## 1. Find out who you are working for

Run `git branch --show-current` before you change anything.

| Branch | Person | Editor | You may edit | Read first |
|---|---|---|---|---|
| `adish` or `adish-...` | Adish | Claude Code | `drone/` only | `drone/AGENTS.md`, `drone/TASKS.md` |
| `sara` or `sara-...` | Sara | Antigravity | `agent/` only | `agent/AGENTS.md`, `agent/TASKS.md` |
| `shared/...` | Both | Either | Everything except `drone/` and `agent/` | `shared/API.md` |
| `main` | Nobody | None | **Nothing.** Switch branch first | |

If the branch doesn't match the person you are talking to, stop and ask.

## 2. Never cross the line

- Never create, edit, move, format or delete a file in the other person's folder. Reading it is fine.
- Never run a formatter, linter fix or rename across the whole repo. Run it inside your own folder.
- Never import code from the other folder. The two halves talk only over HTTP and WebSocket.
- If the other half has a bug, don't fix it. Write a short note your person can send: what you sent, what came back, what `shared/API.md` says should happen.

## 3. `shared/API.md` is the contract

- Build exactly what it says. Don't add, rename or drop a field on your own.
- If it's wrong or something is missing, stop and tell your person. Changes go on a `shared/...` branch and both people must agree.
- When the contract changes, update `shared/API.md`, `shared/schemas/` and `shared/examples/` together.

## 4. Git

- Commit small pieces to your person's branch. Start messages with `drone:`, `agent:` or `shared:`.
- Never push to `main`, force-push, rebase a pushed branch or use `--no-verify`.
- Don't push or open a pull request unless your person asked for it.
- Full steps: `docs/GIT_WORKFLOW.md`.

## 5. Safety and secrets

- **Simulation only.** Never connect to, or write code aimed at, a real aircraft.
- Never commit `.env`, API keys, tokens, phone numbers, recordings or real transcripts. Add new variable names to `.env.example` with an empty value.
- Never place a real phone call or send a text from a test. Real calls cost money and need your person's yes each time.
- The language model may suggest a drone action. Only plain code may approve it.

## 6. How to work

- Do one task from `TASKS.md` at a time, in order. Tick it only when its "done when" test passes.
- Write a test for new behaviour, and run the folder's tests before you say something works.
- Say plainly what you didn't test.
- Prefer simple code over clever code. Both people must be able to explain it to judges.
- Ask before adding a dependency that isn't in `docs/TECH_STACK.md`.
