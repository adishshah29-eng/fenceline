// The live view. It shows what the stream says and decides nothing itself.
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js'
import { Actors } from './actors'
import { addLine, clearCall, showStatus } from './call'
import { Drone } from './drone'
import { buildSite, zoneName } from './site'
import { watch, type State } from './stream'
import { drawn } from './textures'

const MODES: Record<State['mode'], string> = {
  starting: 'Starting up',
  taking_off: 'Taking off',
  flying: 'Flying',
  holding: 'Holding position',
  following: 'Following',
  returning: 'Returning home',
  landed: 'Landed',
  error: 'Drone not responding',
}
const LOW_BATTERY = 20
const byId = (id: string) => document.getElementById(id)!

// ---- scene: a clear night with a bright moon, so everything stays easy to see ----
const view = byId('view')
const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5))
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFSoftShadowMap
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.15
const labels = new CSS2DRenderer()
Object.assign(labels.domElement.style, { position: 'absolute', inset: '0', pointerEvents: 'none' })
view.append(renderer.domElement, labels.domElement)

const scene = new THREE.Scene()
const HORIZON = '#2b435c' // the far ground fades into the same colour, so no edge shows
const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 16), new THREE.MeshBasicMaterial({
  side: THREE.BackSide, fog: false, toneMapped: false, depthWrite: false,
  map: drawn(256, (g, s) => {
    const fade = g.createLinearGradient(0, 0, 0, s)
    fade.addColorStop(0, '#070f1c')
    fade.addColorStop(0.5, HORIZON)
    g.fillStyle = fade
    g.fillRect(0, 0, s, s)
  }),
}))
scene.add(sky)
scene.fog = new THREE.Fog(HORIZON, 200, 600)
scene.add(new THREE.HemisphereLight(0xa9c4e6, 0x3a4432, 1.5))
const moon = new THREE.DirectionalLight(0xd5e4ff, 1.8)
moon.position.set(-90, 130, 70)
moon.castShadow = true
moon.shadow.mapSize.set(2048, 2048)
Object.assign(moon.shadow.camera, { left: -130, right: 130, top: 130, bottom: -130, far: 400 })
scene.add(moon)

const showZone = buildSite(scene)
const drone = new Drone(scene)
const actors = new Actors(scene)
// Nothing that casts a shadow ever moves, so draw the shadows once instead of on every frame.
renderer.shadowMap.autoUpdate = false
renderer.shadowMap.needsUpdate = true

// ---- cameras ----
const camera = new THREE.PerspectiveCamera(45, 1, 0.5, 1500)
const controls = new OrbitControls(camera, renderer.domElement)
controls.maxPolarAngle = Math.PI * 0.48 // never under the ground
controls.maxDistance = 400
controls.enableDamping = true
const UP = new THREE.Vector3(0, 1, 0)
let following = false
let cameraTurn = 0

function useCamera(follow: boolean): void {
  following = follow
  byId('follow').setAttribute('aria-pressed', String(follow))
  byId('overview').setAttribute('aria-pressed', String(!follow))
  if (follow) {
    // Stand behind the drone, so we look where it looks.
    cameraTurn = drone.facing
    controls.target.copy(drone.body.position)
    camera.position.copy(drone.body.position).add(new THREE.Vector3(5, 13, 26).applyAxisAngle(UP, cameraTurn))
  } else {
    const halfWidth = Math.tan((camera.fov * Math.PI) / 360) * camera.aspect
    const away = Math.max(1, 0.58 / halfWidth) // step back on narrow screens
    controls.target.set(0, 0, 4)
    camera.position.set(45 * away, 110 * away, 165 * away)
  }
}
byId('follow').onclick = () => useCamera(true)
byId('overview').onclick = () => useCamera(false)

function resize(): void {
  // Measure the box, not the window: on phones an old, wider picture can stretch the window's size.
  const { clientWidth: width, clientHeight: height } = view
  camera.aspect = width / height
  camera.fov = camera.aspect < 1 ? 70 : 45
  camera.updateProjectionMatrix()
  renderer.setSize(width, height)
  labels.setSize(width, height)
  if (!following) useCamera(false)
}
resize()
new ResizeObserver(resize).observe(view)

const clock = new THREE.Clock()
renderer.setAnimationLoop(() => {
  const seconds = Math.min(clock.getDelta(), 0.1)
  drone.frame(seconds)
  actors.frame(seconds)
  if (following) {
    const step = drone.body.position.clone().sub(controls.target).multiplyScalar(1 - Math.exp(-seconds * 8))
    camera.position.add(step)
    controls.target.add(step)
    // Turn with the drone, the short way round. Dragging still works, because only the change is added.
    const change = Math.atan2(Math.sin(drone.facing - cameraTurn), Math.cos(drone.facing - cameraTurn)) * (1 - Math.exp(-seconds * 2))
    cameraTurn += change
    camera.position.sub(controls.target).applyAxisAngle(UP, change).add(controls.target)
  }
  controls.update()
  renderer.render(scene, camera)
  labels.render(scene, camera)
})

// ---- live data ----
function notice(text: string | null): void {
  byId('notice').textContent = text
  byId('notice').hidden = !text
}

function show(state: State): void {
  drone.update(state)
  showZone(state.zone)
  if (byId('mode').textContent !== MODES[state.mode]) byId('mode').textContent = MODES[state.mode]
  byId('place').textContent = zoneName(state.zone)
  byId('height').textContent = `${state.position.altitude.toFixed(0)} m`
  byId('speed').textContent = `${state.speed.toFixed(0)} m/s`
  byId('battery').textContent = `${state.battery}%`
  byId('battery').classList.toggle('low', state.battery <= LOW_BATTERY)
}

// The address looks like http://localhost:5173/#session=ses_...&token=vt_...
const link = new URLSearchParams(location.hash.slice(1))
const session = link.get('session')
const token = link.get('token')
if (session && token) {
  watch(session, token, clearCall, (message) => {
    if (message.type === 'state') show(message.data)
    else if (message.type === 'actors') actors.update(message.data.actors)
    else if (message.type === 'warning') notice(message.data.message)
    else if (message.type === 'transcript') addLine(message.data)
    else if (message.type === 'call_status') showStatus(message.data.status)
    else if (message.type === 'session_ended') byId('mode').textContent = 'Session ended'
  }, notice)
} else {
  byId('mode').textContent = 'Not connected'
  notice('Trigger an alarm to see the drone here.')
}
addEventListener('hashchange', () => location.reload())

// Lets us compare the drawn position with the stream while developing. Left out of the real build.
if (import.meta.env.DEV) Object.assign(window, { fenceline: { drone, renderer } })
