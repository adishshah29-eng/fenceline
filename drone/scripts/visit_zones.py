"""Fly the simulated drone to every zone in shared/zones.json, then home.

    python -m scripts.visit_zones              real speed
    python -m scripts.visit_zones --speedup 4  four times faster
"""
import argparse
import math
import time
from functools import partial

from api.mavlink.link import DroneLink
from api.mavlink.simulator import Simulator
from api.safety import check_target
from api.settings import load_site, setting


def fly(link: DroneLink, site: dict) -> dict[str, float]:
    """Returns how far from the centre of each zone the drone was on arrival, in metres."""
    up = site["limits"]["default_altitude"]
    misses = {}
    link.take_off(up)
    print(f"In the air at {link.telemetry.up:.1f} m", flush=True)
    for name, zone in site["zones"].items():
        link.go_to(zone["x"], zone["y"], up)
        t = link.telemetry
        misses[name] = math.dist((t.east, t.north), (zone["x"], zone["y"]))
        print(f"{name:13} x={t.east:6.1f} y={t.north:6.1f} up={t.up:5.1f}  battery {t.battery}%", flush=True)
    link.return_home()
    t = link.telemetry
    misses["home"] = math.hypot(t.east, t.north)
    print(f"{'home':13} x={t.east:6.1f} y={t.north:6.1f} up={t.up:5.1f}  landed", flush=True)
    return misses


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--speedup", type=int, default=1)
    args = parser.parse_args()
    started = time.monotonic()
    site = load_site()
    with Simulator():
        link = DroneLink(setting("MAVLINK_URL", "tcp:127.0.0.1:5760"), partial(check_target, site),
                         speedup=args.speedup)
        link.start()
        try:
            fly(link, site)
        finally:
            link.close()
    print(f"Done in {time.monotonic() - started:.0f} s")


if __name__ == "__main__":
    main()
