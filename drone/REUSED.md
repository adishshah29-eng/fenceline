# What we reused

The hackathon asks what existed before and what was added for it.
Fenceline started on 30 December 2026. Everything not listed here was written for it.

| Part | Where it came from | Dates there | In Fenceline | Status |
|---|---|---|---|---|
| Drone connection: reading telemetry, take off, go to a point, change mode | Adish's own test tool, `Nidar/sitl/viewer/server.py` | 3-9 Dec 2026 | `api/mavlink/link.py`. Same approach, rewritten for one drone in local metres, with checked replies | Used |
| Starting the simulator from Python | Same file | 3-9 Dec 2026 | `api/mavlink/simulator.py` | Used |
| 3D scene, flight trail, follow cameras | Adish's own test tool, `Nidar/sitl/viewer/web/src/main.js` | 3-9 Dec 2026 | `dashboard/src/drone.ts` and `main.ts`. Spinning rotors, trail and follow camera adapted to TypeScript for one drone. The daytime world, people, truck and dog are new and drawn in code | Used |
| People and the pretend camera | Adish's own test tool, `Nidar/sitl/viewer/world.py` | 9 Dec 2026 | `api/world/`. Only the idea of a pretend camera. The code is new and much simpler | Idea |
| Shape of the drone | Adish's own CAD drawing of a drone | Add the date | `dashboard/src/drone-model.ts`. Rebuilt in code from the drawing. Propellers and camera added | Used |
| 3D drone model, `rescueswarm_drone.glb` | Adish's Nidar project | 9 Dec 2026 | Used in the first commits, then replaced by the row above | Removed |

## Other people's software

| Software | Licence | How we use it |
|---|---|---|
| ArduPilot (ArduCopter simulator) | GPL-3.0 | Runs as a separate program. Not copied into this repo |
| pymavlink | LGPL-3.0 | Installed with pip |
| Three.js | MIT | Installed with npm. Draws the 3D view |

## Not used

No code comes from the RescueSwarm repo, which Adish shares with a teammate.
