"""The drone connection, tested with a pretend drone so no simulator is needed."""
import queue
import threading
import time
from types import SimpleNamespace

import pytest

from api.mavlink.link import MODE_NUMBERS, CommandRefused, DroneError, DroneLink, Replaced, check_simulator_url, mav

ACCEPTED, DENIED = mav.MAV_RESULT_ACCEPTED, mav.MAV_RESULT_DENIED


class FakeDrone:
    """Answers like ArduPilot. It climbs at once, but only reaches a target if `moves` is true."""

    target_system = target_component = 1

    def __init__(self):
        self.mav = self
        self.inbox = queue.Queue()
        self.sent = []       # command numbers and "target", in order
        self.targets = []    # (x, y, z, type_mask)
        self.results = {}    # command: result to answer with. None means stay silent
        self.arm_refusals = 0
        self.mode, self.armed, self.moves, self.alive = "STABILIZE", False, True, True
        self.position = (0.0, 0.0, 0.0)

    def say(self, kind, **fields):
        self.inbox.put(SimpleNamespace(get_type=lambda: kind, get_srcComponent=lambda: 1, **fields))

    def report(self):
        self.say("HEARTBEAT", custom_mode=MODE_NUMBERS[self.mode], base_mode=128 if self.armed else 0)
        x, y, z = self.position
        self.say("LOCAL_POSITION_NED", x=x, y=y, z=z)
        self.say("EXTENDED_SYS_STATE", landed_state=1 if z > -0.5 else 2)

    def recv_match(self, blocking, timeout):
        try:
            return self.inbox.get(timeout=0.02)
        except queue.Empty:
            if self.alive:
                self.report()
            return None

    def close(self):
        pass

    def command_long_send(self, system, component, command, attempt, *p):
        self.sent.append(command)
        result = self.results.get(command, ACCEPTED)
        if command == mav.MAV_CMD_COMPONENT_ARM_DISARM and self.arm_refusals:
            self.arm_refusals -= 1
            result = mav.MAV_RESULT_FAILED
        if result is None:
            return
        if result == ACCEPTED:
            if command == mav.MAV_CMD_DO_SET_MODE:
                self.mode = next(n for n, number in MODE_NUMBERS.items() if number == p[1])
                if self.mode == "RTL":
                    self.position, self.armed = (0.0, 0.0, 0.0), False
            elif command == mav.MAV_CMD_COMPONENT_ARM_DISARM:
                self.armed = True
            elif command == mav.MAV_CMD_NAV_TAKEOFF:
                self.position = (0.0, 0.0, -p[6])
        self.say("COMMAND_ACK", command=command, result=result)

    def set_position_target_local_ned_send(self, t, system, component, frame, mask, x, y, z, *rest):
        self.sent.append("target")
        self.targets.append((x, y, z, mask))
        if self.moves:
            self.position = (x, y, z)


@pytest.fixture
def drone():
    return FakeDrone()


@pytest.fixture
def link(drone):
    link = DroneLink("tcp:127.0.0.1:5760", connect=lambda url: drone, reply_timeout=0.2)
    link.start(timeout=5)
    yield link
    link.close()


def start_flight(link, drone):
    """Send the drone on a trip it never finishes. Returns the thread and the errors it ended with."""
    drone.moves = False
    errors = []

    def fly():
        try:
            link.go_to(20, 65, 25)
        except DroneError as error:
            errors.append(error)

    thread = threading.Thread(target=fly)
    thread.start()
    deadline = time.monotonic() + 3
    while not drone.targets and time.monotonic() < deadline:
        time.sleep(0.01)
    assert drone.targets
    return thread, errors


@pytest.mark.parametrize("url", ["tcp:127.0.0.1:5760", "tcp:localhost:5760"])
def test_a_local_simulator_is_allowed(url):
    check_simulator_url(url)


@pytest.mark.parametrize("url", ["COM5", "/dev/ttyUSB0", "udpin:0.0.0.0:14550", "tcp:192.168.1.20:5760",
                                 "tcp:127.0.0.1.example.com:5760", ""])
def test_anything_that_could_be_a_real_drone_is_refused(url):
    with pytest.raises(ValueError):
        DroneLink(url)


def test_a_whole_flight(link, drone):
    link.take_off(25)
    link.go_to(east=20, north=65, up=25)
    assert drone.targets == [(65, 20, -25, 3576)]
    link.return_home()
    assert link.telemetry.landed and not link.telemetry.armed


def test_it_keeps_asking_to_arm_until_the_drone_is_ready(link, drone):
    drone.arm_refusals = 1
    link.take_off(25)
    assert drone.sent.count(mav.MAV_CMD_COMPONENT_ARM_DISARM) == 2


def test_it_will_not_fly_while_on_the_ground(link, drone):
    with pytest.raises(DroneError, match="in the air"):
        link.go_to(20, 65, 25)
    assert drone.targets == []


def test_hold_interrupts_a_flight(link, drone):
    link.take_off(25)
    thread, errors = start_flight(link, drone)
    link.hold()
    thread.join(2)
    assert not thread.is_alive()
    assert isinstance(errors[0], Replaced)
    assert drone.mode == "BRAKE"
    assert drone.sent[-1] == mav.MAV_CMD_DO_SET_MODE  # nothing from the old flight came after


def test_an_older_order_cannot_send_after_a_newer_one(link, drone):
    old = link._new_order()
    link.hold()
    count = len(drone.sent)
    with pytest.raises(Replaced):
        link._set_mode("GUIDED", old)
    assert len(drone.sent) == count


def test_a_refusal_is_not_repeated(link, drone):
    drone.results[mav.MAV_CMD_DO_SET_MODE] = DENIED
    with pytest.raises(CommandRefused):
        link.hold()
    assert drone.sent.count(mav.MAV_CMD_DO_SET_MODE) == 1


def test_silence_is_retried_then_reported(link, drone):
    drone.results[mav.MAV_CMD_DO_SET_MODE] = None
    with pytest.raises(DroneError, match="no answer"):
        link.hold()
    assert drone.sent.count(mav.MAV_CMD_DO_SET_MODE) == 3


def test_a_lost_drone_is_reported(link, drone):
    link.take_off(25)
    thread, errors = start_flight(link, drone)
    drone.alive = False
    thread.join(5)
    assert "Lost the drone" in str(errors[0])
    assert not link.connected
