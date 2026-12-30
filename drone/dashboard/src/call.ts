// The phone call: its status, how long it has lasted and what was said. The words come from the voice agent, through the live stream.
import { byId } from './session'
import type { CallStatus, Line } from './stream'

const STATUS: Record<CallStatus, string> = {
  ringing: 'Calling the guard',
  answered: 'On the call',
  ended: 'Call ended',
  failed: "The call didn't go through",
  no_answer: 'No answer',
}
const EMPTY: Record<CallStatus, string> = {
  ringing: 'The phone is ringing. Pick it up to talk to the drone.',
  answered: 'Connected. What you both say appears here.',
  ended: 'Nothing was said on this call.',
  failed: "The call didn't go through, so there's nothing to show. Try a new alarm.",
  no_answer: 'Nobody picked up. Try a new alarm.',
}
const SPEAKER: Record<Line['speaker'], string> = { agent: 'Fenceline', guard: 'Guard' }

const lines = byId('lines')
let from: number | null = null
let until: number | null = null

// Stay at the newest line, unless someone scrolled up to read.
let atNewest = true
const showNewest = () => { if (atNewest) lines.scrollTop = lines.scrollHeight }
lines.addEventListener('scroll', () => { atNewest = lines.scrollHeight - lines.scrollTop - lines.clientHeight < 30 })
new ResizeObserver(showNewest).observe(lines)

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

function showLength(): void {
  if (from === null) return
  const seconds = Math.max(0, Math.floor(((until ?? Date.now()) - from) / 1000))
  byId('call-length').textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
setInterval(showLength, 500)

/** After every (re)connection the server sends the whole call again, so start empty. */
export function clearCall(): void {
  lines.replaceChildren()
  byId('empty').hidden = false
  from = until = null
}

export function showStatus(value: CallStatus, at: string): void {
  byId('call').dataset.status = value
  byId('call-status').textContent = STATUS[value]
  byId('empty').textContent = EMPTY[value]
  if (value === 'answered') from = Date.parse(at)
  else if (value !== 'ringing') until = Date.parse(at)
  showLength()
}

function add(kind: string, ...parts: (Node | string)[]): void {
  byId('empty').hidden = true
  const item = document.createElement('li')
  item.className = kind
  item.append(...parts) // words are added as plain text, so they can never run as code
  lines.append(item)
  showNewest()
}

export function addLine(line: Line, at: string): void {
  const who = document.createElement('b')
  who.textContent = SPEAKER[line.speaker]
  const time = document.createElement('time')
  time.textContent = clock(Date.parse(at))
  const words = document.createElement('p')
  words.textContent = line.text
  who.append(time)
  add(line.speaker, who, words)
}

/** Something the drone did, between the spoken lines. */
export function addEvent(text: string): void {
  add('event', text)
}
