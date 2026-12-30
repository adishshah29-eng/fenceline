import math

import pytest

from api.safety import check_target, distance_to_people, place_to_watch_from, stop_at_boundary, stop_before_people, way_past_people
from api.errors import Refusal
from api.session import FOLLOW_FROM, SPARE, WATCH_FROM, WATCHING_ZONE
from api.settings import load_site
from api.world.camera import SEE_WITHIN, look
from api.world.scene import SCENES, Actor, CableTheft

SITE = load_site()
PEOPLE = CableTheft.on_foot + CableTheft.driving
LIMIT = SITE["limits"]["min_distance_from_people"]


def test_people_never_leave_the_lines_the_drone_keeps_away_from():
    seen = set()
    for scene in (kind() for kind in SCENES.values()):
        before = {}
        for tenth in range(2400):
            for actor in scene.actors(tenth / 10):
                seen.add(actor.activity)
                assert distance_to_people(scene.on_foot + scene.driving, actor.x, actor.y) < 0.05
                here = (actor.x, actor.y)
                assert math.dist(before.get(actor.target_id, here), here) < 0.55  # nobody jumps
                before[actor.target_id] = here
    assert {"carrying cable", "loading cable into the truck", "getting into the truck", "driving"} <= seen


def test_the_truck_leaves_with_both_people():
    scene = CableTheft()
    assert [a.target_id for a in scene.actors(140)] == ["person_1", "person_2", "truck_1"]
    assert [(a.target_id, a.activity) for a in scene.actors(160)] == [("truck_1", "driving")]
    assert scene.actors(300) == []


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
        if distance_to_people(CableTheft.on_foot, *end) < WATCH_FROM:
            stops = (stop_before_people(CableTheft.on_foot, start, end, WATCH_FROM), stop_before_people(PEOPLE, start, end, LIMIT + SPARE))
            way = [min(stops, key=lambda point: math.dist(start, point))]
            assert math.dist(way[0], end) <= WATCHING_ZONE
        else:
            way = way_past_people(SITE, PEOPLE, start, end, LIMIT + SPARE)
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


@pytest.mark.parametrize("zone", [z for z in SITE["zones"] if z != "north_fence"])
@pytest.mark.parametrize("steps", [0, 1, 2, 4])
def test_it_can_follow_the_truck_from_wherever_it_watches(zone, steps):
    """The planning only: a drone that flies 8 m/s towards each planned place, from every side and distance."""
    scene, limit = CableTheft(), LIMIT + SPARE
    start = (SITE["zones"][zone]["x"], SITE["zones"][zone]["y"])
    end = (SITE["zones"]["north_fence"]["x"], SITE["zones"]["north_fence"]["y"])
    drone = min((stop_before_people(CableTheft.on_foot, start, end, WATCH_FROM), stop_before_people(PEOPLE, start, end, limit)),
                key=lambda point: math.dist(start, point))
    for _ in range(steps):  # "get closer"
        far = math.dist(drone, scene.centre)
        wanted = tuple(d + (c - d) * 5 / far for d, c in zip(drone, scene.centre))
        drone = stop_before_people(PEOPLE, drone, wanted, limit)
    seconds = 140.0
    while True:
        truck = next(a for a in scene.actors(seconds) if a.type == "truck")
        spot = place_to_watch_from(SITE, PEOPLE, drone, (truck.x, truck.y), FOLLOW_FROM, limit)
        if spot is None:
            break
        way = way_past_people(SITE, PEOPLE, drone, spot, limit)
        assert way, (drone, spot)
        far = math.dist(drone, way[0])
        share = min(1, 4 / far) if far else 0
        drone = tuple(d + (w - d) * share for d, w in zip(drone, way[0]))
        assert distance_to_people(PEOPLE, *drone) >= LIMIT
        assert math.dist(drone, (truck.x, truck.y)) < SEE_WITHIN - 5
        seconds += 0.5
    assert drone[0] > 90


def test_the_boundary_cuts_a_move_short():
    assert stop_at_boundary(SITE, (0, 0), (10, 10)) == (10, 10)
    assert stop_at_boundary(SITE, (90, 0), (110, 0)) == (100, 0)
    x, y = stop_at_boundary(SITE, (90, -70), (110, -90))
    assert math.isclose(x, 95) and math.isclose(y, -75)
