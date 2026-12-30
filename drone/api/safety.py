"""Plain code that decides whether an action is allowed. The language model has no say here.

Limits come from shared/zones.json.
"""
from .errors import Refusal


def check_target(site: dict, east: float, north: float, up: float) -> None:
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
