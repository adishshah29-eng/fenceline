import math

import pytest

from api.errors import Refusal
from api.safety import check_command, check_target
from api.settings import load_site

SITE = load_site()


@pytest.mark.parametrize("target", [(100, 75, 50), (-100, -75, 15), (0, 0, 25)])
def test_positions_inside_the_site_are_allowed(target):
    check_target(SITE, *target)


@pytest.mark.parametrize("target", [
    (100.1, 0, 25), (-100.1, 0, 25), (0, 75.1, 25), (0, -75.1, 25),  # over each fence
    (0, 0, 14.9), (0, 0, 50.1),                                      # too low, too high
    (math.nan, 0, 25), (0, math.inf, 25), (0, 0, math.nan),          # broken numbers
])
def test_positions_outside_the_limits_are_refused(target):
    with pytest.raises(Refusal) as refusal:
        check_target(SITE, *target)
    assert (refusal.value.status, refusal.value.code) == (409, "outside_boundary")


def test_every_zone_is_allowed():
    for zone in SITE["zones"].values():
        check_target(SITE, zone["x"], zone["y"], SITE["limits"]["default_altitude"])


@pytest.mark.parametrize("action", ["hold_position", "return_home"])
def test_stopping_and_coming_home_are_always_allowed(action):
    check_command(SITE, action, confirmed=False, battery=1)


def test_low_battery_blocks_new_trips():
    check_command(SITE, "go_to_zone", False, battery=21)
    with pytest.raises(Refusal, match="battery"):
        check_command(SITE, "go_to_zone", False, battery=20)


def test_following_needs_a_yes():
    with pytest.raises(Refusal) as refusal:
        check_command(SITE, "follow_target", False, battery=90)
    assert refusal.value.code == "confirmation_required"
