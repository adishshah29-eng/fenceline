# Fenceline

**A security drone you talk to by phone.** When an alarm goes off at a large site, the drone flies there and calls the guard. He tells it what to do in plain speech.

Built for the Twilio Voice AI Hackathon, Track 1. The drone is simulated.

> Status: planning. No application code yet.

## How it works

```
Guard's phone <-> Twilio <-> agent/ --commands--> drone/ --MAVLink--> simulated drone
                                                    |
                                                    +--> live 3D view in the browser
```

## Who builds what

| | Adish | Sara |
|---|---|---|
| **Folder** | `drone/` | `agent/` |
| **Branch** | `adish` | `sara` |
| **Editor** | Claude Code | Antigravity |
| **Builds** | Drone, virtual site, 3D dashboard | Phone calls, AI agent, safety confirmations |
| **Start with** | [`drone/TASKS.md`](drone/TASKS.md) | [`agent/TASKS.md`](agent/TASKS.md) |

## Start here

1. Follow "First time" in [`docs/GIT_WORKFLOW.md`](docs/GIT_WORKFLOW.md).
2. Read [`shared/API.md`](shared/API.md) together and agree on it.
3. Open your own `TASKS.md` and start at the top.

## All the documents

| File | What it's for |
|---|---|
| [`docs/PROJECT_PLAN.md`](docs/PROJECT_PLAN.md) | Idea, scope, schedule, video script, submission checklist |
| [`docs/TECH_STACK.md`](docs/TECH_STACK.md) | Tools and why we chose them |
| [`docs/GIT_WORKFLOW.md`](docs/GIT_WORKFLOW.md) | Branches, merging and fixing mistakes |
| [`shared/API.md`](shared/API.md) | How the two halves talk |
| [`AGENTS.md`](AGENTS.md) | Rules for both AI editors |
| [`CLAUDE.md`](CLAUDE.md) | Extra notes for Claude Code |
| [`.agents/rules/sara-workspace.md`](.agents/rules/sara-workspace.md) | Extra notes for Antigravity |

## Licence

[MIT](LICENSE)
