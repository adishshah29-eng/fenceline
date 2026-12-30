// Which flight this page shows. The address looks like http://localhost:5173/#session=ses_...&token=vt_...
import type { State } from './stream'

const link = new URLSearchParams(location.hash.slice(1))
export const session = link.get('session')
export const token = link.get('token')
addEventListener('hashchange', () => location.reload())

export const MODES: Record<State['mode'], string> = {
  starting: 'Starting up',
  taking_off: 'Taking off',
  flying: 'Flying',
  holding: 'Holding position',
  following: 'Following',
  returning: 'Returning home',
  landed: 'Landed',
  error: 'Drone not responding',
}

export const byId = (id: string) => document.getElementById(id)!

export function notice(text: string | null): void {
  byId('notice').textContent = text
  byId('notice').hidden = !text
}
