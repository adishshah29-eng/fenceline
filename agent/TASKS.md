# Sara's tasks

Do them in order. Tick a task only when its "done when" is true.
You don't need Adish's code until 14 January. The fake drone in S3 stands in for his side.

## 30 December to 3 January: set up

- [ ] **S1. Agree the contract.** Read `shared/API.md` with Adish, fix anything unclear, then both fill in section 8.
  Done when: both names are in the table on `main`.
- [ ] **S2. Twilio account.** Sign up, join the Devpost team and request the $25 hackathon credit. Conversation Relay doesn't work on a trial account, and credits aren't sent out before 4 January.
  Done when: the request is sent.
- [ ] **S3. Fake drone.** A small server that gives the answers in `shared/examples/`.
  Done when: every answer passes its schema.

*4 to 7 January: break.*

## 8 to 10 January: hold a conversation

- [ ] **S4. Text mode.** Type as the guard and get answers from the model.
  Done when: you can chat with it in the terminal.
- [ ] **S5. First phone call.** Accept Twilio's AI terms, buy a number, connect Conversation Relay.
  Done when: you call the number and it answers sensibly.
- [ ] **S6. Streaming and interruptions.**
  Done when: talking over it makes it stop, and it remembers only what you heard.

## 11 to 13 January: understand commands

- [ ] **S7. Tools.** Turn speech into `go_to_zone`, `adjust_distance`, `hold_position`, `return_home` and scene descriptions, using the fake drone.
  Done when: 20 typed test sentences pick the right command.
- [ ] **S8. Listen to the drone.** Read the live stream so the agent speaks first when the drone arrives or has a warning.
  Done when: a fake `arrived` message makes it say what it sees.
- [ ] **S9. Keypad.** 0 stops and 9 returns home, without the model.
  Done when: a test proves the model is never called.

## 14 to 16 January: join with Adish

- [ ] **S10. Outbound call.** `POST /v1/calls` opens a session, rings the phone and posts transcript lines.
  Done when: Adish's dashboard can start a call.
- [ ] **S11. First joined flight.** Change the fake drone's address to the real one. Fix problems together.
  Done when: **a phone call flies the drone.**
- [ ] **S12. Confirmations.** `follow_target` needs a clear yes.
  Done when: tests prove it can't happen without one.

## 17 to 20 January: make it reliable

- [ ] **S13. Hard cases.** Background noise, silence, wrong zone names, changed minds, a slow model.
  Done when: 10 test calls finish without a serious problem.
- [ ] **S14. Dropped calls.** Hold the drone, ring back once, then return home.
- [ ] **S15. Protect the credit.** Access code, consent, allowed countries, calls per number, calls per day, 4-minute maximum, spending limit.
  Done when: tests prove each limit works.
- [ ] **S16. Hosting.** Online, always on, with secure `https` and `wss` addresses.
  Done when: a call works with your laptop off.
- [ ] **S17. Supervisor call.** Simulated on screen first.
- [ ] **S18. Hindi**, if there's time.

## 21 to 23 January: write it up

- [ ] **S19. README:** setup steps, how Twilio is used, how to test.
- [ ] **S20. Architecture diagram and Devpost description.**
- [ ] **S21. Submit with Adish.**

**If you run late,** drop S18, then S17. Never drop S6, S9 or S15.
