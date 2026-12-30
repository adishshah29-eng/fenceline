# Tech stack

Both halves use Python and FastAPI, so each of you can read the other's code.

| Part | Choice | Why |
|---|---|---|
| **Drone commands** | pymavlink | Speaks MAVLink, the language real drones use |
| **Flight** | ArduPilot SITL (ArduCopter) | A real autopilot in simulation, so movement looks believable |
| **Drone API** | Python 3.12, FastAPI | Works directly with pymavlink |
| **3D view** | Three.js, TypeScript, Vite | Runs in any browser, so judges install nothing |
| **3D models** | Blender, exported as `.glb` | Small files that Three.js loads directly |
| **Voice** | Twilio Conversation Relay | Handles speech, voices and interruptions |
| **Agent API** | Python 3.12, FastAPI, Twilio's Python library | Good WebSocket support |
| **Language model** | One fast model with tool calling and streaming | Kept behind one file, so you can switch it |
| **Storage** | SQLite, only when needed | No server to run |
| **Tests** | pytest, jsonschema | Same tools on both sides |

## Decisions and reasons

**pymavlink stays inside `drone/`.** Sara's agent sends simple commands such as "go to main gate" over HTTP. Adish's API turns them into MAVLink. She never needs to learn MAVLink, and safety checks can't be skipped.

**The simulator handles flight, not people.** ArduPilot knows only about the drone. People, the truck and "what the drone sees" are our own code.

**No Gazebo.** It gives more realistic physics and cameras, but it's heavy to install and host. Three.js already gives us the picture.

**No agent framework at first.** One model with six tools doesn't need LangGraph. Fewer layers also means faster replies on a call.

**Model choice is Sara's.** Test two fast models on the same 20 sentences. Pick by correct commands first, then speed. Good starting points are the small, fast models from Anthropic or Google.

## Windows

ArduPilot's simulator needs Linux. On Windows, run it in WSL2 or Docker. Everything else can run normally.

## Hosting

Decide by 19 January. You need:
- Always-on servers, because sleeping free plans would make the first call fail
- WebSocket support and `https`
- Docker for the drone side, because of the simulator
- The dashboard can go on any static host

Test how much memory one simulator uses before choosing a plan, then set `MAX_SESSIONS`.

## Adding something new

Your own folder: tell the other person. Anything both sides need: agree first, then update this file on a `shared/...` branch.
