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
3. Copy `.env.example` to `.env` and set `ARDUCOPTER_PATH` to that `.exe`. Set `DRONE_API_KEY` to a long random string. Sara needs the same one.

## Run the API

```powershell
.venv\Scripts\python -m api.main
```

Then open http://localhost:8001/test for a page with one button per command. It asks for the `DRONE_API_KEY` from your `.env`. Stop the server with Ctrl+C, which also stops the simulator.

**Play a pretend call** sends a short conversation to `/events`, as Sara's agent will, so you can see it on the 3D page. It doesn't move the drone.

"Follow truck" is refused for now. It arrives with task D13.

| File | What it does |
|---|---|
| `api/main.py` | The web addresses from `shared/API.md` |
| `api/session.py` | One incident: takes commands, runs them, reports the state |
| `api/safety.py` | Decides whether an action is allowed |
| `api/mavlink/link.py` | Talks to the drone |
| `api/world/scene.py` | Where the people and the truck are, and what they do |
| `api/world/camera.py` | What the drone can see. This is all the voice agent is told |

## People and distance

- The drone stops 25 m from people when it arrives. Each "get closer" is 5 m, and it never plans to go nearer than 16 m, so it stays outside the 15 m limit even if it drifts a little.
- It keeps that distance from the whole route a person walks, so nobody can walk up to it.
- The camera sees 45 m ahead, but tells what people are doing only within 24 m. Buildings don't block its view.

## See it in 3D

Needs Node.js 22.18 or newer. Install once, in the `dashboard` folder:

```powershell
npm install
```

Keep the API running, and in a second terminal in the `dashboard` folder run:

```powershell
npm run dev
```

Trigger an alarm on the test page, then press **Open 3D view**. The link works only for that session.

| File | What it does |
|---|---|
| `dashboard/src/stream.ts` | Listens to the live stream |
| `dashboard/src/convert.ts` | Turns site positions into 3D positions |
| `dashboard/src/site.ts` | Draws the solar farm from `shared/zones.json` |
| `dashboard/src/drone.ts` | Draws and moves the drone |
| `dashboard/src/actors.ts` | Draws the people and the truck |
| `dashboard/src/call.ts` | Shows the phone call: its status and what was said |
| `dashboard/src/main.ts` | Cameras, lights and the status panel |

## Fly without the API

Visits all five zones and comes home. It starts and stops the simulator itself.

```powershell
.venv\Scripts\python -m scripts.visit_zones --speedup 4
```

## Test

```powershell
.venv\Scripts\python -m pytest
.venv\Scripts\python -m pytest -m sitl -s
```

The first uses a pretend drone. The second flies the real simulator and takes about two minutes. Close the API first, because both use the same simulator port.

For the dashboard, in its folder: `npm test`, then `npm run build`, which also checks the types.
