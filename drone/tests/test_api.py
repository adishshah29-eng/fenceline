"""The API with a pretend drone. Answers are checked against shared/schemas/."""
import copy
import itertools
import json
import time

import pytest
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator
from starlette.websockets import WebSocketDisconnect

from api.main import create_app
from api.mavlink.link import DroneLink, mav
from api.safety import distance_to_people
from api.settings import DRONE_DIR, load_site
from api.world.scene import CableTheft
from tests.test_world import PEOPLE
from tests.fakes import FakeDrone

KEY = {"X-Fenceline-Key": "test-key"}
SCHEMAS = DRONE_DIR.parent / "shared" / "schemas"


def check(answer: dict, schema: str) -> dict:
    Draft202012Validator(json.loads((SCHEMAS / f"{schema}.schema.json").read_text(encoding="utf-8"))).validate(answer)
    return answer


def eventually(test, seconds=5):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if test():
            return
        time.sleep(0.02)
    raise AssertionError("It never happened")


class Site:
    """The API, its pretend drone and shortcuts for calling it."""

    def __init__(self, site=None, seconds=600, drones=1):
        self.drone = FakeDrone()  # number 0
        self.others = {n: FakeDrone() for n in range(1, drones)}
        self.broken = set()  # numbers that refuse to start
        self.stopped = 0
        self.ids = itertools.count(1)
        self.app = create_app("test-key", self.open_drone, site, seconds, drones)
        self.http = TestClient(self.app, headers=KEY)

    def open_drone(self, check_target, number):
        if number in self.broken:
            raise RuntimeError("Port 5760 is busy")
        drone = self.others.get(number, self.drone)
        link = DroneLink("tcp:127.0.0.1:5760", check_target, connect=lambda url: drone, reply_timeout=0.3)

        def stop():
            self.stopped += 1

        return link, stop

    def start(self, scenario="cable_theft"):
        answer = self.http.post("/v1/sessions", json={"scenario": scenario})
        assert answer.status_code == 201, answer.text
        self.session = check(answer.json(), "session")
        self.url = f"/v1/sessions/{self.session['session_id']}"
        return self

    def state(self):
        answer = self.http.get(self.url + "/state")
        assert answer.status_code == 200
        return check(answer.json(), "state")

    def wait_for(self, mode):
        eventually(lambda: self.state()["mode"] == mode)

    def send(self, action, params=None, confirmed=False, command_id=None):
        body = {"command_id": command_id or f"cmd_{next(self.ids)}", "action": action, "params": params or {},
                "source": "voice", "confirmed": confirmed}
        answer = self.http.post(self.url + "/commands", json=body)
        check(answer.json(), "command_accepted" if answer.status_code == 202 else "error")
        return answer

    def scene(self):
        answer = self.http.get(self.url + "/scene")
        assert answer.status_code == 200
        return check(answer.json(), "scene")["objects"]

    def from_people(self):
        position = self.state()["position"]
        return distance_to_people(CableTheft.on_foot, position["x"], position["y"])

    def adjust(self, direction):
        """One step, waiting until it is finished."""
        with watch(self) as socket:
            assert self.send("adjust_distance", {"direction": direction}).status_code == 202
            Stream(socket).next("command_completed")

    def refused(self, *args, **kwargs):
        answer = self.send(*args, **kwargs)
        return answer.status_code, answer.json()["error"]["code"]


@pytest.fixture
def world():
    world = Site()
    with world.http:
        yield world.start()


def test_an_alarm_sends_the_drone_to_the_north_fence(world):
    world.wait_for("holding")
    state = world.state()
    assert state["zone"] == "north_fence"
    assert state["position"]["altitude"] == 25
    assert 24.5 < distance_to_people(CableTheft.on_foot, state["position"]["x"], state["position"]["y"]) < 26


def test_it_flies_to_a_zone_and_comes_home(world):
    world.wait_for("holding")
    assert world.send("go_to_zone", {"zone": "main_gate"}).status_code == 202
    eventually(lambda: world.state()["zone"] == "main_gate")
    assert world.send("return_home").status_code == 202
    world.wait_for("landed")
    assert world.state()["zone"] is None


def test_it_takes_off_again_after_landing(world):
    world.wait_for("holding")
    world.send("return_home")
    world.wait_for("landed")
    world.send("go_to_zone", {"zone": "cable_store"})
    eventually(lambda: world.state()["zone"] == "cable_store")


