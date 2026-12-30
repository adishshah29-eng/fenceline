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
from .safety import (battery_is_low, check_command, check_target, distance_to_people, place_to_watch_from,
                     stop_at_boundary, stop_before_people, way_past_people)
from .world.camera import look
from .world.scene import SCENES, bearing

log = logging.getLogger("fenceline.session")

NEAR_ZONE = 24.5  # metres. The drone counts as "at" a zone while it watches from this close
WATCHING_ZONE = 45  # metres. The same, after it stopped short of the zone because people are there
WATCH_FROM = 25  # metres from people when it arrives, which leaves room to be asked closer
STEP = 5  # metres for each "closer" or "farther"
SPARE = 1  # metres kept on top of the closest distance, because the drone never stops exactly on the spot
EDGE = 2  # metres kept from the site boundary while following or backing away, for the same reason
FOLLOW_FROM = 22  # metres behind or beside what it follows
FOLLOW_EVERY = 0.5  # seconds between new positions
LOST_AFTER = 3  # seconds out of view before it gives up following
LOW_BATTERY_HOLD = 30  # seconds the guard can still hold the drone once the battery is low

CheckTarget = Callable[[float, float, float], None]
# Starts one drone. Returns the connection to it and a function that shuts it down.
OpenDrone = Callable[..., tuple[DroneLink, Callable[[], None]]]


def now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


