"""One incident: one private drone and everything it has been told to do."""
import logging
import math
import secrets
import threading
import time
from collections.abc import Callable
from datetime import datetime, timezone
from functools import partial

from .errors import Refusal
from .mavlink.link import DroneError, DroneLink, Replaced
from .safety import battery_is_low, check_command, check_target

log = logging.getLogger("fenceline.session")

ALARM_ZONES = {"cable_theft": "north_fence"}
NEAR_ZONE = 24.5  # metres. The drone counts as "at" a zone while it watches from this close
LOW_BATTERY_HOLD = 30  # seconds the guard can still hold the drone once the battery is low

CheckTarget = Callable[[float, float, float], None]
# Starts one drone. Returns the connection to it and a function that shuts it down.
OpenDrone = Callable[[CheckTarget], tuple[DroneLink, Callable[[], None]]]


def now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


class Session:
    def __init__(self, scenario: str, site: dict, open_drone: OpenDrone) -> None:
        if scenario not in ALARM_ZONES:
            raise Refusal(422, "invalid_command", f"The scenario {scenario} isn't ready yet.")
        self.id = f"ses_{secrets.token_hex(8)}"
        self.view_token = f"vt_{secrets.token_hex(16)}"
        self.scenario = scenario
        self.alarm_zone = ALARM_ZONES[scenario]
        self.started = time.monotonic()
        self.messages: list[dict] = []  # what the live stream sends, in order
        self._site = site
        self._lock = threading.RLock()  # guards the fields below
        self._activity = "starting"
        self._answers: dict[str, Refusal | None] = {}  # command_id: its first answer. None means accepted
        self._hold_until = 0.0
        self._battery_warned = False
        self._broken = False
        self._ready = threading.Event()
        self._closed = threading.Event()
        self._link, self._stop_drone = open_drone(partial(check_target, site))
        order = self._link.new_order()
        self._thread(self._start_drone)
        self._thread(self._run, order, None, "go_to_zone", {"zone": self.alarm_zone})
        self._thread(self._watch_battery)

    # ---- what the API calls ----

    def execute(self, command_id: str, action: str, params: dict, confirmed: bool) -> None:
        """Accept a command and start it, or raise Refusal. Never waits for the drone."""
        with self._lock:
            if command_id in self._answers:
                if self._answers[command_id]:
                    raise self._answers[command_id]
                return
            try:
                self._check(action, params, confirmed)
            except Refusal as refusal:
                self._answers[command_id] = refusal
                raise
            self._answers[command_id] = None
            self._begin(command_id, action, params)

    def state(self) -> dict:
        t = self._link.telemetry
        with self._lock:
            mode = self._activity
            if self._broken or (self._ready.is_set() and not self._link.connected):
                mode = "error"
        x, y = t.east or 0.0, t.north or 0.0
        return {
            "session_id": self.id,
            "mode": mode,
            "position": {"x": round(x, 1), "y": round(y, 1), "altitude": round(max(t.up or 0.0, 0.0), 1)},
            "heading": t.heading or 0,
            "speed": round(t.speed or 0.0, 1),
            "battery": 100 if t.battery is None else t.battery,
            "zone": self._zone_at(x, y) if t.landed is False else None,
            "target_id": None,
            "updated_at": now(),
        }

    def close(self) -> None:
        self._closed.set()
        self._emit("session_ended", {})
        self._link.new_order()  # makes every running order give up
        self._ready.set()
        self._link.close()
        self._stop_drone()

    # ---- deciding ----

    def _check(self, action: str, params: dict, confirmed: bool) -> None:
        check_command(self._site, action, confirmed, self._link.telemetry.battery)
        if action == "go_to_zone" and params["zone"] not in self._site["zones"]:
            names = ", ".join(zone["spoken_name"] for zone in self._site["zones"].values())
            raise Refusal(422, "unknown_zone", f"There is no such zone. The zones are: {names}.")
        if action == "follow_target":  # D13
            raise Refusal(404, "target_not_found", "The drone can't see that person or vehicle.")
        if action == "adjust_distance":  # D10
            raise Refusal(422, "invalid_command", "There is nobody in view to move closer to or away from.")
        if action != "hold_position" and self.state()["mode"] == "error":
            raise Refusal(503, "drone_unavailable", "The drone can't fly right now.")

    def _begin(self, command_id: str | None, action: str, params: dict) -> None:
        """The order number is taken here, while the lock is held, so arrival order is what counts."""
        with self._lock:
            order = self._link.new_order()
            if action == "hold_position":
                self._hold_until = time.monotonic() + LOW_BATTERY_HOLD
            if action == "return_home" and self._ready.is_set():
                self._activity = "returning"
            self._thread(self._run, order, command_id, action, params)

    # ---- doing: everything below runs in its own thread ----

    def _thread(self, work: Callable, *args) -> None:
        threading.Thread(target=work, args=args, daemon=True).start()

    def _start_drone(self) -> None:
        try:
            self._link.start(timeout=60)
        except (DroneError, OSError):
            if not self._closed.is_set():
                log.exception("The drone didn't start")
            self._broken = True
        self._ready.set()

    def _run(self, order: int, command_id: str | None, action: str, params: dict) -> None:
        code = message = None
        try:
            if action == "hold_position":
                self._hold(order)
            else:
                self._ready.wait()
                if self._broken:
                    raise DroneError("The drone didn't start")
                if action == "go_to_zone":
                    self._fly_to_zone(order, params["zone"])
                else:
                    self._return_home(order)
        except Replaced:
            code, message = "replaced", "A newer command took over."
        except Refusal as refusal:
            code, message = refusal.code, refusal.message
            self._stop_after_failure(order)
        except (DroneError, OSError) as error:
            log.warning("%s failed: %s", action, error)
            code, message = "drone_unavailable", "The drone couldn't finish that."
            self._stop_after_failure(order)
        if command_id is None:
            return
        if code:
            self._emit("command_failed", {"command_id": command_id, "action": action, "code": code, "message": message})
        else:
            self._emit("command_completed", {"command_id": command_id, "action": action})

    def _fly_to_zone(self, order: int, name: str) -> None:
        zone, limits = self._site["zones"][name], self._site["limits"]
        up = limits["default_altitude"]
        t = self._link.telemetry
        if t.landed is not False:
            self._now(order, "taking_off")
            self._link.take_off(up, order)
        elif t.up < limits["min_altitude"]:  # stopped while climbing or landing: get to a safe height first
            self._now(order, "taking_off")
            self._link.go_to(t.east, t.north, up, order)
        self._now(order, "flying")
        self._link.go_to(zone["x"], zone["y"], up, order)
        self._now(order, "holding")
        self._emit("arrived", {"zone": name})

    def _hold(self, order: int) -> None:
        t = self._link.telemetry
        if t.landed is not False and not t.armed:
            self._now(order, "landed")  # already on the ground
            return
        self._link.hold(order)
        self._now(order, "holding")

    def _return_home(self, order: int) -> None:
        t = self._link.telemetry
        if t.armed or t.landed is False:
            self._now(order, "returning")
            self._link.return_home(order)
        self._now(order, "landed")

    def _stop_after_failure(self, order: int) -> None:
        try:
            self._hold(order)
        except (DroneError, OSError) as error:
            log.warning("Couldn't hold after a failure: %s", error)

    def _watch_battery(self) -> None:
        self._ready.wait()
        while not self._closed.wait(0.5):
            t = self._link.telemetry
            with self._lock:
                if not battery_is_low(self._site, t.battery) or t.landed is not False or self._activity == "returning":
                    continue
                if self._battery_warned and time.monotonic() < self._hold_until:
                    continue
                self._begin(None, "return_home", {})
                warn, self._battery_warned = not self._battery_warned, True
            if warn:
                self._emit("warning", {"code": "low_battery",
                                       "message": f"Battery is at {t.battery} percent. Returning home."})

    # ---- small helpers ----

    def _now(self, order: int, activity: str) -> None:
        """Say what the drone is doing, unless a newer order has taken over."""
        with self._lock:
            if not self._link.is_newest(order):
                raise Replaced("A newer order took over")
            self._activity = activity

    def _emit(self, kind: str, data: dict) -> None:
        self.messages.append({"type": kind, "at": now(), "data": data})

    def _zone_at(self, x: float, y: float) -> str | None:
        zones = self._site["zones"]
        name = min(zones, key=lambda n: math.dist((x, y), (zones[n]["x"], zones[n]["y"])))
        return name if math.dist((x, y), (zones[name]["x"], zones[name]["y"])) <= NEAR_ZONE else None
