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
from api.safety import check_target, distance_to_people
from api.settings import load_site, setting
from api.world.scene import CableTheft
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


def test_it_never_comes_closer_than_15_metres_to_people():
    """Watches the real path, not just the plan: every position on the live stream is measured."""
    app = create_app("test-key", partial(open_simulated_drone, speedup=4))
    with TestClient(app, headers={"X-Fenceline-Key": "test-key"}) as http:
        started = http.post("/v1/sessions", json={"scenario": "cable_theft"}).json()
        url = "/v1/sessions/" + started["session_id"]
        distances = []
        with http.websocket_connect(f"{url}/stream?view_token={started['view_token']}") as socket:

            def until(kind, moving=None):
                """Read the stream until a message of this kind. `moving`: or a state this test likes."""
                deadline = time.monotonic() + 60
                while time.monotonic() < deadline:
                    message = socket.receive_json()
                    if message["type"] == "state":
                        position = message["data"]["position"]
                        distances.append(distance_to_people(CableTheft.people, position["x"], position["y"]))
                        if moving and moving(message["data"]):
                            return
                    assert message["type"] != "command_failed" or message["data"]["code"] == "replaced", message
                    if message["type"] == kind:
                        return
                raise AssertionError(f"No {kind}")

            def step(number, action, **params):
                body = {"command_id": f"c{number}", "action": action, "params": params, "source": "voice", "confirmed": False}
                assert http.post(url + "/commands", json=body).status_code == 202
                until("command_completed")

            def seen():
                return {o["target_id"]: (o["activity"], o["distance"]) for o in http.get(url + "/scene").json()["objects"]}

            until("arrived")
            far = seen()
            print("On arrival", round(distances[-1], 1), "m:", far)
            for i in range(4):
                step(i, "adjust_distance", direction="closer")
                print("Closer", round(distances[-1], 1), "m:", seen())
            assert len(far) == 3 and {activity for activity, _ in far.values()} == {"unknown"}
            assert "standing by the truck" in {activity for activity, _ in seen().values()}
            assert distances[-1] < 17
            step(10, "adjust_distance", direction="farther")
            assert distances[-1] > 19 and len(seen()) == 3
            for i in range(20, 22):
                step(i, "adjust_distance", direction="closer")
            step(30, "go_to_zone", zone="cable_store")
            step(31, "go_to_zone", zone="control_room")
            # The hardest case: "stop" at full speed, on the way to the people.
            body = {"command_id": "c32", "action": "go_to_zone", "params": {"zone": "north_fence"}, "source": "voice", "confirmed": False}
            assert http.post(url + "/commands", json=body).status_code == 202
            until(None, moving=lambda s: s["speed"] > 8 and distances[-1] < 50)
            began = distances[-1]
            http.post(url + "/commands", json={"command_id": "c33", "action": "hold_position", "params": {}, "source": "keypad", "confirmed": False})
            until(None, moving=lambda s: s["mode"] == "holding" and s["speed"] < 0.5)
            print(f"Hold at full speed {began:.0f} m away: stopped {distances[-1]:.1f} m away")
        print("Closest over the whole flight:", round(min(distances), 1), "m")
        assert min(distances) >= 15
