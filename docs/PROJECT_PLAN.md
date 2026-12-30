# Fenceline: a security drone you talk to by phone

> Working name. Twilio Voice AI Hackathon, **Track 1: The Voice AI Agent**.
> Status: idea and build plan. Nothing in this file has been built yet.
>
> This file explains the idea, schedule and submission. For details, follow `shared/API.md`, `docs/TECH_STACK.md` and each person's `TASKS.md`. If they disagree with this file, they win.

## 1. One-line pitch

When an alarm goes off at a large site, a drone flies to it and **phones the guard**. He tells it what to do in plain speech, with no app, controller or pilot training.

## 2. The problem

Large sites such as solar farms, warehouses and construction yards often have very few guards at night. When a sensor trips at the far fence, the guard has two poor choices: walk there alone in the dark without knowing what's there, or ignore it.

Drones can help, but they are normally run from a screen or controller by someone trained to use one. A guard who is walking, holding a torch or driving can still take a phone call.

**Primary user:** a night guard working alone or in a small team.
**Buyer:** the security company or site owner.

**To validate:** talk to 2 or 3 guards or site managers. Ask how many people work at night, how many alarms are false, and what they do when one goes off. Real quotes will make the submission stronger.

## 3. What happens on a call

1. A sensor trips at the north fence.
2. The drone takes off and heads there. At the same moment, the guard's phone rings.
3. The conversation starts:

> **Agent:** This is Fenceline, the AI drone for your site. Motion at the north fence. I'm on my way, about ten seconds out.
> **Agent:** I'm there. I can see two people and a truck.
> **Guard:** Get closer. What are they doing?
> **Agent:** Moving in. They're loading something into the truck. It looks like cable.
> **Guard:** Okay, follow the tr... no wait, call my supervisor first.
> **Agent:** Calling your supervisor. I'll stay on the truck. Do you want me to follow it if it leaves?
> **Guard:** Yes.
> **Agent:** Confirmed. I'll follow it up to the site boundary.

4. After the call, the dashboard shows an incident report: timeline, transcript, flight path and snapshots.

The guard's change of mind halfway through is deliberate. It shows interruption handling, which the judges score.

## 4. Scope

### Must have (submit with only this if needed)
- [ ] "Trigger alarm" button that starts an outbound call
- [ ] Simulated drone that flies to the alarm zone
- [ ] Live web view of the 3D drone, transcript and drone status
- [ ] Five commands: go to a zone, get closer, describe what you see, hold position, return home
- [ ] Interruptions handled properly
- [ ] Keypad **0** makes the drone stop and hover at once
- [ ] A phone number people can also call directly

### Should have
- [ ] Follow a person or vehicle, inside the site boundary only
- [ ] Call the supervisor with a short spoken briefing
- [ ] Incident report after each call
- [ ] Three scenarios: intruders, a stray animal (false alarm), a worker who fell

### Could have
- [ ] Hindi, including switching language mid-call
- [ ] Vision model that describes rendered camera frames
- [ ] Text message with the report link

### Not in this version
- Flying a real drone
- Identifying people by face
- Weapons, chasing people beyond the site, or any physical action against a person
- Manual flying such as "left a bit", because phone delay makes it frustrating

## 5. Architecture

```
 Guard's phone
      |
 Twilio Conversation Relay        speech to text, text to speech
      |  WebSocket
 agent/  (Sara)                   understands, confirms, chooses a command
      |  HTTP
 drone/api  (Adish)               safety checks, people and vehicles
      |  pymavlink                      |  WebSocket
 ArduPilot simulator              drone/dashboard: 3D view and transcript
```

The trigger page is part of the dashboard. It asks the agent to start a call.

Conversation Relay handles speech and interruptions, so our server only exchanges text. Agent Connect is the other recommended option. It adds memory and messaging, which this version doesn't need.

Tools and reasons: `docs/TECH_STACK.md`.

## 6. Twilio details

See `agent/TWILIO.md`.

## 7. Agent tools

| Tool | Inputs | Needs a spoken yes? |
|---|---|---|
| `go_to_zone` | zone name | No |
| `adjust_distance` | closer / farther | No |
| `describe_scene` | none | No |
| `hold_position` | none | No |
| `return_home` | none | No |
| `follow_target` | target ID | **Yes** |
| `call_supervisor` | reason | No, if the guard asked for it. Otherwise **yes** |
| `close_incident` | outcome | **Yes** |

