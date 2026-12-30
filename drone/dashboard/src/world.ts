// The 3D world in one box on a page. Both pages use it: the simulator tab and the dashboard.
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js'
import { Actors, PLATE_AT } from './actors'
import { aim, DroneCamera, heightAngle } from './camera'
import { addDaylight } from './daylight'
import { Drone } from './drone'
import { MODES } from './session'
import { buildSite } from './site'
import type { Actor, State } from './stream'

const UP = new THREE.Vector3(0, 1, 0)

/** Where we look from: the whole site, behind the drone, or through the drone's own camera. */
export type View = 'site' | 'behind' | 'drone'

export class World {
  readonly drone: Drone
  readonly renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
  private labels = new CSS2DRenderer()
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(45, 1, 0.2, 4000)
  private controls: OrbitControls
  private actors: Actors
  private showZone: (zone: string | null) => void
  private droneCamera: DroneCamera | null = null
  private from: View = 'site'
  private cameraTurn = 0
  private inTheAir = false
  private frames = 0
  private photo: (() => void) | null = null
  private counted = { frames: 0, seconds: 0 }
  private tag = document.createElement('div')

  /** `picture`: an empty element on the page for a second, small picture from the drone's camera. */
  constructor(private view: HTMLElement, private picture?: HTMLElement) {
    const { renderer, scene, labels } = this
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.shadowMap.autoUpdate = false // see frame()
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.05
    Object.assign(labels.domElement.style, { position: 'absolute', inset: '0', pointerEvents: 'none' })
    view.append(renderer.domElement, labels.domElement)

    addDaylight(scene, renderer)
    this.showZone = buildSite(scene)
    this.drone = new Drone(scene)
    this.actors = new Actors(scene)
    const holder = document.createElement('div')
    holder.className = 'drone-tag'
    holder.append(this.tag)
    const tag = new CSS2DObject(holder)
    tag.center.set(0.5, 1)
    this.drone.body.add(tag)
    if (picture) this.droneCamera = new DroneCamera(renderer, scene, picture, this.drone.parts)

    this.controls = new OrbitControls(this.camera, renderer.domElement)
    this.controls.maxPolarAngle = Math.PI * 0.48 // never under the ground
    this.controls.minDistance = 2
    this.controls.maxDistance = 400
    this.controls.enableDamping = true
    this.resize()
    new ResizeObserver(() => this.resize()).observe(view)
    const clock = new THREE.Clock()
    renderer.setAnimationLoop(() => this.frame(Math.min(clock.getDelta(), 0.1)))
  }

  update(state: State): void {
    this.drone.update(state)
    this.showZone(state.zone)
    if (this.tag.textContent !== MODES[state.mode]) this.tag.textContent = MODES[state.mode]
    this.inTheAir = state.position.altitude > 1
  }

  updateActors(actors: Actor[]): void {
    this.actors.update(actors)
  }

  /** Zoom in from the drone and take a photo. Gives a JPEG as text, or null if it's gone or something is in the way. */
  photograph(id: string, kind: 'person' | 'dog' | 'plate', rear: boolean): Promise<string | null> {
    const [up, z, metres, shape] = {
      person: [0.93, 0, 2.3, 0.8] as const, // the last two: how much to fit in from top to bottom, and width by height
      dog: [0.45, 0, 1.5, 0.8] as const,
      plate: [PLATE_AT.up, rear ? PLATE_AT.rear : PLATE_AT.front, 0.62, 1.5] as const,
    }[kind]
    return new Promise((done) => {
      // Taken at the start of the next frame, which then draws over it, so nobody sees it flash by.
      this.photo = () => {
        const aimAt = this.actors.pointOn(id, 0, up, z)
        const { renderer, drone } = this
        const from = drone.body.position
        if (!aimAt || this.actors.blocked(id, from, aimAt)) return done(null)
        const lens = new THREE.PerspectiveCamera((2 * Math.atan(metres / 2 / from.distanceTo(aimAt)) * 180) / Math.PI, shape, 1, 1000)
        lens.position.copy(from)
        lens.lookAt(aimAt)
        const all = renderer.getSize(new THREE.Vector2())
        const height = Math.min(all.y, all.x / shape, 640)
        const shown = drone.parts.map((part) => part.visible)
        drone.parts.forEach((part) => { part.visible = false })
        renderer.setViewport(0, 0, height * shape, height)
        renderer.render(this.scene, lens)
        renderer.setViewport(0, 0, all.x, all.y)
        drone.parts.forEach((part, i) => { part.visible = shown[i]! })
        const ratio = renderer.getPixelRatio()
        const paper = document.createElement('canvas')
        paper.height = 600
        paper.width = 600 * shape
        // The picture is in the bottom left corner of the canvas.
        paper.getContext('2d')!.drawImage(renderer.domElement, 0, renderer.domElement.height - height * ratio, height * shape * ratio, height * ratio, 0, 0, paper.width, paper.height)
        done(paper.toDataURL('image/jpeg', 0.86))
      }
    })
  }

