# Adish's tasks

Do them in order. Tick a task only when its "done when" is true.
You don't need Sara's code until 14 January. The test buttons in D5 stand in for her side.

## 30 December to 3 January: set up

- [ ] **D1. Agree the contract.** Read `shared/API.md` with Sara, fix anything unclear, then both fill in section 8.
  Done when: both names are in the table on `main`.
- [x] **D2. Fly the simulator by hand.** Install ArduPilot SITL (in WSL2 if you're on Windows). Take off and fly with typed commands.
  Done when: the simulated drone reaches 25 m and comes home.
- [x] **D3. Choose what to reuse.** List the parts of your existing drone work that fit here. Note where each came from and its date in `drone/REUSED.md`. The hackathon asks for this.
  Done when: the list exists, even if it's empty.

*4 to 7 January: break.*

## 8 to 10 January: the drone obeys buttons

- [x] **D4. MAVLink link.** Connect with pymavlink, take off, go to a point, hold, return home, read position and battery.
  Done when: a small script visits all five zones and returns.
- [x] **D5. Drone API, first version.** `POST /sessions`, `/commands`, `/state`, `/healthz`, plus a plain page with one button per command.
  Done when: buttons fly the drone, and `/state` passes its schema.
- [x] **D6. Safety checks.** Boundary, altitude and battery, with the error codes in the contract.
  Done when: tests prove the drone refuses to leave the site.

## 11 to 13 January: something to see

- [x] **D7. Live stream.** `WS /stream` with `state`, `arrived`, `command_completed`, `command_failed`.
  Done when: every message passes `stream_message.schema.json`.
- [x] **D8. 3D site.** Fence, gate, solar panels, control room and drone, moving from the live stream. Simple shapes first.
  Done when: the drone on screen matches `/state`.
- [ ] **D9. Cable theft scene.** Two people and a truck near the north fence. `/scene` reports only what is close enough and in view.
  Done when: `/scene` gives different answers near and far.
- [ ] **D10. Get closer and farther.** Stop at the minimum distance from people.
  Done when: tests prove it never goes closer than the limit.

## 14 to 16 January: join with Sara

- [ ] **D11. Show the call.** Display transcript lines and call status that arrive through `/events`.
  Done when: Sara's agent can post a line and it appears on screen.
- [ ] **D12. First joined flight.** Fix problems together on a call.
  Done when: **a phone call flies the drone.**

## 17 to 20 January: finish

- [ ] **D13. Follow the truck**, inside the boundary only.
- [ ] **D14. Private worlds.** One simulator for each session, with a fixed maximum. Answer `drone_unavailable` when full.
  Done when: two sessions fly at once without affecting each other.
- [ ] **D15. Trigger page.** Phone number, access code, consent box, clear error messages.
  Done when: a friend can use it without help.
- [ ] **D16. Hosting.** Drone API, simulator and dashboard online and always on.
  Done when: it works from a phone on mobile data.
- [ ] **D17. Second scene:** a stray dog, as the false alarm.
- [ ] **D18. Blender models** for the drone, truck and people, if there's time.

## 21 to 23 January: show it

- [ ] **D19. Record and edit the video.** Follow the script in `docs/PROJECT_PLAN.md`.
- [ ] **D20. Screenshots and Devpost page.**
- [ ] **D21. Submit with Sara.**

**If you run late,** drop D18, then D17, then D13. Never drop D6, D11 or D12.