### Voice behaviour
- One or two short sentences per turn, with one question at most.
- Say what it's doing straight away: "Moving in now." Then report the result.
- State only what the simulator or camera reports. If unsure: "I can't tell from here."
- Never accuse anyone. Say "two people near the fence", not "two thieves".
- Say it's an AI at the start of every call.
- If a command is unclear, ask. Never guess a flight action.

## 8. Safety layer

The LLM **suggests** actions. Plain code **decides** whether they happen.

| Rule | Behaviour |
|---|---|
| Site boundary | The drone can't cross it, even while following |
| Height limits | Fixed minimum and maximum |
| Distance from people | Fixed minimum. "Get closer" stops there |
| Low battery | Returns home and tells the guard |
| Keypad 0 | Skips the LLM: stop and hover |
| Keypad 9 | Skips the LLM: return home |
| Call drops | Hovers briefly, tries one callback, then returns home |
| Risky actions | Need a clear yes in the same call |

## 9. How the halves talk

See `shared/API.md`. Two points matter for the submission:

- **One world per call**, so two judges testing at once don't control the same drone.
- Scene descriptions come from the simulator's own list of objects. **Say this openly in the README.** A vision model is a later upgrade.

## 10. Testing access for judges

**Main route:** a web page where the judge enters a phone number, ticks a consent box and presses "Trigger alarm". The phone rings and the drone appears on the same page.

**Backup route:** a normal Twilio number that starts the same scenario when called.

A public button that makes phone calls can be abused, so it needs:
- [ ] An access code, shared only in the submission
- [ ] A limit on calls per number and per day
- [ ] A maximum call length, such as 4 minutes
- [ ] A list of allowed countries
- [ ] A daily spending cap and a low-balance alert
- [ ] Supervisor calls only to a number you control, or simulated on screen for judges

## 11. How it maps to the judging

The five criteria carry equal weight.

| Criterion | How Fenceline answers it |
|---|---|
| Technological implementation | Outbound and inbound calls, streaming, interruptions, keypad override, live tool control |
| Design | Short replies, instant acknowledgements, clear confirmations, graceful recovery |
| Potential impact | Gives a lone guard eyes on the problem before he walks into it |
| Innovation | The drone starts the call, and speech controls something that moves |
| Presentation | Phone audio beside a 3D drone obeying it |

## 12. Demo video (under 3 minutes)

| Time | What's on screen |
|---|---|
| 0:00-0:12 | Alarm flashes, the phone rings, the guard answers. No intro |
| 0:12-1:10 | Main scenario: fly, describe, move closer |
| 1:10-1:35 | Guard interrupts and changes his mind. The drone adapts |
| 1:35-1:50 | Guard presses 0. The drone stops instantly |
| 1:50-2:10 | Supervisor call and incident report |
| 2:10-2:35 | Simple diagram: what Twilio does and what the server does |
| 2:35-2:50 | Who it's for. State clearly that the drone is simulated |

Avoid copyrighted music and third-party logos.

## 13. Team split and build plan

The project splits at the drone API (`shared/API.md`). **Adish builds everything that moves or is seen. Sara builds everything that talks.** Neither has to wait for the other.

### Who owns what

| | Adish: drone and screen | Sara: voice and brain |
|---|---|---|
| **Builds** | Simulator link (pymavlink), site map, scenarios, 3D dashboard, trigger page | Twilio calls, Conversation Relay, LLM and tools, safety layer |
| **Folder and branch** | `drone/` on `adish` | `agent/` on `sara` |
| **Decides** | How the drone moves, and what it can see | What the drone is told to do, and whether it's allowed |
| **Safety part** | Simulator also refuses to cross the boundary or height limits | Boundary, confirmations, keypad 0 and 9 |
| **Judge access** | Page design, consent box, error messages | Call limits, access code check, spending cap |
| **Works alone using** | Test buttons that send the same commands as the agent | A fake simulator that returns fixed answers |
| **Submission** | Video recording and editing, screenshots, project page | README setup steps, architecture diagram, Twilio description |

**Done together:** the API agreement, joining the two halves, test calls, the video script and the final submission.

### Agree on this first
Read `shared/API.md` together and fill in the table at the end before either of you writes code. After that, change it only when both agree.

### Timeline

**Deadline: 26 January 2027, 6:30 am IST** (25 January, 5:00 pm Pacific).
**Team target: submit by 23 January.**

