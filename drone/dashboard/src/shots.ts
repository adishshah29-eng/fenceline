// Decides what is worth photographing. Only sums here, so it's easy to test. photos.ts takes the pictures.
import type { Actor, State } from './stream'

const PHOTO_WITHIN = 30 // metres along the ground. The photo camera has a zoom lens
const DETAIL_WITHIN = 24 // the same as api/world/camera.py: closer than this, we can also tell what someone is doing
const HALF_VIEW = 45 // degrees to each side, also as in api/world/camera.py
const SHARPEST_ANGLE = 0.3 // a number plate seen more from the side than this can't be read

/** `score`: how good the photo would be. A better one replaces an older one. */
export interface Shot { id: string; kind: 'person' | 'dog' | 'plate'; title: string; note: string; score: number; rear: boolean }

/** How directly something that faces `heading` looks at the drone: 1 is straight at it, 0 is sideways. */
function facing(heading: number, east: number, north: number, down: number): number {
  const turn = (heading * Math.PI) / 180
  return (Math.sin(turn) * east + Math.cos(turn) * north) / (Math.hypot(east, north, down) || 1)
}

export function shots(state: State, actors: Actor[]): Shot[] {
  const { x, y, altitude } = state.position
  if (altitude < 10) return []
  return actors.flatMap((actor): Shot[] => {
    const [east, north] = [x - actor.x, y - actor.y] // from them to the drone
    const far = Math.hypot(east, north)
    const off = (Math.atan2(-east, -north) * 180) / Math.PI - state.heading
    if (far > PHOTO_WITHIN || Math.abs(((off + 540) % 360) - 180) > HALF_VIEW) return []
    const front = facing(actor.heading, east, north, altitude)
    if (actor.type === 'truck') {
      const score = Math.abs(front)
      return score < SHARPEST_ANGLE ? [] : [{ id: actor.target_id, kind: 'plate', title: 'Number plate', note: '', score, rear: front < 0 }]
    }
    if (actor.type !== 'person' && actor.type !== 'dog') return []
    const note = far <= DETAIL_WITHIN && actor.activity !== 'unknown' ? actor.activity : ''
    const score = (note ? 1 : 0) + (note.includes('cable') ? 1 : 0) + Math.max(0, front) * 0.5
    const number = actor.target_id.split('_')[1] ?? ''
    return [{ id: actor.target_id, kind: actor.type, title: actor.type === 'dog' ? 'Dog' : `Person ${number}`.trim(), note, score, rear: false }]
  })
}
