"""Plain code that decides whether an action is allowed. The language model has no say here.

Limits come from shared/zones.json.
"""
import math

from .errors import Refusal

Point = tuple[float, float]
People = tuple[tuple[Point, Point], ...]  # lines that people walk along. Standing still is a line of no length


def distance_to_people(people: People, x: float, y: float) -> float:
    """How far it is, along the ground, to the nearest place where a person can be."""
    nearest = math.inf
    for (ax, ay), (bx, by) in people:
        length = (bx - ax) ** 2 + (by - ay) ** 2
        share = max(0, min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / length)) if length else 0
        nearest = min(nearest, math.dist((x, y), (ax + share * (bx - ax), ay + share * (by - ay))))
    return nearest


def stop_before_people(people: People, start: Point, end: Point, closest: float) -> Point:
    """Walk the straight line from start to end and stop before it comes closer to anyone than `closest`.

    Someone who is already too close may still be flown away from.
    """
    steps = max(1, math.ceil(math.dist(start, end) / 0.25))
    last, last_distance = start, distance_to_people(people, *start)
    for i in range(1, steps + 1):
        point = (start[0] + (end[0] - start[0]) * i / steps, start[1] + (end[1] - start[1]) * i / steps)
        distance = distance_to_people(people, *point)
        if distance < closest and distance < last_distance:
            return last
        last, last_distance = point, distance
    return end


def stop_at_boundary(site: dict, start: Point, end: Point) -> Point:
    """The last point inside the site on the straight line from start to end."""
    box, share = site["boundary"], 1.0
    for a, b, low, high in ((start[0], end[0], box["x_min"], box["x_max"]), (start[1], end[1], box["y_min"], box["y_max"])):
        if b > high:
            share = min(share, (high - a) / (b - a))
        elif b < low:
            share = min(share, (low - a) / (b - a))
    share = max(share, 0)
    x, y = start[0] + (end[0] - start[0]) * share, start[1] + (end[1] - start[1]) * share
    # Rounding could leave it a hair outside.
    return max(box["x_min"], min(box["x_max"], x)), max(box["y_min"], min(box["y_max"], y))


def way_past_people(site: dict, people: People, start: Point, end: Point, closest: float) -> list[Point] | None:
    """The places to fly to, in order, to reach `end`. None if there is no simple way.

    If the straight line passes too close to people, it goes around by the shortest way with one corner.
    """
    def clear(a: Point, b: Point) -> bool:
        return stop_before_people(people, a, b, closest) == b

    if clear(start, end):
        return [end]
    corners = [stop_at_boundary(site, start, (start[0] + far * math.sin(math.radians(turn)), start[1] + far * math.cos(math.radians(turn))))
               for turn in range(0, 360, 15) for far in range(4, 64, 4)]
    corners.sort(key=lambda corner: math.dist(start, corner) + math.dist(corner, end))
    return next(([corner, end] for corner in corners if clear(start, corner) and clear(corner, end)), None)


def place_to_watch_from(site: dict, people: People, drone: Point, target: Point, distance: float, closest: float) -> Point | None:
    """The spot nearest to the drone that is `distance` from the target, inside the site and clear of people."""
    box = site["boundary"]
    spots = [(target[0] + distance * math.sin(math.radians(a)), target[1] + distance * math.cos(math.radians(a)))
             for a in range(0, 360, 5)]
    allowed = [(x, y) for x, y in spots if box["x_min"] <= x <= box["x_max"] and box["y_min"] <= y <= box["y_max"]
               and distance_to_people(people, x, y) >= closest]
    return min(allowed, key=lambda spot: math.dist(spot, drone), default=None)


def check_target(site: dict, east: float, north: float, up: float, people: People = ()) -> None:
    """Every position passes through here before it is sent to the drone.

    The site is a rectangle, so a straight line between two allowed points never leaves it.
    """
    box, limits = site["boundary"], site["limits"]
    # Written as "not inside", so a broken number (NaN) is refused too.
    if not (box["x_min"] <= east <= box["x_max"] and box["y_min"] <= north <= box["y_max"]):
        raise Refusal(409, "outside_boundary", "That position is outside the site.")
    if not limits["min_altitude"] <= up <= limits["max_altitude"]:
        raise Refusal(409, "outside_boundary",
                      f"The drone must stay between {limits['min_altitude']} and {limits['max_altitude']} metres high.")
    closest = limits["min_distance_from_people"]
    if distance_to_people(people, east, north) < closest:
        # The contract has no code of its own for this. Session never asks for it: this is the last safety net.
        raise Refusal(409, "outside_boundary", f"The drone must stay {closest} metres away from people.")


def battery_is_low(site: dict, battery: float | None) -> bool:
    return battery is not None and battery <= site["limits"]["return_home_battery"]


def check_command(site: dict, action: str, confirmed: bool, battery: float | None) -> None:
    """Rules about the command itself. Stopping and coming home are always allowed."""
    if action in ("hold_position", "return_home"):
        return
    if action == "follow_target" and not confirmed:
        raise Refusal(409, "confirmation_required", "Following needs a clear yes first.")
    if battery_is_low(site, battery):
        raise Refusal(409, "low_battery", "The battery is low, so the drone is returning home.")