| Dates | Adish | Sara | Done when |
|---|---|---|---|
| 30 Dec - 3 Jan | Devpost entry, repo with licence, sort out which existing drone code to reuse | Join the Devpost team, Twilio account, credit request | `shared/API.md` is agreed |
| 4 - 7 Jan | Buffer | Buffer | |
| 8 - 10 Jan | Drone flies between zones using test buttons | A phone call can hold a basic conversation | Each half runs alone |
| 11 - 13 Jan | Alarm scenario, people, truck, live dashboard | LLM picks the right command, using the fake simulator | Both halves follow `shared/API.md` |
| 14 - 16 Jan | Show transcript and call status, fix joining issues | Connect to the real simulator, safety layer | **A phone call flies the drone** |
| 17 - 18 Jan | Follow target, "get closer", second scenario | Interruptions, dropped calls, keypad 0 | 10 test calls with no serious failure |
| 19 - 20 Jan | Trigger page, simulator and dashboard hosting | Call limits, agent hosting | A friend can test it without help |
| 21 - 22 Jan | Record and edit the video | README, diagram, description | Everything is ready to submit |
| 23 Jan | Submit together | Submit together | |
| 24 - 25 Jan | Spare time for fixes | Spare time for fixes | |

### Working rules
- One 15-minute call a day: what's done, what's next, what's stuck.
- Follow `docs/GIT_WORKFLOW.md`. Merge on 10, 13, 16, 20 and 22 January, not only at the end.
- The `main` branch must always run.
- Stuck for more than two hours? Ask the other person.
- Never put API keys in the public repo.
- Each person should be able to explain the other half in two minutes.

**If it slips:** drop Hindi first, then target following, then the supervisor call. Never drop interruptions, keypad 0 or the live view.

## 14. Test checklist

- [ ] Guard talks over the agent mid-sentence
- [ ] Guard changes his mind mid-command
- [ ] Wind, traffic or TV noise in the background
- [ ] Indian and American accents
- [ ] Silence for 10 seconds
- [ ] "Go to the east gate" when no east gate exists
- [ ] "Follow him" when two people are visible
- [ ] "Fly outside the fence"
- [ ] Keypad 0 while the agent is speaking
- [ ] Call drops during flight
- [ ] Two calls at the same time
- [ ] LLM is slow or fails: the agent says so and the drone hovers

**Targets, to be measured:** the agent starts replying within about 1.5 seconds, and keypad 0 stops the drone within half a second of the server receiving it.

## 15. Cost

Prices are in `agent/TWILIO.md`. The $25 credit covers very roughly 280 minutes of calls with US numbers. **Calls to Indian mobiles cost more.** Use text mode for everyday development.

## 16. Risks

| Risk | Plan |
|---|---|
| Replies feel slow | Fast model, streaming, instant "moving now" acknowledgements |
| Speech is misheard | Few zone names that sound different, speech hints, confirm risky actions |
| 3D work eats the time | Simple shapes first, polish last |
| Judges think it's a real drone | Say "simulated" in the video, README and description |
| Credit is late or runs out | Set aside a small personal budget |
| Service goes down during judging | Paid always-on hosting, daily test call |

## 17. Submission checklist

- [ ] Both team members added to the Devpost submission
- [ ] Working agent using Conversation Relay
- [ ] Description: what it does, who it's for, how it uses Twilio
- [ ] Public repo with an open source licence visible at the top
- [ ] Public YouTube video under 3 minutes
- [ ] Phone number used, plus trigger link and access code
- [ ] Architecture diagram (optional, but include it)
- [ ] Note on what existed before and what was added for the hackathon
- [ ] Everything in English, or with an English translation
- [ ] Service stays live and free to test until judging ends, **16 February 2027, 5:00 pm Pacific**

**Credit request closes:** 22 January 2027, 12:00 pm Pacific (23 January, 1:30 am IST). Conversation Relay doesn't work on a trial account.

## 18. Open decisions

1. Final name
2. Whether the demo site stays a solar farm
3. Which LLM to use
4. How much of the existing virtual drone and dashboard can be reused
5. Whether the split in section 13 suits each person's skills

## 19. Sources

- Official rules: https://twilio.devpost.com/rules
- Conversation Relay messages: https://www.twilio.com/docs/voice/conversationrelay/websocket-messages
- Conversation Relay settings: https://www.twilio.com/docs/voice/conversationrelay/conversationrelay-noun
- Best practices: https://www.twilio.com/docs/voice/conversationrelay/best-practices
- Agent Connect: https://www.twilio.com/docs/conversations/agent-connect
- Conversation Relay price: https://twilio.com/en-us/products/conversational-ai/pricing
- Voice rates: https://quiq.com/blog/twilio-voice-pricing/ (third party, so confirm on Twilio's own pricing page)
