// The drone, its searchlight and its trail. Adapted from Adish's Nidar viewer (see drone/REUSED.md).
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { headingToTurn, toThree } from './convert'
import type { State } from './stream'
import { drawn } from './textures'

const SCALE = 6 // drawn bigger than life, or it would be a dot from across the site
const MODEL_HALF_HEIGHT = 0.24 // metres, before scaling
const UPDATE_SECONDS = 0.2 // the stream sends 5 updates a second
const TRAIL_POINTS = 3000
const UP = new THREE.Vector3(0, 1, 0)

interface Rotor { pivot: THREE.Object3D; axis: THREE.Vector3; direction: number }

/** The model file has its nose on +x and stands on y = 0. We need the nose to point north and the middle at 0. */
async function loadModel(): Promise<{ model: THREE.Object3D; rotors: Rotor[] }> {
  const root = (await new GLTFLoader().loadAsync('/models/drone.glb')).scene
  root.updateMatrixWorld(true)
  const hubs: THREE.Object3D[] = []
  root.traverse((part) => {
    // Parts glow a little in their own colour, or a dark drone would vanish into the night.
    if (part instanceof THREE.Mesh && part.material instanceof THREE.MeshStandardMaterial) {
      part.material.emissive.copy(part.material.color)
      part.material.emissiveIntensity = 0.45
    }
    const meshes = part.children.filter((child) => child instanceof THREE.Mesh)
    if (part.children.length >= 3 && meshes.some((mesh) => mesh.name.startsWith('Propellers'))) hubs.push(part)
    // Nidar's rescue kits. This drone carries none.
    if (meshes.length && meshes.length === part.children.length && meshes.every((mesh) => mesh.name.startsWith('Rescue'))) part.visible = false
  })
  const rotors = hubs.map((hub): Rotor => {
    // Put each propeller on a pivot at its own centre, so it spins in place.
    const parent = hub.parent!
    const centre = new THREE.Box3().setFromObject(hub).getCenter(new THREE.Vector3())
    const pivot = new THREE.Group()
    pivot.position.copy(parent.worldToLocal(centre.clone()))
    parent.add(pivot)
    pivot.add(hub)
    hub.position.sub(pivot.position)
    const axis = UP.clone().applyQuaternion(parent.getWorldQuaternion(new THREE.Quaternion()).invert())
    return { pivot, axis, direction: Math.sign(centre.x) === Math.sign(centre.z) ? 1 : -1 }
  })
  root.rotation.y = Math.PI / 2
  root.position.y = -MODEL_HALF_HEIGHT
  const model = new THREE.Group()
  model.add(root)
  return { model, rotors }
}

/** A soft ball of light that stays easy to see from across the site. */
function beacon(color: string, size: number, x: number, up: number, z: number): THREE.Sprite {
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: drawn(64, (g, s) => {
      const light = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2)
      light.addColorStop(0, '#ffffff')
      light.addColorStop(0.2, color)
      light.addColorStop(1, 'transparent')
      g.fillStyle = light
      g.fillRect(0, 0, s, s)
    }),
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  }))
  sprite.scale.setScalar(size)
  sprite.position.set(x, up, z)
  return sprite
}

export class Drone {
  /** Where the drone is drawn. */
  readonly body = new THREE.Group()
  private rotors: Rotor[] = []
  private state: State | null = null
  private from = new THREE.Vector3()
  private to = new THREE.Vector3()
  private progress = 1
  private spin = 0
  private turn = new THREE.Quaternion()
  private lean = new THREE.Quaternion()
  private light = new THREE.SpotLight(0xe6f0ff, 0, 90, 0.42, 0.55, 1)
  private trail: THREE.Line
  private trailLength = 0

  constructor(scene: THREE.Scene) {
    this.body.visible = false
    this.body.add(beacon('#5dff8f', 3.5, 0, 0.6, -1.6), beacon('#ff5a4d', 3.5, 0, 0.6, 1.6)) // green nose, red tail
    const points = new THREE.BufferGeometry()
    points.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_POINTS * 3), 3))
    points.setDrawRange(0, 0)
    this.trail = new THREE.Line(points, new THREE.LineBasicMaterial({ color: 0x6fd3ff, transparent: true, opacity: 0.7 }))
    this.trail.frustumCulled = false
    scene.add(this.body, this.trail, this.light, this.light.target)
    loadModel()
      .then(({ model, rotors }) => {
        model.scale.setScalar(SCALE)
        this.body.add(model)
        this.rotors = rotors
      })
      .catch((error) => {
        console.warn('The drone model could not be loaded. Drawing a plain box.', error)
        this.body.add(new THREE.Mesh(new THREE.BoxGeometry(4, 1, 4), new THREE.MeshStandardMaterial({ color: 0xdddddd })))
      })
  }

  /** Which way it faces, as a turn around the y axis. */
  get facing(): number {
    return this.state ? headingToTurn(this.state.heading) : 0
  }

  update(state: State): void {
    const { x, y, altitude } = state.position
    this.to.set(...toThree(x, y, altitude + MODEL_HALF_HEIGHT * SCALE)) // lifted so it stands on the ground when landed
    if (!this.state) this.body.position.copy(this.to)
    this.from.copy(this.body.position)
    this.progress = 0
    this.state = state
    this.body.visible = true
  }

  /** Glide from the last drawn position to the newest one. This never goes past what the stream said. */
  frame(seconds: number): void {
    if (!this.state) return
    this.progress = Math.min(1, this.progress + seconds / UPDATE_SECONDS)
    this.body.position.lerpVectors(this.from, this.to, this.progress)

    const smooth = 1 - Math.exp(-seconds * 6)
    this.turn.setFromAxisAngle(UP, headingToTurn(this.state.heading))
    const travel = this.to.clone().sub(this.from).setY(0)
    const angle = travel.length() > 0.05 ? Math.min(0.3, this.state.speed * 0.025) : 0
    this.lean.setFromAxisAngle(angle ? UP.clone().cross(travel).normalize() : UP, angle)
    this.body.quaternion.slerp(this.lean.multiply(this.turn), smooth)

    const flying = this.state.position.altitude > 0.3
    this.spin += ((flying ? 35 : 0) - this.spin) * smooth
    for (const rotor of this.rotors) rotor.pivot.rotateOnAxis(rotor.axis, rotor.direction * this.spin * seconds)

    const p = this.body.position
    this.light.intensity = flying ? 260 : 0
    this.light.position.copy(p)
    // It lights what the camera looks at: ahead of the nose, as far away as the drone is high.
    const ahead = new THREE.Vector3(0, 0, -p.y).applyAxisAngle(UP, headingToTurn(this.state.heading))
    this.light.target.position.set(p.x + ahead.x, 0, p.z + ahead.z)
    if (flying) this.extendTrail(p)
  }

  private extendTrail(p: THREE.Vector3): void {
    const points = this.trail.geometry.getAttribute('position') as THREE.BufferAttribute
    const array = points.array as Float32Array
    const last = (this.trailLength - 1) * 3
    if (this.trailLength && Math.hypot(p.x - array[last]!, p.y - array[last + 1]!, p.z - array[last + 2]!) < 0.5) return
    if (this.trailLength === TRAIL_POINTS) {
      array.copyWithin(0, 3)
      this.trailLength--
    }
    array.set([p.x, p.y, p.z], this.trailLength * 3)
    this.trailLength++
    this.trail.geometry.setDrawRange(0, this.trailLength)
    points.needsUpdate = true
  }
}
