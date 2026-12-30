import math

import pytest

from api.safety import check_target, distance_to_people, stop_at_boundary, stop_before_people, way_past_people
from api.errors import Refusal
from api.session import SPARE, WATCH_FROM
from api.settings import load_site
from api.world.camera import look
from api.world.scene import Actor, CableTheft

SITE = load_site()
PEOPLE = CableTheft.people
LIMIT = SITE["limits"]["min_distance_from_people"]


def test_people_never_leave_the_lines_the_drone_keeps_away_from():
    scene = CableTheft()
    seen = set()
    for tenth in range(1200):
        for actor in scene.actors(tenth / 10):
            if actor.type == "person":
                seen.add(actor.activity)
                assert distance_to_people(PEOPLE, actor.x, actor.y) < 0.05
    assert {"carrying cable", "loading cable into the truck"} <= seen


def test_the_camera_only_sees_what_is_near_and_in_front():
    someone = [Actor("person_1", "person", 0, 30, 0, "walking")]
    assert look(someone, 0, 0, heading=0)[0]["activity"] == "unknown"  # 30 m: a person, but not what they do
    assert look(someone, 0, 10, heading=0)[0]["activity"] == "walking"
    assert look(someone, 0, 0, heading=350)
    assert not look(someone, 0, 0, heading=180)
    assert not look(someone, 0, -20, heading=0)


def test_it_never_plans_a_place_too_close_to_people():
    with pytest.raises(Refusal):
        check_target(SITE, 20, 65, 25, PEOPLE)
    check_target(SITE, 20, 65, 25)  # the same place is fine when nobody is there


def test_no_flight_between_zones_passes_too_close_to_people():
    places = [(0.0, 0.0)] + [(z["x"], z["y"]) for z in SITE["zones"].values()]

    def fly(start, end):
        if distance_to_people(PEOPLE, *end) < WATCH_FROM:
            way = [stop_before_people(PEOPLE, start, end, WATCH_FROM)]
        else:
            way = way_past_people(SITE, PEOPLE, (23, 65), start, end, LIMIT + SPARE)
            assert way and way[-1] == end
        for stop in way:
            check_target(SITE, *stop, 25, PEOPLE)
            for i in range(101):
                x, y = start[0] + (stop[0] - start[0]) * i / 100, start[1] + (stop[1] - start[1]) * i / 100
                assert distance_to_people(PEOPLE, x, y) >= LIMIT
            start = stop
        return start

    for a in places:
        if distance_to_people(PEOPLE, *a) < WATCH_FROM:
            continue
        for b in places:
            stop = fly(a, b)
            closer = stop_before_people(PEOPLE, stop, (20, 68), LIMIT + SPARE)
            for c in places:
                fly(closer if stop != b else stop, c)


def test_the_boundary_cuts_a_move_short():
    assert stop_at_boundary(SITE, (0, 0), (10, 10)) == (10, 10)
    assert stop_at_boundary(SITE, (90, 0), (110, 0)) == (100, 0)
    x, y = stop_at_boundary(SITE, (90, -70), (110, -90))
    assert math.isclose(x, 95) and math.isclose(y, -75)
