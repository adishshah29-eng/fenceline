// Works out what the panels say from the live stream. No page or drawing code here, so it's easy to test.
import type { Actor, State } from './stream'

export const STAGES = ['Alarm', 'On the way', 'On watch', 'Flying home', 'Landed'] as const

/** Which stage the flight is at, as a place in STAGES. `arrived`: has it reached the alarm yet? */
export function stage(mode: State['mode'], arrived: boolean, before: number): number {
  if (mode === 'error') return before // we don't know, so leave it
  if (mode === 'landed') return 4
  if (mode === 'returning') return 3
  return arrived || mode === 'holding' || mode === 'following' ? 2 : 1
}

export interface Sample { at: number; battery: number } // `at` is in seconds

/** Minutes until the battery reaches `reserve`, judged by how fast it went down so far. Null when it's too early to say. */
export function minutesLeft(samples: Sample[], reserve: number): number | null {
  const [first, last] = [samples[0], samples[samples.length - 1]]
  if (!first || !last || first.battery - last.battery < 3) return null
  const perSecond = (first.battery - last.battery) / (last.at - first.at)
  return Math.max(0, (last.battery - reserve) / perSecond / 60)
}

/** Metres from the drone to the closest person, along the ground. Null when nobody is there. */
export function nearestPerson(at: State['position'], actors: Actor[]): number | null {
  const far = actors.filter((a) => a.type === 'person').map((a) => Math.hypot(a.x - at.x, a.y - at.y))
  return far.length ? Math.min(...far) : null
}

export interface Box { x_min: number; x_max: number; y_min: number; y_max: number }

/** Metres to the closest side of the site. Below zero means outside. */
export const toBoundary = ({ x, y }: State['position'], box: Box): number =>
  Math.min(x - box.x_min, box.x_max - x, y - box.y_min, box.y_max - y)

export type Level = 'good' | 'watch' | 'bad'

/** One plain answer to "is the drone all right?". `quiet`: seconds since the last update. The worst problem wins. */
export function overall(state: State, quiet: number, reserve: number): { level: Level; text: string } {
  if (quiet > 3) return { level: 'bad', text: 'No signal' }
  if (state.mode === 'error') return { level: 'bad', text: 'Not responding' }
  if (state.battery <= reserve) return { level: 'bad', text: 'Battery low' }
  if (state.battery <= reserve + 10) return { level: 'watch', text: 'Battery getting low' }
  return { level: 'good', text: 'All good' }
}
