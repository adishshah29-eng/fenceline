"""Talk to one simulated drone over MAVLink.

A background thread is the only reader. It keeps `Telemetry` up to date and wakes anyone waiting.
The methods here block, so async code must call them through a thread.

The newest order always wins. Each order takes a number, and an older order may not send anything
once a newer one exists. That is how hold() can cut in at any moment. Callers that queue work take
the number with new_order() when the order arrives, so a late start can't jump ahead.

`check_target(east, north, up)` runs before every position is sent and raises to forbid it.
"""
import math
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, replace
from urllib.parse import urlsplit

from pymavlink import mavutil

from .convert import ned_to_site, site_to_ned

mav = mavutil.mavlink
MODE_NUMBERS = {name: number for number, name in mavutil.mode_mapping_acm.items()}
POSITION_ONLY = 3576
POSITION_AND_HEADING = 2552
LOCAL_HOSTS = {"127.0.0.1", "localhost", "::1"}
LINK_LOST_AFTER = 3.0  # seconds without a heartbeat
# Message id: how many times a second we want it
RATES = {
    mav.MAVLINK_MSG_ID_LOCAL_POSITION_NED: 10,
    mav.MAVLINK_MSG_ID_VFR_HUD: 5,
    mav.MAVLINK_MSG_ID_SYS_STATUS: 1,
    mav.MAVLINK_MSG_ID_EXTENDED_SYS_STATE: 2,
}


class DroneError(Exception):
    """The drone refused, didn't answer, or the connection is down."""


class CommandRefused(DroneError):
    """The drone answered, and the answer was no."""


class Replaced(DroneError):
    """A newer order took over."""


@dataclass(frozen=True)
class Telemetry:
    """What the drone last told us. None means it hasn't said yet."""

    east: float | None = None
    north: float | None = None
    up: float | None = None
    heading: float | None = None
    speed: float | None = None
    battery: int | None = None
    mode: str | None = None
    armed: bool = False
    landed: bool | None = None
    last_text: str = ""


def check_simulator_url(url: str) -> None:
    """Simulation only: allow a TCP address on this computer and nothing else."""
    parts = urlsplit(url if "//" in url else url.replace(":", "://", 1))
    if parts.scheme != "tcp" or parts.hostname not in LOCAL_HOSTS:
        raise ValueError(f"The drone must be a local simulator, such as tcp:127.0.0.1:5760, not {url!r}")


