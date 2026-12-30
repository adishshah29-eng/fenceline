// The live stream from shared/API.md. The page only listens; it never sends anything.

export interface State {
  mode: 'starting' | 'taking_off' | 'flying' | 'holding' | 'following' | 'returning' | 'landed' | 'error'
  position: { x: number; y: number; altitude: number }
  heading: number
  speed: number
  battery: number
  zone: string | null
}
export interface Actor {
  target_id: string
  type: 'person' | 'truck' | 'car' | 'dog'
  x: number
  y: number
  heading: number
  activity: string
}
export interface Line { speaker: 'agent' | 'guard'; text: string }
export type CallStatus = 'ringing' | 'answered' | 'ended' | 'failed' | 'no_answer'
export type Message = { at: string } & (
  | { type: 'state'; data: State }
  | { type: 'actors'; data: { actors: Actor[] } }
  | { type: 'warning'; data: { code: string; message: string } }
  | { type: 'transcript'; data: Line }
  | { type: 'call_status'; data: { status: CallStatus } }
  | { type: 'arrived'; data: { zone: string } }
  | { type: 'session_ended'; data: object }
)

const API = import.meta.env.VITE_DRONE_API_URL || 'http://localhost:8001'
const RETRY_AFTER = 1500 // milliseconds

/** `onProblem` gets a sentence to show, or null once everything is fine again. `onOpen` runs on every connection. */
export function watch(session: string, token: string, onOpen: () => void, onMessage: (m: Message) => void, onProblem: (text: string | null) => void): void {
  let everOpened = false
  let ended = false

  function connect(): void {
    const address = `${API.replace(/^http/, 'ws')}/v1/sessions/${encodeURIComponent(session)}/stream?view_token=${encodeURIComponent(token)}`
    const socket = new WebSocket(address)
    socket.onopen = () => {
      everOpened = true
      onProblem(null)
      onOpen()
    }
    socket.onmessage = (event) => {
      const message = JSON.parse(event.data) as Message
      if (message.type === 'session_ended') ended = true
      onMessage(message)
    }
    socket.onclose = () => {
      if (ended) onProblem('This session has ended.')
      else {
        onProblem(everOpened ? 'Lost the live view. Trying again.' : "Can't open this live view. The link may be old, or the drone server isn't running.")
        setTimeout(connect, RETRY_AFTER)
      }
    }
  }
  connect()
}
