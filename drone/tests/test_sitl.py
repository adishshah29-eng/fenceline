"""Real flights in the ArduPilot simulator, at four times speed. Run with: pytest -m sitl -s"""
import math
import threading
import time
from functools import partial

import pytest
from fastapi.testclient import TestClient

from api.main import create_app, open_simulated_drone
from api.mavlink.link import DroneLink, Replaced
from api.mavlink.simulator import Simulator
from api.safety import check_target
from api.settings import load_site, setting
from scripts.visit_zones import fly

pytestmark = pytest.mark.sitl


@pytest.fixture
def link():
    with Simulator():
        link = DroneLink(setting("MAVLINK_URL", "tcp:127.0.0.1:5760"), partial(check_target, load_site()), speedup=4)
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


def test_the_api_flies_the_simulator():
    app = create_app("test-key", partial(open_simulated_drone, speedup=4))
    with TestClient(app, headers={"X-Fenceline-Key": "test-key"}) as http:
        url = "/v1/sessions/" + http.post("/v1/sessions", json={"scenario": "cable_theft"}).json()["session_id"]

        def send(action, **params):
            body = {"command_id": f"{action}{params}", "action": action, "params": params, "source": "keypad", "confirmed": False}
            assert http.post(url + "/commands", json=body).status_code == 202

        def wait_for(test, seconds=60):
            deadline = time.monotonic() + seconds
            while time.monotonic() < deadline:
                state = http.get(url + "/state").json()
                if test(state):
                    return state
                time.sleep(0.05)
            raise AssertionError(state)

        wait_for(lambda s: s["mode"] == "taking_off" and s["position"]["altitude"] > 5)
        send("hold_position")  # stopped while still climbing, below the lowest allowed height
        held = wait_for(lambda s: s["mode"] == "holding" and s["speed"] < 0.5)
        print("Held during the climb at", held["position"])
        send("go_to_zone", zone="control_room")
        wait_for(lambda s: s["mode"] == "holding" and s["zone"] == "control_room")
        send("return_home")
        wait_for(lambda s: s["mode"] == "landed")
