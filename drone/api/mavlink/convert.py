"""The only place where site positions and MAVLink positions are swapped.

Our site uses (east, north, up). MAVLink's local frame uses (north, east, DOWN).
"""


def site_to_ned(east: float, north: float, up: float) -> tuple[float, float, float]:
    return north, east, -up


def ned_to_site(north: float, east: float, down: float) -> tuple[float, float, float]:
    return east, north, -down
