"""One real flight in the ArduPilot simulator, at four times speed. Run with: pytest -m sitl -s"""
import math
import threading
import time

import pytest

from api.mavlink.link import DroneLink, Replaced
from api.mavlink.simulator import Simulator
from api.settings import load_site, setting
from scripts.visit_zones import fly

pytestmark = pytest.mark.sitl


@pytest.fixture
def link():
    with Simulator(speedup=4):
        link = DroneLink(setting("MAVLINK_URL", "tcp:127.0.0.1:5760"))
        link.start()
        yield link
        link.close()


def test_visits_every_zone_and_comes_home(link):
    misses = fly(link, load_site())
    assert len(misses) == 6
    assert max(misses.values()) < 2, misses


def test_hold_stops_a_moving_drone_and_it_can_fly_on(link):
    link.take_off(25)
    errors = []

    def trip():
        try:
            link.go_to(0, -65, 25)
        except Replaced as error:
            errors.append(error)

    thread = threading.Thread(target=trip)
    thread.start()
    deadline = time.monotonic() + 20
    while (link.telemetry.speed or 0) < 5 and time.monotonic() < deadline:
        time.sleep(0.02)
    assert link.telemetry.speed >= 5
    before = link.telemetry
    link.hold()
    thread.join(5)
    assert errors
    time.sleep(2)  # 8 seconds for the drone
    stopped = link.telemetry
    slid = math.dist((before.east, before.north), (stopped.east, stopped.north))
    print(f"Moving at {before.speed:.1f} m/s, stopped after {slid:.1f} m")
    assert stopped.speed < 0.5
    assert stopped.north > -50  # well short of the gate
    link.go_to(0, 0, 25)
