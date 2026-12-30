"""The drone API from shared/API.md.

    python -m api.main
"""
import asyncio
import json
import logging
import secrets
import threading
from contextlib import asynccontextmanager
from functools import partial
from pathlib import Path
from typing import Annotated, Literal

import uvicorn
from fastapi import APIRouter, Depends, FastAPI, Header, Request, WebSocket, WebSocketDisconnect
from fastapi.exceptions import RequestValidationError
from fastapi.responses import HTMLResponse, JSONResponse
from pydantic import BaseModel, Field, StrictBool, model_validator
from starlette.exceptions import HTTPException

from .errors import Refusal
from .mavlink.link import DroneLink
from .mavlink.simulator import Simulator
from .session import CheckTarget, OpenDrone, Session, now
from .settings import load_site, setting

log = logging.getLogger("fenceline.api")

SESSION_SECONDS = 600
STREAM_EVERY = 0.2  # seconds, so 5 updates a second
TEST_PAGE = Path(__file__).parent / "test_page.html"
REQUIRED_PARAMS = {"go_to_zone": "zone", "adjust_distance": "direction", "follow_target": "target_id"}


class SessionRequest(BaseModel):
    scenario: Literal["cable_theft", "stray_dog", "worker_down"]


class Command(BaseModel):
    command_id: str = Field(min_length=1)
    action: Literal["go_to_zone", "adjust_distance", "hold_position", "return_home", "follow_target"]
    params: dict
    source: Literal["voice", "keypad", "system"]
    confirmed: StrictBool

    @model_validator(mode="after")
    def params_fit_the_action(self):
        name = REQUIRED_PARAMS.get(self.action)
        if name and not isinstance(self.params.get(name), str):
            raise ValueError(f"{self.action} needs params.{name}")
        if name == "direction" and self.params[name] not in ("closer", "farther"):
            raise ValueError("direction must be closer or farther")
        return self


class Line(BaseModel):
    speaker: Literal["agent", "guard"]
    text: str = Field(max_length=2000)


class Transcript(BaseModel):
    type: Literal["transcript"]
    data: Line


class Status(BaseModel):
    status: Literal["ringing", "answered", "ended", "failed", "no_answer"]


class CallStatus(BaseModel):
    type: Literal["call_status"]
    data: Status


CallEvent = Annotated[Transcript | CallStatus, Field(discriminator="type")]


def open_simulated_drone(check_target: CheckTarget, number: int, speedup: int = 1):
    simulator = Simulator(number)
    return DroneLink(simulator.url, check_target, speedup=speedup), simulator.stop


class Sessions:
    """The running sessions. Each has its own simulator, and there is a fixed maximum."""

    def __init__(self, site: dict, open_drone: OpenDrone, seconds: float, maximum: int) -> None:
        self._site, self._open_drone, self._seconds = site, open_drone, seconds
        self._lock = threading.Lock()  # guards the two below
        self._running: dict[str, tuple[Session, int]] = {}  # session id: the session and its drone's number
        self._free = set(range(maximum))

    def create(self, scenario: str) -> Session:
        with self._lock:
            problem = "Every drone is busy with another call. Try again in a few minutes."
            for number in sorted(self._free):
                try:
                    session = Session(scenario, self._site, partial(self._open_drone, number=number))
                except (RuntimeError, OSError) as error:
                    log.warning("Drone %s didn't start: %s", number, error)
                    problem = f"The drone can't start. {error}"
                    continue
                self._free.discard(number)
                self._running[session.id] = session, number
                break
            else:
                raise Refusal(503, "drone_unavailable", problem)
        timer = threading.Timer(self._seconds, self._expire, [session.id])
        timer.daemon = True
        timer.start()
        return session

    def get(self, session_id: str) -> Session:
        try:
            return self._running[session_id][0]
        except KeyError:
            raise Refusal(404, "session_not_found", "That session doesn't exist or has ended.") from None

    def close(self, session_id: str) -> None:
        with self._lock:
            session = self.get(session_id)
            _, number = self._running.pop(session_id)
        try:
            session.close()  # takes a moment, so other sessions aren't kept waiting
        finally:
            with self._lock:
                self._free.add(number)

    def _expire(self, session_id: str) -> None:
        try:
            self.close(session_id)
        except Refusal:
            pass  # already closed

    def close_all(self) -> None:
        for session_id in list(self._running):
            self._expire(session_id)


def same(given: str, secret: str) -> bool:
    """Compare without leaking, through timing, how much of a guess was right."""
    return secrets.compare_digest(given.encode(), secret.encode())