  look(from: View): void {
    const { camera, controls, drone } = this
    this.from = from
    this.view.dataset.from = from
    controls.enabled = from !== 'drone'
    this.labels.domElement.style.visibility = from === 'drone' ? 'hidden' : ''
    for (const part of drone.parts) part.visible = from !== 'drone' && drone.isKnown
    this.setLens()
    if (from === 'behind') {
      // Stand behind the drone, so we look where it looks.
      this.cameraTurn = drone.facing
      controls.target.copy(drone.body.position)
      camera.position.copy(drone.body.position).add(new THREE.Vector3(1.2, 3.8, 5).applyAxisAngle(UP, this.cameraTurn))
    } else if (from === 'site') {
      const halfWidth = Math.tan((camera.fov * Math.PI) / 360) * camera.aspect
      const away = Math.max(1, 0.58 / halfWidth) // step back on narrow screens
      controls.target.set(2, 6, 6)
      camera.position.set(56 * away, 58 * away, 142 * away)
    }
  }

  private resize(): void {
    // Measure the box, not the window: on phones an old, wider picture can stretch the window's size.
    const { clientWidth: width, clientHeight: height } = this.view
    const { camera } = this
    if (!width || !height) return
    camera.aspect = width / height
    this.setLens()
    // The call and the flight panel cover the bottom, so move the picture up a little.
    const up = this.picture ? 0.2 : camera.aspect < 1 ? 0.12 : 0
    if (up) camera.setViewOffset(width, height, 0, height * up, width, height)
    else camera.clearViewOffset()
    camera.updateProjectionMatrix()
    this.renderer.setSize(width, height)
    this.labels.setSize(width, height)
    if (this.from === 'site') this.look('site')
  }

  private setLens(): void {
    const { camera } = this
    camera.fov = this.from === 'drone' ? heightAngle(Math.max(1, camera.aspect)) : camera.aspect < 1 ? 70 : 45
    camera.updateProjectionMatrix()
  }

  /** On a slow computer, draw the 3D picture a little less sharp so it moves smoothly. Words stay sharp. */
  private keepSmooth(seconds: number): void {
    const { counted, renderer } = this
    counted.frames++
    counted.seconds += seconds
    if (counted.seconds < 2) return
    const sharpness = renderer.getPixelRatio()
    if (counted.frames / counted.seconds < 40 && sharpness > 0.85) renderer.setPixelRatio(Math.max(0.85, sharpness - 0.15))
    counted.frames = counted.seconds = 0
  }

  private frame(seconds: number): void {
    this.keepSmooth(seconds)
    this.photo?.()
    this.photo = null
    const { camera, controls, drone } = this
    drone.frame(seconds)
    this.actors.frame(seconds)
    if (this.from === 'behind') {
      const step = drone.body.position.clone().sub(controls.target).multiplyScalar(1 - Math.exp(-seconds * 14))
      camera.position.add(step)
      controls.target.add(step)
      // Turn with the drone, the short way round. Dragging still works, because only the change is added.
      const off = drone.facing - this.cameraTurn
      const change = Math.atan2(Math.sin(off), Math.cos(off)) * (1 - Math.exp(-seconds * 2))
      this.cameraTurn += change
      camera.position.sub(controls.target).applyAxisAngle(UP, change).add(controls.target)
    }
    if (this.from === 'drone') aim(camera, drone.body.position, drone.facing)
    else controls.update()
    // Shadows are the slowest part, and nothing moves fast. Every third frame is enough.
    this.renderer.shadowMap.needsUpdate = this.frames++ % 3 === 0
    this.renderer.render(this.scene, camera)
    if (this.inTheAir && this.picture) {
      this.droneCamera?.draw(drone.body.position, drone.facing)
      // Cut a hole in the layer of zone names, so none of them shows on top of the small picture.
      const { left, top, right, bottom } = this.picture.getBoundingClientRect()
      this.labels.domElement.style.clipPath = `path(evenodd, "M0 0H9999V9999H0ZM${left} ${top}H${right}V${bottom}H${left}Z")`
    }
    this.actors.placeMarks(camera, this.view.clientWidth, this.view.clientHeight)
    this.labels.render(this.scene, camera)
  }
}
