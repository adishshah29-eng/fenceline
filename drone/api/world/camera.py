"""What the drone's pretend camera can see. This is all the voice agent is ever told.

It looks where the drone's nose points. Things block nothing: a person behind a building is still seen.
"""
import math

from .scene import Actor, bearing

SEE_WITHIN = 45     # metres: it can tell a person from a truck
DETAIL_WITHIN = 24  # metres: it can also tell what they are doing
VIEW_ANGLE = 90     # degrees from the left edge of the picture to the right


def look(actors: list[Actor], x: float, y: float, heading: float) -> list[dict]:
    """Everything in view, nearest first, in the shape /scene uses. Distance is along the ground."""
    seen = []
    for actor in actors:
        distance = math.dist((x, y), (actor.x, actor.y))
        off_centre = abs((bearing((x, y), (actor.x, actor.y)) - heading + 180) % 360 - 180)
        if distance > SEE_WITHIN or off_centre > VIEW_ANGLE / 2:
            continue
        seen.append({
            "target_id": actor.target_id,
            "type": actor.type,
            "activity": actor.activity if distance <= DETAIL_WITHIN else "unknown",
            "distance": round(distance, 1),
            "confidence": round(0.99 - 0.006 * distance, 2),
        })
    return sorted(seen, key=lambda thing: thing["distance"])
