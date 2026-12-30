// Photos the drone takes of people, animals and number plates. They are drawn from the 3D scene, not real photos.
// They stay on this page: nothing is sent anywhere.
import { addEvent } from './call'
import { PLATE } from './actors'
import { byId, session } from './session'
import { shots, type Shot } from './shots'
import type { Actor, State } from './stream'
import type { World } from './world'

const BETTER_BY = 0.25 // how much better a new photo must be to replace the old one
const PAUSE = 1000 // milliseconds between photos

interface Photo { id: string; kind: Shot['kind']; title: string; note: string; score: number; at: string; src: string }

const KEPT = `photos-${session}` // so they survive reloading the page
const photos = new Map<string, Photo>()
let last = 0
let busy = false

const viewer = byId('viewer') as HTMLDialogElement
byId('close-photo').onclick = () => viewer.close()
viewer.onclick = (event) => { if (event.target === viewer) viewer.close() } // a click beside the photo

function open(photo: Photo): void {
  const picture = byId('photo') as HTMLImageElement
  picture.src = photo.src
  picture.alt = describe(photo)
  byId('photo-title').textContent = photo.kind === 'plate' ? PLATE : photo.title
  byId('photo-note').textContent = [photo.kind === 'plate' ? 'Number plate' : photo.note, photo.at].filter(Boolean).join(', ')
  const save = byId('save-photo') as HTMLAnchorElement
  save.href = photo.src
  save.download = `${photo.title.toLowerCase().replace(/ /g, '-')}.jpg`
  viewer.showModal()
}

const describe = (photo: Photo) => (photo.kind === 'plate' ? `Number plate ${PLATE}` : [photo.title, photo.note].filter(Boolean).join(', '))

function show(): void {
  const list = [...photos.values()].sort((a, b) => Number(a.kind === 'plate') - Number(b.kind === 'plate') || a.title.localeCompare(b.title))
  byId('no-photos').hidden = list.length > 0
  byId('photos').dataset.count = String(list.length)
  byId('photo-count').textContent = list.length ? String(list.length) : ''
  byId('photo-list').replaceChildren(...list.map((photo) => {
    const item = document.createElement('li')
    const button = document.createElement('button')
    const picture = document.createElement('img')
    const [title, note] = [document.createElement('b'), document.createElement('span')]
    item.className = photo.kind
    picture.src = photo.src
    picture.alt = ''
    button.setAttribute('aria-label', `Open photo: ${describe(photo)}`)
    title.textContent = photo.kind === 'plate' ? PLATE : photo.title
    note.textContent = photo.kind === 'plate' ? 'Number plate' : photo.note || 'Seen from far away'
    button.append(picture, title, note)
    button.onclick = () => open(photo)
    item.append(button)
    return item
  }))
}

export function restorePhotos(): void {
  try {
    for (const photo of JSON.parse(sessionStorage.getItem(KEPT) ?? '[]') as Photo[]) photos.set(photo.id, photo)
  } catch { /* nothing kept, or storage is off */ }
  show()
}

/** Call on every update. Takes at most one photo at a time, and only if it's new or clearly better. */
export async function takePhotos(world: World, state: State, actors: Actor[]): Promise<void> {
  if (busy || performance.now() - last < PAUSE) return
  const wanted = shots(state, actors).filter((s) => s.score > (photos.get(s.id)?.score ?? -1) + BETTER_BY)
  if (!wanted.length) return
  busy = true
  let shot = wanted[0]!
  let src: string | null = null
  for (shot of wanted) {
    src = await world.photograph(shot.id, shot.kind, shot.rear)
    if (src) break // otherwise something is in the way, so try the next one
  }
  busy = false
  last = performance.now()
  if (!src) return
  const first = !photos.has(shot.id)
  const photo = { ...shot, src, at: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) }
  photos.set(shot.id, photo)
  show()
  try {
    sessionStorage.setItem(KEPT, JSON.stringify([...photos.values()]))
  } catch { /* full or off: the photos still show until the page is closed */ }
  byId('picture').animate([{ background: 'rgb(255 255 255 / 0.75)' }, { background: 'rgb(255 255 255 / 0)' }], 450)
  if (first) addEvent(`Photo taken: ${describe(photo)}`)
}
