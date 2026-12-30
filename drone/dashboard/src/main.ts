// The live view. It shows what the stream says and decides nothing itself.
import { addLine, clearCall, showStatus } from './call'
import { byId, MODES, notice, session, token } from './session'
import { zoneName } from './site'
import { watch, type State } from './stream'
import { showTrigger } from './trigger'
import { World } from './world'

const LOW_BATTERY = 20

const world = new World(byId('view'), byId('picture'))

function useCamera(follow: boolean): void {
  world.look(follow ? 'behind' : 'site')
  byId('follow').setAttribute('aria-pressed', String(follow))
  byId('overview').setAttribute('aria-pressed', String(!follow))
}
byId('follow').onclick = () => useCamera(true)
byId('overview').onclick = () => useCamera(false)

function show(state: State): void {
  world.update(state)
  byId('no-picture').hidden = state.position.altitude > 1
  if (byId('mode').textContent !== MODES[state.mode]) byId('mode').textContent = MODES[state.mode]
  byId('place').textContent = zoneName(state.zone)
  byId('height').textContent = `${state.position.altitude.toFixed(0)} m`
  byId('speed').textContent = `${state.speed.toFixed(0)} m/s`
  byId('battery').textContent = `${state.battery}%`
  byId('battery').classList.toggle('low', state.battery <= LOW_BATTERY)
}

if (session && token) {
  byId('live').hidden = false
  ;(byId('to-simulator') as HTMLAnchorElement).href = `simulator.html${location.hash}`
  watch(session, token, clearCall, (message) => {
    if (message.type === 'state') show(message.data)
    else if (message.type === 'actors') world.updateActors(message.data.actors)
    else if (message.type === 'warning') notice(message.data.message)
    else if (message.type === 'transcript') addLine(message.data)
    else if (message.type === 'call_status') showStatus(message.data.status)
    else if (message.type === 'session_ended') {
      byId('mode').textContent = 'Session ended'
      byId('again').hidden = false
    }
  }, notice)
} else showTrigger()

// Lets us compare the drawn position with the stream while developing. Left out of the real build.
if (import.meta.env.DEV) Object.assign(window, { fenceline: world })
