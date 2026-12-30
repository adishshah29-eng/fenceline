# drone/

Adish's half: the simulated drone, the virtual site and the dashboard.

| File | What it's for |
|---|---|
| `AGENTS.md` | Rules for the AI editor in this folder |
| `TASKS.md` | What to build, in order |
| `MAVLINK.md` | How our commands become drone commands |
| `.env.example` | Settings to copy into `.env` |

Planned layout:

```
drone/
  api/            Python: FastAPI, sessions, safety
    mavlink/      pymavlink code
    world/        people, vehicles, scenes
  dashboard/      TypeScript: Three.js, live view, trigger page
  assets/         Blender files and CREDITS.md
  tests/
```

Add the commands to install, run and test here once D5 works.