def test_hold_stops_a_trip(world):
    world.wait_for("holding")
    world.drone.moves = False
    world.send("go_to_zone", {"zone": "main_gate"})
    world.wait_for("flying")
    assert world.send("hold_position").status_code == 202
    world.wait_for("holding")
    assert world.drone.mode == "BRAKE"


def test_the_last_of_many_quick_commands_wins(world):
    world.wait_for("holding")
    for _ in range(10):
        world.send("go_to_zone", {"zone": "main_gate"})
        world.send("hold_position")
        eventually(lambda: world.drone.mode == "BRAKE")
        targets = len(world.drone.targets)
        time.sleep(0.05)
        assert world.drone.mode == "BRAKE" and len(world.drone.targets) == targets


def test_hold_during_startup_keeps_the_drone_on_the_ground():
    world = Site()
    world.drone.arm_refusals = 1000  # not ready to fly yet
    with world.http:
        world.start()
        eventually(lambda: mav.MAV_CMD_COMPONENT_ARM_DISARM in world.drone.sent)
        assert world.send("hold_position").status_code == 202
        world.wait_for("landed")
        world.drone.arm_refusals = 0
        time.sleep(1.2)  # long enough for the old order to try again
        assert not world.drone.armed


def test_the_same_command_id_does_nothing_new(world):
    world.wait_for("holding")
    first = world.send("go_to_zone", {"zone": "main_gate"}, command_id="same")
    eventually(lambda: world.state()["zone"] == "main_gate")
    targets = len(world.drone.targets)
    again = world.send("go_to_zone", {"zone": "cable_store"}, command_id="same")
    assert (again.status_code, again.json()) == (first.status_code, first.json())
    time.sleep(0.1)
    assert len(world.drone.targets) == targets


def test_a_zone_outside_the_fence_is_never_flown_to():
    site = copy.deepcopy(load_site())
    site["zones"]["main_gate"]["y"] = -80
    world = Site(site)
    with world.http:
        world.start().wait_for("holding")
        targets = len(world.drone.targets)
        world.send("go_to_zone", {"zone": "main_gate"})
        eventually(lambda: world.drone.mode == "BRAKE")
        assert len(world.drone.targets) == targets


def test_low_battery_brings_it_home_and_blocks_new_trips(world):
    world.wait_for("holding")
    world.drone.battery = 20
    eventually(lambda: world.drone.mode == "RTL")
    world.wait_for("landed")
    assert world.refused("go_to_zone", {"zone": "main_gate"}) == (409, "low_battery")
    assert world.send("hold_position").status_code == 202


def test_the_scene_says_more_from_close_by(world):
    assert world.scene() == []  # still at home, too far away
    world.wait_for("holding")
    far = world.scene()
    assert sorted(thing["target_id"] for thing in far) == ["person_1", "person_2", "truck_1"]
    assert {thing["activity"] for thing in far} == {"unknown"}
    world.adjust("closer")
    world.adjust("closer")
    near = world.scene()
    assert "standing by the truck" in [thing["activity"] for thing in near]
    assert min(t["distance"] for t in near) < min(t["distance"] for t in far)
    world.send("go_to_zone", {"zone": "main_gate"})
    eventually(lambda: world.state()["zone"] == "main_gate")
    assert world.scene() == []


def test_closer_stops_at_the_limit_and_still_completes(world):
    world.wait_for("holding")
    for _ in range(6):
        world.adjust("closer")
    assert 15 <= world.from_people() < 17
    assert all(distance_to_people(PEOPLE, y, x) >= 15 for x, y, *_ in world.drone.targets)
    assert world.state()["zone"] == "north_fence"
    world.adjust("farther")
    assert 20 < world.from_people() < 22
    assert world.scene()  # it backs away without turning around


def test_it_backs_away_first_when_people_are_in_the_way(world):
    world.wait_for("holding")
    for _ in range(3):
        world.adjust("closer")
    world.send("go_to_zone", {"zone": "cable_store"})
    eventually(lambda: world.state()["zone"] == "cable_store")
    assert all(distance_to_people(PEOPLE, y, x) >= 15 for x, y, *_ in world.drone.targets)


@pytest.fixture
def quick_truck(monkeypatch):
    """The truck leaves after a few seconds, and drives fast."""
    monkeypatch.setattr(CableTheft, "loads", 1)
    monkeypatch.setattr("api.world.scene.WALKING_SPEED", 60)
    monkeypatch.setattr("api.world.scene.DRIVING_SPEED", 40)
    monkeypatch.setattr("api.session.FOLLOW_EVERY", 0.05)


