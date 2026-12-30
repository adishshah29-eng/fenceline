// The phone call: its status and what was said. The words come from the voice agent, through the live stream.
import type { CallStatus, Line } from './stream'

const STATUS: Record<CallStatus, string> = {
  ringing: 'Calling the guard',
  answered: 'On the phone',
  ended: 'Call ended',
  failed: "The call didn't go through",
  no_answer: 'No answer',
}
const SPEAKER: Record<Line['speaker'], string> = { agent: 'Fenceline', guard: 'Guard' }

const panel = document.getElementById('call')!
const status = document.getElementById('call-status')!
const lines = document.getElementById('lines')!

// Stay at the newest line, unless someone scrolled up to read.
let atNewest = true
const showNewest = () => { if (atNewest) lines.scrollTop = lines.scrollHeight }
lines.addEventListener('scroll', () => { atNewest = lines.scrollHeight - lines.scrollTop - lines.clientHeight < 30 })
new ResizeObserver(showNewest).observe(lines)

/** After every (re)connection the server sends the whole call again, so start empty. */
export function clearCall(): void {
  lines.replaceChildren()
}

export function showStatus(value: CallStatus): void {
  panel.hidden = false
  status.textContent = STATUS[value]
}

export function addLine(line: Line): void {
  panel.hidden = false
  const item = document.createElement('li')
  item.className = line.speaker
  const who = document.createElement('b')
  who.textContent = SPEAKER[line.speaker]
  item.append(who, line.text) // added as plain text, so words can never run as code
  lines.append(item)
  showNewest()
}
