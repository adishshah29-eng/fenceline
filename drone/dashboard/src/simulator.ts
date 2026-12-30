// The simulator tab: the whole 3D world and nothing else. Without a flight it still shows the site.
import { byId, MODES, notice, session, token } from './session'
import { watch } from './stream'
import { World, type View } from './world'

const world = new World(byId('view'))
const buttons: Record<View, string> = { site: 'overview', behind: 'follow', drone: 'from-drone' }

function choose(view: View): void {
  world.look(view)
  for (const [name, id] of Object.entries(buttons)) byId(id).setAttribute('aria-pressed', String(name === view))
}
for (const [name, id] of Object.entries(buttons)) byId(id).onclick = () => choose(name as View)

if (session && token) {
  ;(byId('to-dashboard') as HTMLAnchorElement).href = `./${location.hash}`
  byId('mode').hidden = false
  watch(session, token, () => {}, (message) => {
    if (message.type === 'state') {
      world.update(message.data)
      if (byId('mode').textContent !== MODES[message.data.mode]) byId('mode').textContent = MODES[message.data.mode]
    } else if (message.type === 'actors') world.updateActors(message.data.actors)
    else if (message.type === 'session_ended') byId('mode').textContent = 'Session ended'
  }, notice)
} else notice('No flight yet. Trigger an alarm on the dashboard, then open the simulator from there.')

// Lets us check the picture while developing. Left out of the real build.
if (import.meta.env.DEV) Object.assign(window, { fenceline: world })