def test_it_follows_the_truck_and_stops_at_the_fence(quick_truck):
    world = Site()
    with world.http:
        world.start().wait_for("holding")
        with watch(world) as socket:
            stream = Stream(socket)
            assert world.refused("follow_target", {"target_id": "truck_1"}) == (409, "confirmation_required")
            assert world.send("follow_target", {"target_id": "truck_1"}, confirmed=True).status_code == 202
            eventually(lambda: world.state()["mode"] == "following")
            assert world.state()["target_id"] == "truck_1"
            eventually(lambda: "command_completed" in [m["type"] for m in [stream.next("warning", "command_completed")]], 25)
        state = world.state()
        assert (state["mode"], state["target_id"]) == ("holding", None)
        assert state["position"]["x"] > 90
        for x, y, *_ in world.drone.targets:
            assert y <= 98 and distance_to_people(PEOPLE, y, x) >= 15


def test_it_says_when_it_loses_what_it_follows(quick_truck, monkeypatch):
    monkeypatch.setattr("api.session.LOST_AFTER", 0.1)
    world = Site()
    with world.http:
        world.start().wait_for("holding")
        with watch(world) as socket:
            stream = Stream(socket)
            world.send("follow_target", {"target_id": "person_1"}, confirmed=True)  # gets into the truck
            assert stream.next("warning")["data"]["code"] == "target_lost"
            assert stream.next("command_failed")["data"]["code"] == "target_lost"
        world.wait_for("holding")


def test_hold_stops_following(world):
    world.wait_for("holding")
    world.send("follow_target", {"target_id": "truck_1"}, confirmed=True)
    world.wait_for("following")
    world.send("hold_position")
    world.wait_for("holding")
    targets = len(world.drone.targets)
    time.sleep(0.7)
    assert len(world.drone.targets) == targets and world.state()["target_id"] is None


def test_the_false_alarm_is_a_dog():
    world = Site()
    with world.http:
        world.start("stray_dog").wait_for("holding")
        assert world.session["alarm_zone"] == world.state()["zone"] == "cable_store"
        assert [thing["type"] for thing in world.scene()] == ["dog"]
        world.adjust("closer")
        assert world.scene()[0]["activity"] in ("walking", "sniffing the ground")


def test_a_scene_that_is_not_built_yet_is_refused():
    with Site().http as http:
        assert http.post("/v1/sessions", json={"scenario": "worker_down"}).status_code == 422


def test_farther_stops_at_the_edge_of_the_site():
    site = copy.deepcopy(load_site())
    site["boundary"]["y_min"] = 38
    site["zones"] = {"north_fence": site["zones"]["north_fence"]}
    world = Site(site)
    world.drone.position = (45.0, 10.0, 0.0)  # not a real place to start, but it keeps this short
    with world.http:
        world.start().wait_for("holding")
        with watch(world) as socket:
            world.send("adjust_distance", {"direction": "farther"})
            assert Stream(socket).next("warning")["data"]["code"] == "boundary_reached"
        assert world.state()["position"]["y"] == 40


def test_a_moving_drone_stops_before_it_goes_closer(world):
    world.wait_for("holding")
    world.drone.speed = 8.0
    eventually(lambda: world.state()["speed"] == 8)
    targets = len(world.drone.targets)
    world.send("adjust_distance", {"direction": "closer"})
    eventually(lambda: world.drone.mode == "BRAKE")
    time.sleep(0.1)
    assert len(world.drone.targets) == targets
    world.drone.speed = 0.0
    eventually(lambda: len(world.drone.targets) == targets + 1)


def test_closer_needs_someone_in_view(world):
    world.wait_for("holding")
    world.send("go_to_zone", {"zone": "main_gate"})
    eventually(lambda: world.state()["zone"] == "main_gate")
    assert world.refused("adjust_distance", {"direction": "closer"}) == (404, "target_not_found")


def test_refusals(world):
    assert world.refused("go_to_zone", {"zone": "east_gate"}) == (422, "unknown_zone")
    assert world.refused("follow_target", {"target_id": "truck_1"}) == (409, "confirmation_required")
    assert world.refused("follow_target", {"target_id": "truck_1"}, confirmed=True) == (404, "target_not_found")


@pytest.mark.parametrize("change", [{"action": "do_a_flip"}, {"params": {}}, {"confirmed": "yes"}, {"source": "tv"},
                                    {"command_id": ""}])
def test_badly_formed_commands(world, change):
    body = {"command_id": "x", "action": "go_to_zone", "params": {"zone": "main_gate"}, "source": "voice", "confirmed": False}
    answer = world.http.post(world.url + "/commands", json=body | change)
    assert answer.status_code == 422
    assert check(answer.json(), "error")["error"]["code"] == "invalid_command"


