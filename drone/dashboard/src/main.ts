// The dashboard. It shows what the stream says and decides nothing itself.
import { addEvent, addLine, clearCall, showStatus } from './call'
import { restorePhotos, takePhotos } from './photos'
import { sessionEnded, showActors, showArrived, showState, startHealth } from './panels'
import { byId, notice, session, token } from './session'
import { zoneName } from './site'
import { watch, type State } from './stream'
import { showTrigger } from './trigger'
import { World, type View } from './world'

const world = new World(byId('view'), byId('picture'))

const views: Partial<Record<View, string>> = { behind: 'follow', site: 'overview' }
function choose(view: View): void {
  world.look(view)
  for (const [name, id] of Object.entries(views)) byId(id).setAttribute('aria-pressed', String(name === view))
}
byId('follow').onclick = () => choose('behind')
byId('overview').onclick = () => choose('site')

byId('bigger').onclick = () => {
  const big = document.body.classList.toggle('big-camera')
  byId('bigger').textContent = big ? 'Make smaller' : 'Make bigger'
}

if (session && token) {
  byId('live').hidden = false
  ;(byId('to-simulator') as HTMLAnchorElement).href = `simulator.html${location.hash}`
  startHealth()
  restorePhotos()
  let state: State | null = null
  let started = false
  watch(session, token, clearCall, (message) => {
    if (message.type === 'state') {
      state = message.data
      world.update(state)
      showState(message.data)
      if (!started) choose('behind') // once we know where the drone is
      started = true
    } else if (message.type === 'actors') {
      world.updateActors(message.data.actors)
      showActors(message.data.actors)
      if (state) void takePhotos(world, state, message.data.actors)
    } else if (message.type === 'arrived') {
      showArrived()
      addEvent(`The drone reached the ${zoneName(message.data.zone)}`)
    } else if (message.type === 'warning') {
      notice(message.data.message)
      addEvent(message.data.message)
    } else if (message.type === 'transcript') addLine(message.data, message.at)
    else if (message.type === 'call_status') showStatus(message.data.status, message.at)
    else if (message.type === 'session_ended') {
      sessionEnded()
      byId('again').hidden = false
    }
  }, notice)
} else showTrigger()

// Lets us compare the drawn position with the stream while developing. Left out of the real build.
if (import.meta.env.DEV) Object.assign(window, { fenceline: world })