class DroneLink:
    def __init__(self, url: str, check_target: Callable[[float, float, float], None],
                 connect: Callable = mavutil.mavlink_connection, reply_timeout: float = 2.0,
                 speedup: int | None = None) -> None:
        """`speedup`: the simulator starts up fast, and is set to this speed just before takeoff."""
        check_simulator_url(url)
        self._url = url
        self._check_target = check_target
        self._connect = connect
        self._reply_timeout = reply_timeout
        self._speedup = speedup
        self._params: dict[str, float] = {}
        self._changed = threading.Condition()  # guards everything below it
        self._telemetry = Telemetry()
        self._last_heartbeat: float | None = None
        self._replies: dict[int, tuple[int, int]] = {}  # command: (how many replies so far, latest result)
        self._order = 0
        self._sending = threading.Lock()
        self._stop = threading.Event()
        self._conn = None
        self._reader: threading.Thread | None = None

    # ---- connection ----

    def start(self, timeout: float = 30) -> None:
        self._conn = self._connect(self._url)
        self._reader = threading.Thread(target=self._read, name="mavlink-reader", daemon=True)
        self._reader.start()
        try:
            self._wait(lambda t: t.mode is not None, timeout, "a heartbeat")
            for message_id, per_second in RATES.items():
                self._command(None, mav.MAV_CMD_SET_MESSAGE_INTERVAL, message_id, 1_000_000 / per_second)
        except BaseException:
            self.close()
            raise

    def close(self) -> None:
        self._stop.set()
        if self._reader:
            self._reader.join(2)
        if self._conn:
            self._conn.close()

    @property
    def telemetry(self) -> Telemetry:
        with self._changed:
            return self._telemetry

    @property
    def connected(self) -> bool:
        with self._changed:
            return self._is_connected()

    def _is_connected(self) -> bool:
        return self._last_heartbeat is not None and time.monotonic() - self._last_heartbeat < LINK_LOST_AFTER

    # ---- orders ----

    def new_order(self) -> int:
        """Take the next number. Everything ordered before this stops."""
        with self._changed:
            self._order += 1
            self._changed.notify_all()  # wakes the older order, so it can give up
            return self._order

    def is_newest(self, order: int) -> bool:
        with self._changed:
            return order == self._order

    def take_off(self, up: float, order: int | None = None, timeout: float = 90) -> None:
        """Wait until the drone is ready, then arm and climb."""
        order = order or self.new_order()
        self._wait(lambda t: t.up is not None, timeout, "a position", order)
        self._check_target(self.telemetry.east, self.telemetry.north, up)
        self._set_mode("GUIDED", order)
        self._arm(order, timeout)
        if self._speedup:
            self._set_param("SIM_SPEEDUP", self._speedup)
        self._command(order, mav.MAV_CMD_NAV_TAKEOFF, 0, 0, 0, 0, 0, 0, up)
        self._wait(lambda t: t.up >= up - 1, timeout, f"the climb to {up:g} m", order)

    def go_to(self, east: float, north: float, up: float, order: int | None = None,
              timeout: float = 90, within: float = 1.5, heading: float | None = None) -> None:
        """Fly in a straight line and wait until the drone is there. `heading`: which way to face."""
        order = order or self.new_order()
        self.head_for(east, north, up, order, heading)
        self._wait(lambda t: math.dist((t.east, t.north, t.up), (east, north, up)) <= within,
                   timeout, f"arrival at ({east:g}, {north:g})", order)

    def head_for(self, east: float, north: float, up: float, order: int, heading: float | None = None) -> None:
        """Set off without waiting. Sending a new place again and again is how the drone follows something."""
        self._check_target(east, north, up)
        if self.telemetry.landed is not False:
            raise DroneError("The drone must be in the air first")
        if self.telemetry.mode != "GUIDED":
            self._set_mode("GUIDED", order)
        self._send(order, lambda m: m.set_position_target_local_ned_send(
            0, self._conn.target_system, self._conn.target_component,
            mav.MAV_FRAME_LOCAL_NED, POSITION_ONLY if heading is None else POSITION_AND_HEADING,
            *site_to_ned(east, north, up), 0, 0, 0, 0, 0, 0, math.radians(heading or 0), 0))

    def hold(self, order: int | None = None) -> None:
        """Stop and hover now. Cancels whatever else was going on."""
        self._set_mode("BRAKE", order or self.new_order())

    def wait_until_still(self, order: int, timeout: float = 20) -> None:
        self._wait(lambda t: (t.speed or 0) < 0.5, timeout, "the drone to stop", order)

    def return_home(self, order: int | None = None, timeout: float = 180) -> None:
        """Fly home, land and wait until the motors stop."""
        order = order or self.new_order()
        self._set_mode("RTL", order)
        self._wait(lambda t: t.landed and not t.armed, timeout, "landing at home", order)

    # ---- sending ----

    def _check_order(self, order: int | None) -> None:
        if order is not None and order != self._order:
            raise Replaced("A newer order took over")

    def _send(self, order: int | None, write: Callable) -> None:
        with self._sending:
            with self._changed:
                self._check_order(order)
                if not self._is_connected():
                    raise DroneError("The connection to the drone is down")
            write(self._conn.mav)

    def _command(self, order: int | None, command: int, *params: float) -> None:
        """Send a command and wait for the drone's answer. Silence is retried twice, a refusal never."""
        padded = (list(params) + [0] * 7)[:7]
        name = mav.enums["MAV_CMD"][command].name
        for attempt in range(3):
            with self._changed:
                seen = self._replies.get(command, (0, 0))[0]
            self._send(order, lambda m: m.command_long_send(
                self._conn.target_system, self._conn.target_component, command, attempt, *padded))
            with self._changed:
                answered = self._changed.wait_for(
                    lambda: self._replies.get(command, (0, 0))[0] > seen or (order is not None and order != self._order),
                    self._reply_timeout)
                self._check_order(order)
                if answered:
                    result = self._replies[command][1]
                    if result == mav.MAV_RESULT_ACCEPTED:
                        return
                    reason = mav.enums["MAV_RESULT"][result].name
                    raise CommandRefused(f"{name}: {reason}. {self._telemetry.last_text}".strip())
        raise DroneError(f"{name}: no answer from the drone")

    def _set_param(self, name: str, value: float) -> None:
        """Change a setting and wait until the drone repeats it back."""
        for _ in range(3):
            with self._changed:
                self._params.pop(name, None)
            self._send(None, lambda m: m.param_set_send(
                self._conn.target_system, self._conn.target_component, name.encode(), value, mav.MAV_PARAM_TYPE_REAL32))
            with self._changed:
                if self._changed.wait_for(lambda: self._params.get(name) == value, self._reply_timeout):
                    return
        raise DroneError(f"The drone didn't accept {name}={value}")

    def _set_mode(self, name: str, order: int) -> None:
        self._command(order, mav.MAV_CMD_DO_SET_MODE, mav.MAV_MODE_FLAG_CUSTOM_MODE_ENABLED, MODE_NUMBERS[name])
        self._wait(lambda t: t.mode == name, 5, f"mode {name}", order)

    def _arm(self, order: int, timeout: float) -> None:
        """The drone refuses to arm until its GPS settles, so ask again until it agrees."""
        deadline = time.monotonic() + timeout
        while True:
            try:
                self._command(order, mav.MAV_CMD_COMPONENT_ARM_DISARM, 1)
                break
            except CommandRefused:
                if time.monotonic() >= deadline:
                    raise
            with self._changed:
                self._changed.wait_for(lambda: order != self._order, 1)
        self._wait(lambda t: t.armed, 5, "the motors to start", order)

    def _wait(self, test: Callable[[Telemetry], bool], timeout: float, what: str, order: int | None = None) -> None:
        deadline = time.monotonic() + timeout
        with self._changed:
            while True:
                self._check_order(order)
                if self._stop.is_set():
                    raise DroneError("The connection was closed")
                if self._last_heartbeat is not None and not self._is_connected():
                    raise DroneError(f"Lost the drone while waiting for {what}")
                if test(self._telemetry):
                    return
                left = deadline - time.monotonic()
                if left <= 0:
                    raise DroneError(f"Timed out waiting for {what}. {self._telemetry.last_text}".strip())
                self._changed.wait(min(left, 0.5))

    # ---- reading ----

    def _read(self) -> None:
        while not self._stop.is_set():
            try:
                message = self._conn.recv_match(blocking=True, timeout=0.2)
            except OSError:
                self._stop.wait(0.2)  # the connection broke; the missing heartbeat reports it
                continue
            if message is not None and message.get_srcComponent() == mav.MAV_COMP_ID_AUTOPILOT1:
                self._handle(message)

    def _handle(self, m) -> None:
        kind = m.get_type()
        new = {}
        if kind == "HEARTBEAT":
            new = {"mode": mavutil.mode_mapping_acm.get(m.custom_mode, str(m.custom_mode)),
                   "armed": bool(m.base_mode & mav.MAV_MODE_FLAG_SAFETY_ARMED)}
        elif kind == "LOCAL_POSITION_NED":
            east, north, up = ned_to_site(m.x, m.y, m.z)
            new = {"east": east, "north": north, "up": up}
        elif kind == "VFR_HUD":
            new = {"heading": m.heading, "speed": m.groundspeed}
        elif kind == "SYS_STATUS":
            new = {"battery": m.battery_remaining if m.battery_remaining >= 0 else None}
        elif kind == "EXTENDED_SYS_STATE":
            new = {"landed": m.landed_state == mav.MAV_LANDED_STATE_ON_GROUND}
        elif kind == "STATUSTEXT":
            new = {"last_text": m.text}
        with self._changed:
            if kind == "HEARTBEAT":
                self._last_heartbeat = time.monotonic()
            elif kind == "PARAM_VALUE":
                self._params[m.param_id] = m.param_value
            elif kind == "COMMAND_ACK" and m.result != mav.MAV_RESULT_IN_PROGRESS:
                self._replies[m.command] = (self._replies.get(m.command, (0, 0))[0] + 1, m.result)
            self._telemetry = replace(self._telemetry, **new)
            self._changed.notify_all()