def test_unknown_extra_fields_are_ignored(world):
    body = {"command_id": "x", "action": "hold_position", "params": {}, "source": "voice", "confirmed": False, "mood": "calm"}
    assert world.http.post(world.url + "/commands", json=body).status_code == 202


def test_a_lost_drone_shows_as_an_error(world):
    world.wait_for("holding")
    world.drone.alive = False
    world.wait_for("error")
    assert world.refused("go_to_zone", {"zone": "main_gate"}) == (503, "drone_unavailable")
    assert world.send("hold_position").status_code == 202


def test_only_one_session_at_a_time_and_closing_frees_it(world):
    busy = world.http.post("/v1/sessions", json={"scenario": "cable_theft"})
    assert (busy.status_code, check(busy.json(), "error")["error"]["code"]) == (503, "drone_unavailable")
    assert world.http.delete(world.url).status_code == 204
    assert world.stopped == 1
    assert world.http.get(world.url + "/state").status_code == 404
    world.drone = FakeDrone()
    world.start().wait_for("holding")


def test_two_sessions_do_not_affect_each_other():
    world = Site(drones=2)
    with world.http:
        first, second = world.start().url, world.start().url
        assert first != second

        def zone(url):
            return world.http.get(url + "/state").json()["zone"]

        eventually(lambda: zone(first) == zone(second) == "north_fence")
        full = world.http.post("/v1/sessions", json={"scenario": "cable_theft"})
        assert (full.status_code, full.json()["error"]["code"]) == (503, "drone_unavailable")
        world.url = second
        world.send("go_to_zone", {"zone": "main_gate"})
        eventually(lambda: zone(second) == "main_gate")
        assert zone(first) == "north_fence"
        assert world.http.delete(first).status_code == 204
        assert zone(second) == "main_gate"
        world.drone = FakeDrone()
        assert world.start().url not in (first, second)  # the freed drone is used again


def test_a_drone_that_will_not_start_is_skipped():
    world = Site(drones=2)
    world.broken = {0}
    with world.http:
        world.start().wait_for("holding")
        world.broken = {0, 1}
        assert world.http.post("/v1/sessions", json={"scenario": "cable_theft"}).status_code == 503


def test_a_session_closes_by_itself():
    world = Site(seconds=0.5)
    with world.http:
        world.start()
        eventually(lambda: world.http.get(world.url + "/state").status_code == 404)
        eventually(lambda: world.stopped == 1)


def test_stopping_the_server_stops_the_drone():
    world = Site()
    with world.http:
        world.start()
    assert world.stopped == 1


@pytest.mark.parametrize("headers", [{}, {"X-Fenceline-Key": "wrong"}])
def test_the_key_is_required(headers):
    with TestClient(Site().app) as http:
        answer = http.post("/v1/sessions", json={"scenario": "cable_theft"}, headers=headers)
        assert (answer.status_code, check(answer.json(), "error")["error"]["code"]) == (401, "unauthorized")
        assert http.get("/healthz").json() == {"status": "ok"}


def test_it_will_not_start_without_a_key():
    with pytest.raises(RuntimeError):
        create_app("")


def test_the_test_page_does_not_contain_the_key(world):
    page = world.http.get("/test").text
    assert "north_fence" in page and "test-key" not in page


class Stream:
    """Reads the live stream and checks every message against the contract."""

    def __init__(self, socket):
        self.socket = socket

    def next(self, *kinds):
        """The next message of one of these kinds, skipping the others."""
        for _ in range(200):
            message = check(self.socket.receive_json(), "stream_message")
            if message["type"] == "state":
                check(message["data"], "state")
            if message["type"] in kinds:
                return message
        raise AssertionError(f"No {kinds} message came")


def watch(world):
    return world.http.websocket_connect(f"{world.url}/stream?view_token={world.session['view_token']}")


def test_the_stream_reports_a_trip(world):
    world.wait_for("holding")
    with watch(world) as socket:
        stream = Stream(socket)
        assert stream.next("state")["data"]["session_id"] == world.session["session_id"]
        world.send("go_to_zone", {"zone": "main_gate"}, command_id="trip")
        assert stream.next("arrived")["data"] == {"zone": "main_gate"}
        assert stream.next("command_completed")["data"] == {"command_id": "trip", "action": "go_to_zone"}
        assert stream.next("state")["data"]["zone"] == "main_gate"


