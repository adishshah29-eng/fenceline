# drone/

Adish's half: the simulated drone, the virtual site and the dashboard.

| File | What it's for |
|---|---|
| `AGENTS.md` | Rules for the AI editor in this folder |
| `TASKS.md` | What to build, in order |
| `MAVLINK.md` | How our commands become drone commands |
| `REUSED.md` | What existed before the hackathon |
| `.env.example` | Settings to copy into `.env` |

Planned layout:

```
drone/
  api/            Python: FastAPI, sessions, safety
    mavlink/      pymavlink code
    world/        people, vehicles, scenes
  sim/            settings for the simulated drone
  scripts/        small programs to run by hand
  dashboard/      TypeScript: Three.js, live view, trigger page
  assets/         Blender files and CREDITS.md
  tests/
```

## Set up (Windows)

Run these in the `drone` folder.

1. Install the Python packages:

   ```powershell
   py -m venv .venv
   .venv\Scripts\python -m pip install -r requirements.txt
   ```

2. Get the ArduCopter simulator. Download the files in https://firmware.ardupilot.org/Tools/MissionPlanner/sitl/CopterStable/ into one folder outside this repo, and rename `ArduCopter.elf` to `ArduCopter.exe`.
3. Copy `.env.example` to `.env` and set `ARDUCOPTER_PATH` to that `.exe`.

## Fly

Visits all five zones and comes home. It starts and stops the simulator itself.

```powershell
.venv\Scripts\python -m scripts.visit_zones --speedup 4
```

## Test

```powershell
.venv\Scripts\python -m pytest
.venv\Scripts\python -m pytest -m sitl -s
```

The first uses a pretend drone. The second flies the real simulator and takes about a minute.