class Session:
    def __init__(self, scenario: str, site: dict, open_drone: OpenDrone) -> None:
        if scenario not in SCENES:
            raise Refusal(422, "invalid_command", f"The scenario {scenario} isn't ready yet.")
        self.id = f"ses_{secrets.token_hex(8)}"
        self.view_token = f"vt_{secrets.token_hex(16)}"
        self.scenario = scenario
        self._scene = SCENES[scenario]()
        self.alarm_zone = self._scene.alarm_zone
        self._people = self._scene.on_foot + self._scene.driving
        self.started = time.monotonic()
        self.messages: list[dict] = []  # what the live stream sends, in order
        self._site = site
        box = site["boundary"]
        self._inner_site = site | {"boundary": {k: v + EDGE if k.endswith("min") else v - EDGE for k, v in box.items()}}
        self._lock = threading.RLock()  # guards the fields below
        self._activity = "starting"
        self._answers: dict[str, Refusal | None] = {}  # command_id: its first answer. None means accepted
        self._hold_until = 0.0
        self._watching: str | None = None  # the zone it arrived at last
        self._following: str | None = None  # target_id
        self._battery_warned = False
        self._broken = False
        self._ready = threading.Event()
        self._closed = threading.Event()
        self._link, self._stop_drone = open_drone(partial(check_target, site, people=self._people))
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
            target = self._following if mode == "following" else None
        x, y = t.east or 0.0, t.north or 0.0
        return {
            "session_id": self.id,
            "mode": mode,
            "position": {"x": round(x, 1), "y": round(y, 1), "altitude": round(max(t.up or 0.0, 0.0), 1)},
            "heading": t.heading or 0,
            "speed": round(t.speed or 0.0, 1),
            "battery": 100 if t.battery is None else t.battery,
            "zone": self._zone_at(x, y) if t.landed is False else None,
            "target_id": target,
            "updated_at": now(),
        }

    def scene(self) -> dict:
        """What the drone can see right now."""
        return {"session_id": self.id, "source": "simulator", "objects": self._in_view(), "updated_at": now()}

    def actors(self) -> list[dict]:
        """Everyone and everything, seen or not. Only for drawing."""
        return [vars(actor) for actor in self._scene.actors(self._seconds())]

    def pass_on(self, kind: str, data: dict) -> None:
        """Something about the phone call, from the agent, for whoever is watching."""
        self._emit(kind, data)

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
        if action == "follow_target" and params["target_id"] not in [thing["target_id"] for thing in self._in_view()]:
            raise Refusal(404, "target_not_found", "The drone can't see that person or vehicle.")
        if action == "adjust_distance" and not self._in_view():
            raise Refusal(404, "target_not_found", "There is nobody in view to move closer to or away from.")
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
                elif action == "adjust_distance":
                    self._adjust_distance(order, params["direction"])
                elif action == "follow_target":
                    self._follow(order, params["target_id"])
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
        self._now(order, "flying", watching=None)
        start, end = self._position(), (zone["x"], zone["y"])
        centre = self._scene.centre
        if distance_to_people(self._scene.on_foot, *end) < WATCH_FROM:
            # Two stops on the same line: well before the people, and clear of the road. Take the first.
            stops = (stop_before_people(self._scene.on_foot, start, end, WATCH_FROM),
                     stop_before_people(self._people, start, end, self._closest()))
            stop = min(stops, key=lambda point: math.dist(start, point))
            self._link.go_to(*stop, up, order, heading=bearing(stop, centre))
        else:
            way = way_past_people(self._site, self._people, start, end, self._closest())
            if way is None:
                raise Refusal(409, "drone_unavailable", "There are people in the way of that flight.")
            for stop in way:
                self._link.go_to(*stop, up, order)
        self._now(order, "holding", watching=name)
        self._emit("arrived", {"zone": name})

    def _adjust_distance(self, order: int, direction: str) -> None:
        """One step towards or away from the nearest person in view."""
        if (self._link.telemetry.speed or 0) > 0.5:  # stop first, or its speed would carry it past the step
            self._link.hold(order)
            self._link.wait_until_still(order)
        in_view = self._in_view()
        if not in_view:
            raise Refusal(404, "target_lost", "There is nobody in view any more.")
        nearest = next((thing for thing in in_view if thing["type"] == "person"), in_view[0])
        places = {a["target_id"]: (a["x"], a["y"]) for a in self.actors()}
        them = places[nearest["target_id"]]
        seen = [places[thing["target_id"]] for thing in in_view]
        middle = (sum(x for x, _ in seen) / len(seen), sum(y for _, y in seen) / len(seen))  # keeps everyone in view
        start = self._position()
        far = math.dist(start, them) or 1
        step = STEP / far if direction == "closer" else -STEP / far
        wanted = (start[0] + (them[0] - start[0]) * step, start[1] + (them[1] - start[1]) * step)
        inside = stop_at_boundary(self._inner_site, start, wanted)
        stop = stop_before_people(self._people, start, inside, self._closest())
        if stop != start:
            self._now(order, "flying")
            self._link.go_to(*stop, self._site["limits"]["default_altitude"], order, within=0.7,
                             heading=bearing(stop, middle))
        self._now(order, "holding")
        if inside != wanted:
            self._emit("warning", {"code": "boundary_reached", "message": "That's the edge of the site."})

    def _follow(self, order: int, target_id: str) -> None:
        """Keep up with something until it leaves the site, is out of view, or a new order comes."""
        self._now(order, "following", watching=None, following=target_id)
        up = self._site["limits"]["default_altitude"]
        last_seen = time.monotonic()
        target = None
        while not self._closed.wait(FOLLOW_EVERY):
            drone = self._position()
            if target_id in [thing["target_id"] for thing in self._in_view()]:
                last_seen = time.monotonic()
                target = next(((a["x"], a["y"]) for a in self.actors() if a["target_id"] == target_id), target)
            elif time.monotonic() - last_seen > LOST_AFTER:
                self._emit("warning", {"code": "target_lost", "message": "I can't see it any more."})
                raise Refusal(404, "target_lost", "The drone can't see it any more.")
            if target is None:
                continue
            spot = place_to_watch_from(self._inner_site, self._people, drone, target, FOLLOW_FROM, self._closest())
            if spot is None:
                if stop_at_boundary(self._site, drone, target) != target:
                    break  # it has left the site
                continue  # it is somewhere we can't get near: stay and keep watching
            way = way_past_people(self._inner_site, self._people, drone, spot, self._closest())
            if way:
                self._link.head_for(*way[0], up, order, bearing(drone, target))
        self._link.wait_until_still(order)
        self._now(order, "holding")
        self._emit("warning", {"code": "boundary_reached", "message": "It left the site. I have to stop at the boundary."})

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
            self._now(order, "returning", watching=None)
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

    def _seconds(self) -> float:
        return time.monotonic() - self.started

    def _position(self) -> tuple[float, float]:
        t = self._link.telemetry
        return t.east or 0.0, t.north or 0.0

    def _closest(self) -> float:
        return self._site["limits"]["min_distance_from_people"] + SPARE

    def _in_view(self) -> list[dict]:
        t = self._link.telemetry
        if t.landed is not False or not self._link.connected:
            return []
        return look(self._scene.actors(self._seconds()), *self._position(), t.heading or 0)

    def _now(self, order: int, activity: str, **also: str | None) -> None:
        """Say what the drone is doing, unless a newer order has taken over. `also`: watching, following."""
        with self._lock:
            if not self._link.is_newest(order):
                raise Replaced("A newer order took over")
            self._activity = activity
            self._watching = also.get("watching", self._watching)
            self._following = also.get("following")

    def _emit(self, kind: str, data: dict) -> None:
        self.messages.append({"type": kind, "at": now(), "data": data})

    def _zone_at(self, x: float, y: float) -> str | None:
        zones = self._site["zones"]
        watching = self._watching
        if watching and math.dist((x, y), (zones[watching]["x"], zones[watching]["y"])) <= WATCHING_ZONE:
            return watching
        name = min(zones, key=lambda n: math.dist((x, y), (zones[n]["x"], zones[n]["y"])))
        return name if math.dist((x, y), (zones[name]["x"], zones[name]["y"])) <= NEAR_ZONE else None
