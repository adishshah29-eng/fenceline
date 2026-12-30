"""The people, animals and vehicles in one alarm. ArduPilot knows nothing about them.

Everything depends only on the time since the alarm, so the same moment always looks the same.
Activities say what can be seen, never what it might mean: "carrying cable", not "stealing".

Every scene has:
  alarm_zone  where the drone is sent
  centre      where it looks when it watches
  on_foot     lines that people and animals move along. The drone stops well before these when it arrives
  driving     lines that a vehicle with people in it drives along
The drone keeps its closest distance from all of these lines, all the time. So nobody can walk or
drive up to it and break the limit.
"""
import math
from dataclasses import dataclass

Point = tuple[float, float]
Lines = tuple[tuple[Point, Point], ...]
WALKING_SPEED = 1.2  # metres a second
DRIVING_SPEED = 5.0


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

    @property
    def one_way(self) -> float:
        return math.dist(self.start, self.end) / WALKING_SPEED

    @property
    def round_trip(self) -> float:
        return 2 * (self.wait + self.one_way)

    def at(self, seconds: float) -> tuple[Point, int, str]:
        there = round(bearing(self.start, self.end)) % 360
        back = (there + 180) % 360
        now = seconds % self.round_trip
        if now < self.wait:
            return self.start, back, self.at_start
        now -= self.wait
        if now < self.one_way:
            return between(self.start, self.end, now / self.one_way), there, self.going
        now -= self.one_way
        if now < self.wait:
            return self.end, there, self.at_end
        return between(self.end, self.start, (now - self.wait) / self.one_way), back, self.returning


def between(a: Point, b: Point, share: float) -> Point:
    return a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share


def bearing(a: Point, b: Point) -> float:
    """Compass direction from a to b: 0 is north, 90 is east."""
    return math.degrees(math.atan2(b[0] - a[0], b[1] - a[1])) % 360


class CableTheft:
    """Two people and a truck near the north fence. One carries cable to the truck, the other waits.

    After a few loads both get in, and the truck drives off through the service gate in the east fence.
    """

    alarm_zone = "north_fence"
    centre = (25, 65)
    loads = 5  # how often cable is carried before they leave, about half a minute each

    _carrier = Walk((14, 70), (25, 65), 6, "picking up cable", "carrying cable",
                    "loading cable into the truck", "walking")
    _waiting = (31, 65.5)
    _parked = (30, 61.5)
    _road_end = (170, 61.5)  # well outside the site, where nobody can see it any more
    on_foot: Lines = ((_carrier.start, _carrier.end), (_carrier.end, _waiting))
    driving: Lines = ((_parked, _road_end),)

    def __init__(self) -> None:
        # The last load is on the truck: stop halfway through "loading", then walk to the cab.
        self._boards = (self.loads - 1) * self._carrier.round_trip + self._carrier.wait * 1.5 + self._carrier.one_way
        self._leaves = self._boards + math.dist(self._carrier.end, self._waiting) / WALKING_SPEED + 2

    def actors(self, seconds: float) -> list[Actor]:
        if seconds < self._leaves:
            return [*self._people(seconds), Actor("truck_1", "truck", *self._parked, 90, "parked")]
        driving = seconds - self._leaves
        # Picks up speed over the first 4 seconds.
        gone = DRIVING_SPEED * (driving ** 2 / 8 if driving < 4 else driving - 2)
        x = self._parked[0] + gone
        return [Actor("truck_1", "truck", round(x, 2), self._parked[1], 90, "driving")] if x < self._road_end[0] else []

    def _people(self, seconds: float) -> list[Actor]:
        if seconds < self._boards:
            (x, y), heading, activity = self._carrier.at(seconds)
        else:
            share = min(1, (seconds - self._boards) * WALKING_SPEED / math.dist(self._carrier.end, self._waiting))
            (x, y), heading, activity = between(self._carrier.end, self._waiting, share), 85, "getting into the truck"
        return [Actor("person_1", "person", round(x, 2), round(y, 2), heading, activity),
                Actor("person_2", "person", *self._waiting, 180, "standing by the truck")]


class StrayDog:
    """The false alarm: a dog wandering around the cable store."""

    alarm_zone = "cable_store"
    centre = (68, 22)
    _dog = Walk((59, 22), (77, 23), 5, "sniffing the ground", "walking", "sniffing the ground", "walking")
    on_foot: Lines = ((_dog.start, _dog.end),)
    driving: Lines = ()

    def actors(self, seconds: float) -> list[Actor]:
        (x, y), heading, activity = self._dog.at(seconds)
        return [Actor("dog_1", "dog", round(x, 2), round(y, 2), heading, activity)]


SCENES = {"cable_theft": CableTheft, "stray_dog": StrayDog}
