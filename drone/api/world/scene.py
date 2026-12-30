"""The people and vehicles in one alarm. ArduPilot knows nothing about them.

Everything depends only on the time since the alarm, so the same moment always looks the same.
Activities say what can be seen, never what it might mean: "carrying cable", not "stealing".
"""
import math
from dataclasses import dataclass

Point = tuple[float, float]
WALKING_SPEED = 1.2  # metres a second


@dataclass(frozen=True)
class Actor:
    target_id: str
    type: str  # person, truck, car or dog
    x: float
    y: float
    heading: int
    activity: str


@dataclass(frozen=True)
class Walk:
    """Someone going back and forth between two places, for ever."""

    start: Point
    end: Point
    wait: float  # seconds spent at each end
    at_start: str
    going: str
    at_end: str
    returning: str

    def at(self, seconds: float) -> tuple[Point, int, str]:
        walk = math.dist(self.start, self.end) / WALKING_SPEED
        there = round(bearing(self.start, self.end)) % 360
        back = (there + 180) % 360
        now = seconds % (2 * (self.wait + walk))
        if now < self.wait:
            return self.start, back, self.at_start
        now -= self.wait
        if now < walk:
            return between(self.start, self.end, now / walk), there, self.going
        now -= walk
        if now < self.wait:
            return self.end, there, self.at_end
        return between(self.end, self.start, (now - self.wait) / walk), back, self.returning


def between(a: Point, b: Point, share: float) -> Point:
    return a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share


def bearing(a: Point, b: Point) -> float:
    """Compass direction from a to b: 0 is north, 90 is east."""
    return math.degrees(math.atan2(b[0] - a[0], b[1] - a[1])) % 360


class CableTheft:
    """Two people and a truck near the north fence. One carries cable to the truck, the other waits."""

    alarm_zone = "north_fence"
    _carrier = Walk((14, 70), (25, 65), 6, "picking up cable", "carrying cable",
                    "loading cable into the truck", "walking")
    _waiting = (31, 65.5)
    # Every place where a person can be, as lines. The drone keeps its distance from all of it,
    # so nobody can walk up to the drone and break the limit.
    people = ((_carrier.start, _carrier.end), (_waiting, _waiting))

    def actors(self, seconds: float) -> list[Actor]:
        (x, y), heading, activity = self._carrier.at(seconds)
        return [
            Actor("person_1", "person", round(x, 2), round(y, 2), heading, activity),
            Actor("person_2", "person", *self._waiting, 180, "standing by the truck"),
            Actor("truck_1", "truck", 30, 61.5, 90, "parked"),
        ]


SCENES = {"cable_theft": CableTheft}
