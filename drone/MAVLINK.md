# MAVLink guide

How each command in `shared/API.md` becomes MAVLink messages through pymavlink.
Function names were checked against pymavlink 2.4.50. All rows except **Speed** were flown in the simulator. We don't use Speed yet, so it hasn't been tested.

## The simulator

ArduPilot SITL is a real autopilot program running on a computer with a pretend drone. Run it as a separate program next to our API.

On Windows, `api/mavlink/simulator.py` starts the ready-made Windows version. See `README.md`.

From an ArduPilot source folder, on Linux or in WSL2:

```
sim_vehicle.py -v ArduCopter --no-mavproxy
```

Then connect to `tcp:127.0.0.1:5760`.

Without MAVProxy, only one program can use that port. Close other ground station apps first.

## Command map

| Our command | MAVLink |
|---|---|
| Take off | Mode `GUIDED`, arm, then `MAV_CMD_NAV_TAKEOFF` with altitude in `param7` |
| `go_to_zone` | `SET_POSITION_TARGET_LOCAL_NED`, position only |
| `adjust_distance` | Work out a new point on the line to the nearest person, then the same message |
| `hold_position` | Mode `BRAKE` first, for a quick stop. Go back to `GUIDED` before the next move |
| `return_home` | Mode `RTL` |
| `follow_target` | Send a new position target about twice a second as the target moves |
| Face a point | The heading goes in the same `SET_POSITION_TARGET_LOCAL_NED` message, in radians |
| Speed | `MAV_CMD_DO_CHANGE_SPEED` |

## Useful numbers

| Name | Value |
|---|---|
| Position-only `type_mask` | `3576` |
| Velocity-only `type_mask` | `3527` |
| `MAV_FRAME_LOCAL_NED` | `1` |
| Copter modes | `GUIDED` 4, `LOITER` 5, `RTL` 6, `BRAKE` 17 |

Velocity commands must be sent again at least once a second. The vehicle stops if they go quiet for about 3 seconds.

## Coordinates: the easiest thing to get wrong

Local NED means north, east, **down**. Our site uses east, north, up.

| Site | MAVLink |
|---|---|
| `y` (north) | `x` |
| `x` (east) | `y` |
| `altitude` (up) | `-z` |

So 25 m up is `z = -25`. Local NED is measured from where the simulator started, so start it on the home pad.

## Shape of the code

```python
from pymavlink import mavutil

link = mavutil.mavlink_connection("tcp:127.0.0.1:5760")
link.wait_heartbeat(timeout=30)
link.set_mode_apm("GUIDED")


def go_to(east: float, north: float, up: float) -> None:
    link.mav.set_position_target_local_ned_send(
        0, link.target_system, link.target_component,
        mavutil.mavlink.MAV_FRAME_LOCAL_NED, 3576,
        north, east, -up,
        0, 0, 0, 0, 0, 0, 0, 0,
    )
```

pymavlink waits (blocks) while it reads. Run the reader in its own thread and pass messages to the FastAPI side through a queue.

## Things that usually go wrong

| Problem | Likely cause |
|---|---|
| Won't arm | The simulator is still getting its GPS position. Wait and try again |
| Arms, then disarms | Takeoff wasn't sent soon enough after arming |
| Ignores position targets | Not in `GUIDED` mode, or still on the ground |
| Flies underground or sideways | `z` sign or x/y swapped |
| No position messages | Ask for them with `MAV_CMD_SET_MESSAGE_INTERVAL` |

## Licences

ArduPilot is GPL and pymavlink is LGPL. Run ArduPilot as its own program and don't copy its source into this MIT repo.

## Sources

- https://ardupilot.org/dev/docs/copter-commands-in-guided-mode.html
- https://ardupilot.org/dev/docs/copter-sitl-mavproxy-tutorial.html
- https://mavlink.io/en/mavgen_python/
