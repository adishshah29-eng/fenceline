// The small windows around the 3D view: drone health, flight, compass, height and the map.
import map from '../../../shared/zones.json'
import { minutesLeft, nearestPerson, overall, stage, STAGES, toBoundary, type Level, type Sample } from './readings'
import { byId, MODES } from './session'
import { zoneName } from './site'
import type { Actor, State } from './stream'

const { boundary, limits, zones } = map
const RING = 2 * Math.PI * 42 // length of the battery ring

let state: State | null = null
let actors: Actor[] = []
let heardAt = 0
let arrived = false
let now = 0
let samples: Sample[] = []

const write = (id: string, text: string) => { if (byId(id).textContent !== text) byId(id).textContent = text }
const metres = (value: number) => `${Math.max(0, value).toFixed(0)} m`

function svg(tag: string, values: Record<string, string | number>, text?: string): SVGElement {
  const it = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [name, value] of Object.entries(values)) it.setAttribute(name, String(value))
  if (text) it.textContent = text
  return it
}

/** A reading in the health window: its words, and a green, amber or red dot. */
function check(id: string, text: string, level: Level | 'unknown'): void {
  write(id, text)
  byId(id).dataset.level = level
}

// --- The parts that never change, drawn once ---

for (const [i, name] of STAGES.entries()) {
  const step = document.createElement('li')
  step.textContent = name
  step.id = `stage-${i}`
  byId('stages').append(step)
}

const TAPE = { low: 0, high: limits.max_altitude + 5, length: 132 }
const tapeAt = (height: number) => TAPE.length - ((Math.min(height, TAPE.high) - TAPE.low) / (TAPE.high - TAPE.low)) * TAPE.length
for (let height = 0; height <= limits.max_altitude; height += 10) {
  byId('tape').append(svg('path', { d: `M40 ${tapeAt(height)}h8`, class: 'tick' }), svg('text', { x: 34, y: tapeAt(height) + 4, 'text-anchor': 'end' }, String(height)))
}
byId('tape').prepend(svg('rect', { x: 48, y: tapeAt(limits.max_altitude), width: 5, height: tapeAt(limits.min_altitude) - tapeAt(limits.max_altitude), rx: 2, class: 'allowed' }))

const site = byId('map-site')
site.append(svg('rect', { x: boundary.x_min, y: -boundary.y_max, width: boundary.x_max - boundary.x_min, height: boundary.y_max - boundary.y_min, rx: 4 }))
site.append(svg('path', { d: 'M-4 0h8M0-4v8', class: 'home' }))
for (const [name, zone] of Object.entries(zones)) {
  const up = zone.y > 0 && zone.y > boundary.y_max - 20
  const mark = svg('g', { id: `map-${name}`, class: 'place' })
  mark.append(svg('circle', { cx: zone.x, cy: -zone.y, r: 3 }), svg('text', { x: zone.x, y: -zone.y + (up ? 14 : -7), 'text-anchor': 'middle' }, zone.spoken_name))
  site.append(mark)
}

// --- The parts that change ---

export function showState(next: State): void {
  state = next
  heardAt = performance.now()
  const { mode, position, heading, speed, battery, zone } = next
  const flying = position.altitude > 1

  write('mode', MODES[mode])
  write('place', zone ? `At the ${zoneName(zone)}` : flying ? 'Between zones' : 'On the home pad')
  write('speed', `${speed.toFixed(0)} m/s`)
  write('height', metres(position.altitude))
  write('home', metres(Math.hypot(position.x, position.y)))
  write('facing', `${Math.round(heading) % 360}°`)
  byId('no-picture').hidden = flying

  now = stage(mode, arrived, now)
  STAGES.forEach((name, i) => {
    const step = byId(`stage-${i}`)
    // The last stage is finished as soon as it's reached.
    step.className = i < now || now === STAGES.length - 1 ? 'done' : i === now ? 'now' : ''
    step.toggleAttribute('aria-current', i === now)
    if (i === 2) step.textContent = mode === 'following' ? 'Following' : name
  })

  byId('needle').style.rotate = `${heading}deg`
  byId('tape-now').style.translate = `0 ${tapeAt(position.altitude)}px`
  write('tape-text', metres(position.altitude))
  byId('map-drone').setAttribute('transform', `translate(${position.x} ${-position.y}) rotate(${heading})`)
  for (const name of Object.keys(zones)) byId(`map-${name}`).classList.toggle('here', name === zone)

  if (flying) {
    if (samples[samples.length - 1]?.battery !== battery) samples.push({ at: heardAt / 1000, battery })
  } else samples = []
  showHealth()
}

export function showActors(next: Actor[]): void {
  actors = next
  byId('map-actors').replaceChildren(...actors.map((a) => svg('circle', { cx: a.x, cy: -a.y, r: a.type === 'truck' ? 4.5 : 3, class: a.type })))
  byId('say-follow').hidden = !actors.some((a) => a.type === 'truck')
}

/** The drone reached a zone, so it's on watch from now on. */
export function showArrived(): void {
  arrived = true
}

function showHealth(): void {
  if (!state) return
  const reserve = limits.return_home_battery
  const quiet = (performance.now() - heardAt) / 1000
  const { battery, position } = state
  const flying = position.altitude > 1
  const { level, text } = overall(state, quiet, reserve)
  check('overall', text, level)

  write('battery', `${battery}%`)
  byId('ring').style.strokeDashoffset = String(RING * (1 - battery / 100))
  byId('ring').dataset.level = battery <= reserve ? 'bad' : battery <= reserve + 10 ? 'watch' : 'good'

  const left = flying ? minutesLeft(samples, reserve) : null
  if (!flying) check('left', 'On the ground', 'unknown')
  else if (left === null) check('left', 'Working it out', 'unknown')
  else check('left', left < 1 ? 'Under 1 min' : `About ${Math.floor(left)} min`, left < 1 ? 'bad' : left < 2 ? 'watch' : 'good')

  check('signal', quiet > 3 ? `Lost ${quiet.toFixed(0)} s ago` : 'Live', quiet > 3 ? 'bad' : quiet > 1 ? 'watch' : 'good')

  const person = nearestPerson(position, actors)
  if (person === null || !flying) check('person', person === null ? 'Nobody near' : metres(person), 'good')
  else check('person', metres(person), person < limits.min_distance_from_people ? 'bad' : 'good')

  const edge = toBoundary(position, boundary)
  check('edge', edge < 0 ? 'Outside the site' : `${metres(edge)} inside`, edge < 0 ? 'bad' : 'good')
}
let checking = 0

/** Keep checking when nothing arrives, because silence is what tells us the signal is lost. */
export function startHealth(): void {
  checking = window.setInterval(showHealth, 500)
}

export function sessionEnded(): void {
  clearInterval(checking)
  write('mode', 'Session ended')
  check('signal', 'Closed', 'unknown')
}