def error_answer(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse({"error": {"code": code, "message": message}}, status)


def create_app(api_key: str, open_drone: OpenDrone = open_simulated_drone, site: dict | None = None,
               session_seconds: float = SESSION_SECONDS, max_sessions: int = 1) -> FastAPI:
    if not api_key:
        raise RuntimeError("Set DRONE_API_KEY in drone/.env")
    site = site or load_site()
    sessions = Sessions(site, open_drone, session_seconds, max_sessions)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        yield
        sessions.close_all()

    def check_key(x_fenceline_key: str = Header("")) -> None:
        if not same(x_fenceline_key, api_key):
            raise Refusal(401, "unauthorized", "The X-Fenceline-Key header is missing or wrong.")

    app = FastAPI(title="Fenceline drone API", lifespan=lifespan)
    v1 = APIRouter(prefix="/v1", dependencies=[Depends(check_key)])

    # Plain "def" on purpose: FastAPI runs these in threads, so a slow one can't freeze the others.
    @v1.post("/sessions", status_code=201)
    def create_session(body: SessionRequest):
        s = sessions.create(body.scenario)
        return {"session_id": s.id, "view_token": s.view_token, "scenario": s.scenario, "alarm_zone": s.alarm_zone}

    @v1.delete("/sessions/{session_id}", status_code=204)
    def close_session(session_id: str):
        sessions.close(session_id)

    @v1.get("/sessions/{session_id}/state")
    def state(session_id: str):
        return sessions.get(session_id).state()

    @v1.get("/sessions/{session_id}/scene")
    def scene(session_id: str):
        return sessions.get(session_id).scene()

    @v1.post("/sessions/{session_id}/commands", status_code=202)
    def command(session_id: str, body: Command):
        sessions.get(session_id).execute(body.command_id, body.action, body.params, body.confirmed)
        return {"command_id": body.command_id, "status": "accepted"}

    @v1.post("/sessions/{session_id}/events", status_code=202)
    def event(session_id: str, body: CallEvent):
        sessions.get(session_id).pass_on(body.type, body.data.model_dump())
        return {}

    app.include_router(v1)

    # Not under v1's key check: a dashboard proves itself with its view_token instead.
    @app.websocket("/v1/sessions/{session_id}/stream")
    async def stream(socket: WebSocket, session_id: str, view_token: str = ""):
        try:
            session = sessions.get(session_id)
        except Refusal:
            await socket.close()
            return
        is_viewer = same(view_token, session.view_token)
        if not (is_viewer or same(socket.headers.get("x-fenceline-key", ""), api_key)):
            await socket.close()
            return
        await socket.accept()
        sent = len(session.messages)
        # Someone who opens the page during the call also gets what was said before.
        # Not the agent: it sent those lines itself.
        earlier = [m for m in session.messages[:sent] if m["type"] in ("transcript", "call_status")] if is_viewer else []
        try:
            for message in earlier:
                await socket.send_json(message)
            while True:
                for message in session.messages[sent:]:
                    await socket.send_json(message)
                    sent += 1
                    if message["type"] == "session_ended":
                        await socket.close()
                        return
                await socket.send_json({"type": "state", "at": now(), "data": session.state()})
                await socket.send_json({"type": "actors", "at": now(), "data": {"actors": session.actors()}})
                await asyncio.sleep(STREAM_EVERY)
        except (WebSocketDisconnect, RuntimeError):
            pass  # the viewer left

    @app.get("/healthz")
    def healthz():
        return {"status": "ok"}

    @app.get("/test", response_class=HTMLResponse, include_in_schema=False)
    def test_page():
        return TEST_PAGE.read_text(encoding="utf-8").replace("__SITE__", json.dumps(site))

    @app.exception_handler(Refusal)
    async def refused(request: Request, error: Refusal):
        return error_answer(error.status, error.code, error.message)

    @app.exception_handler(RequestValidationError)
    async def badly_formed(request: Request, error: RequestValidationError):
        first = error.errors()[0]
        where = ".".join(str(part) for part in first["loc"][1:])
        return error_answer(422, "invalid_command", f"{where}: {first['msg']}".lstrip(": "))

    @app.exception_handler(HTTPException)
    async def other_error(request: Request, error: HTTPException):
        return error_answer(error.status_code, "not_found" if error.status_code == 404 else "bad_request", str(error.detail))

    return app


if __name__ == "__main__":
    app = create_app(setting("DRONE_API_KEY"), max_sessions=int(setting("MAX_SESSIONS", "1")))
    # Only this computer can reach it, unless the hosting settings say otherwise.
    uvicorn.run(app, host=setting("DRONE_API_HOST", "127.0.0.1"), port=int(setting("DRONE_API_PORT", "8001")))
