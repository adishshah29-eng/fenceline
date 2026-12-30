"""The drone connection, tested with a pretend drone so no simulator is needed."""
import threading
import time

import pytest

from api.mavlink.link import CommandRefused, DroneError, DroneLink, Replaced, check_simulator_url, mav
from tests.fakes import FakeDrone


def allow_anything(east, north, up):
    pass


@pytest.fixture
def drone():
    return FakeDrone()


@pytest.fixture
def link(drone):
    link = DroneLink("tcp:127.0.0.1:5760", allow_anything, connect=lambda url: drone, reply_timeout=0.2)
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
        DroneLink(url, allow_anything)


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
    old = link.new_order()
    link.hold()
    count = len(drone.sent)
    with pytest.raises(Replaced):
        link._set_mode("GUIDED", old)
    assert len(drone.sent) == count


def test_a_refusal_is_not_repeated(link, drone):
    drone.results[mav.MAV_CMD_DO_SET_MODE] = mav.MAV_RESULT_DENIED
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


def test_a_late_start_cannot_jump_ahead_of_a_newer_order(link, drone):
    link.take_off(25)
    trip = link.new_order()
    link.hold(link.new_order())
    with pytest.raises(Replaced):
        link.go_to(20, 65, 25, trip)
    assert drone.targets == []


def test_a_forbidden_position_never_reaches_the_drone(drone):
    def forbid(east, north, up):
        if east > 100:
            raise PermissionError

    link = DroneLink("tcp:127.0.0.1:5760", forbid, connect=lambda url: drone)
    link.start(timeout=5)
    link.take_off(25)
    with pytest.raises(PermissionError):
        link.go_to(101, 0, 25)
    link.close()
    assert drone.targets == []


def test_the_simulator_is_at_flying_speed_before_takeoff(drone):
    link = DroneLink("tcp:127.0.0.1:5760", allow_anything, connect=lambda url: drone, speedup=1)
    link.start(timeout=5)
    link.take_off(25)
    link.close()
    assert drone.params == {"SIM_SPEEDUP": 1}
    assert drone.sent.index("param") < drone.sent.index(mav.MAV_CMD_NAV_TAKEOFF)
