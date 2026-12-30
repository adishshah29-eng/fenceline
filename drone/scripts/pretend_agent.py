"""Stands in for Sara's voice agent, so the whole demo runs without a phone. It never calls anyone.

    python -m scripts.pretend_agent      then open http://localhost:5173

It answers POST /v1/calls like shared/API.md says, then plays a scripted conversation and really flies the
drone through the drone API. The access code is "demo". To see an error: the code "limit", or a number
that starts with +999.
"""
import asyncio
import re

import httpx
import uvicorn
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from api.settings import setting

DRONE = f"http://127.0.0.1:{setting('DRONE_API_PORT', '8001')}/v1/sessions"
app = FastAPI(title="Pretend voice agent")
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173"], allow_methods=["POST"], allow_headers=["*"])
calls: set[asyncio.Task] = set()  # keeps running calls from being thrown away


def refuse(status: int, code: str) -> JSONResponse:
    return JSONResponse({"error": {"code": code, "message": code.replace("_", " ")}}, status)


@app.post("/v1/calls", status_code=202)
async def call(request: Request):
    body = await request.json()
    if body.get("consent") is not True:
        return refuse(422, "consent_required")
    if not re.fullmatch(r"\+[1-9][0-9]{6,14}", str(body.get("phone"))):
        return refuse(422, "invalid_phone")
    if body.get("access_code") == "limit":
        return refuse(429, "call_limit_reached")
    if body.get("access_code") != "demo":
        return refuse(401, "bad_access_code")
    if body["phone"].startswith("+999"):
        return refuse(403, "country_not_allowed")
    drone = httpx.AsyncClient(headers={"X-Fenceline-Key": setting("DRONE_API_KEY")}, timeout=10)
    answer = await drone.post(DRONE, json={"scenario": body["scenario"]})
    if answer.status_code != 201:
        await drone.aclose()
        return JSONResponse(answer.json(), answer.status_code)
    session = answer.json()
    talk = asyncio.create_task(conversation(drone, session))
    calls.add(talk)
    talk.add_done_callback(calls.discard)
    return {"call_id": "call_pretend", "session_id": session["session_id"], "view_token": session["view_token"]}


async def conversation(drone: httpx.AsyncClient, session: dict) -> None:
    url = f"{DRONE}/{session['session_id']}"
    count = 0

    async def event(kind: str, **data) -> None:
        (await drone.post(url + "/events", json={"type": kind, "data": data})).raise_for_status()
        await asyncio.sleep(2.5 if kind == "transcript" else 1)

    async def say(text: str) -> None:
        await event("transcript", speaker="agent", text=text)

    async def guard(text: str) -> None:
        await event("transcript", speaker="guard", text=text)

    async def fly(action: str, until: str = "holding", confirmed: bool = False, **params) -> None:
        nonlocal count
        count += 1
        (await drone.post(url + "/commands", json={"command_id": f"cmd_{count}", "action": action, "params": params,
                                                   "source": "voice", "confirmed": confirmed})).raise_for_status()
        await asyncio.sleep(1)
        await wait_for(until)

    async def wait_for(mode: str) -> None:
        while (await drone.get(url + "/state")).raise_for_status().json()["mode"] != mode:
            await asyncio.sleep(0.5)

    async def describe() -> None:
        """Only what /scene says, like the real agent."""
        things = (await drone.get(url + "/scene")).raise_for_status().json()["objects"]
        names = [f"a {t['type']}" + ("" if t["activity"] == "unknown" else f", {t['activity']}") for t in things]
        await say("I can see " + "; ".join(names) + "." if names else "I can't see anyone from here.")

    try:
        await event("call_status", status="ringing")
        await event("call_status", status="answered")
        zone = session["alarm_zone"].replace("_", " ")
        await say(f"Hello, this is Fenceline. There's an alarm at the {zone}. The drone is on its way.")
        await wait_for("holding")
        await say("I'm there.")
        await describe()
        await guard("Get closer.")
        await fly("adjust_distance", direction="closer")
        await describe()
        if session["scenario"] == "cable_theft":
            await guard("If the truck leaves, follow it.")
            await say("Do you want me to follow the truck, up to the site boundary? Yes or no?")
            await guard("Yes.")
            await say("Confirmed. I'll follow it up to the boundary.")
            await fly("follow_target", confirmed=True, target_id="truck_1")
            east = (await drone.get(url + "/state")).raise_for_status().json()["position"]["x"]
            await say("The truck has left the site. I've stopped at the boundary." if east > 90
                      else "I can't see the truck any more.")
        await guard("Okay, come home.")
        await fly("return_home", until="landed")
        await say("The drone has landed. Goodbye.")
        await event("call_status", status="ended")
        await asyncio.sleep(10)
        await drone.delete(url)  # frees the drone for the next call
    except httpx.HTTPError as error:
        print("The pretend call stopped:", error)
    finally:
        await drone.aclose()


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8000)