def test_the_stream_says_when_a_command_was_replaced(world):
    world.wait_for("holding")
    world.drone.moves = False
    with watch(world) as socket:
        stream = Stream(socket)
        world.send("go_to_zone", {"zone": "main_gate"}, command_id="old")
        world.wait_for("flying")
        world.send("hold_position", command_id="new")
        ends = {m["data"]["command_id"]: m for m in (stream.next("command_failed", "command_completed") for _ in range(2))}
        assert ends["old"]["data"]["code"] == "replaced"
        assert ends["new"]["type"] == "command_completed"


def test_the_stream_warns_about_low_battery(world):
    world.wait_for("holding")
    with watch(world) as socket:
        world.drone.battery = 20
        assert Stream(socket).next("warning")["data"]["code"] == "low_battery"


def test_the_stream_sends_about_five_states_a_second(world):
    with watch(world) as socket:
        stream = Stream(socket)
        stream.next("state")
        started = time.monotonic()
        for _ in range(5):
            stream.next("state")
        assert 0.8 < time.monotonic() - started < 1.5


def test_the_stream_ends_with_the_session(world):
    with watch(world) as socket, watch(world) as second:
        world.http.delete(world.url)
        for viewer in (socket, second):
            Stream(viewer).next("session_ended")
            with pytest.raises(WebSocketDisconnect):
                viewer.receive_json()


def test_the_stream_shows_everyone_even_if_the_drone_cannot(world):
    with watch(world) as socket:
        actors = Stream(socket).next("actors")["data"]["actors"]
    assert [a["target_id"] for a in actors] == ["person_1", "person_2", "truck_1"]
    assert set(actors[0]) == {"target_id", "type", "x", "y", "heading", "activity"}


def post_event(world, kind, **data):
    return world.http.post(world.url + "/events", json={"type": kind, "data": data})


def test_the_stream_passes_on_the_call(world):
    with watch(world) as socket:
        stream = Stream(socket)
        assert post_event(world, "call_status", status="answered").status_code == 202
        assert post_event(world, "transcript", speaker="guard", text="Get closer.", mood="calm").status_code == 202
        assert stream.next("call_status")["data"] == {"status": "answered"}
        assert stream.next("transcript")["data"] == {"speaker": "guard", "text": "Get closer."}


def test_a_late_viewer_gets_what_was_said_before_but_the_agent_does_not(world):
    for text in ("One", "Two"):
        post_event(world, "transcript", speaker="agent", text=text)
    with watch(world) as socket:
        stream = Stream(socket)
        assert [stream.next("transcript")["data"]["text"] for _ in range(2)] == ["One", "Two"]
        post_event(world, "transcript", speaker="guard", text="Three")
        assert stream.next("transcript")["data"]["text"] == "Three"  # once, and in order
    with world.http.websocket_connect(world.url + "/stream", headers=KEY) as socket:
        post_event(world, "transcript", speaker="guard", text="Four")
        assert Stream(socket).next("transcript")["data"]["text"] == "Four"


@pytest.mark.parametrize("body", [
    {"type": "transcript", "data": {"speaker": "robot", "text": "Hi"}},
    {"type": "transcript", "data": {"speaker": "guard"}},
    {"type": "call_status", "data": {"status": "busy"}},
    {"type": "state", "data": {}},
    {"data": {}},
])
def test_badly_formed_events(world, body):
    answer = world.http.post(world.url + "/events", json=body)
    assert (answer.status_code, check(answer.json(), "error")["error"]["code"]) == (422, "invalid_command")


def test_events_need_the_key_and_a_running_session(world):
    body = {"type": "call_status", "data": {"status": "ended"}}
    token = world.session["view_token"]  # a viewer may only watch
    assert TestClient(world.app).post(f"{world.url}/events?view_token={token}", json=body).status_code == 401
    assert world.http.post("/v1/sessions/ses_other/events", json=body).status_code == 404


def test_the_agent_can_watch_with_its_key(world):
    with world.http.websocket_connect(world.url + "/stream", headers=KEY) as socket:
        Stream(socket).next("state")


def test_the_stream_refuses_strangers():
    world = Site()
    with world.http:
        world.start()
        stranger = TestClient(world.app)
        token = world.session["view_token"]
        for path in [world.url + "/stream", world.url + "/stream?view_token=wrong",
                     f"/v1/sessions/ses_other/stream?view_token={token}"]:
            with pytest.raises(WebSocketDisconnect), stranger.websocket_connect(path):
                pass
        with stranger.websocket_connect(f"{world.url}/stream?view_token={token}"):
            pass
