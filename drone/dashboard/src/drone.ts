// The drone and its trail. Adapted from Adish's Nidar viewer (see drone/REUSED.md).
import * as THREE from 'three'
import { headingToTurn, toThree } from './convert'
import { buildDrone, HEIGHT, type Rotor } from './drone-model'
import type { State } from './stream'
import { drawn } from './textures'

const SCALE = 6 // drawn bigger than life, or it would be a dot from across the site
const MODEL_HALF_HEIGHT = HEIGHT / 2 // metres, before scaling
const UPDATE_SECONDS = 0.2 // the stream sends 5 updates a second
const TRAIL_POINTS = 3000
const UP = new THREE.Vector3(0, 1, 0)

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
    transparent: true, depthWrite: false, fog: false,
  }))
  sprite.scale.setScalar(size)
  sprite.position.set(x, up, z)
  return sprite
}

export class Drone {
  /** Where the drone is drawn. */
  readonly body = new THREE.Group()
  private rotors: Rotor[]
  private blur: THREE.MeshBasicMaterial
  private state: State | null = null
  private from = new THREE.Vector3()
  private to = new THREE.Vector3()
  private progress = 1
  private spin = 0
  private turn = new THREE.Quaternion()
  private lean = new THREE.Quaternion()
  private trail: THREE.Line
  private trailLength = 0

  constructor(scene: THREE.Scene) {
    this.body.visible = false
    this.body.add(beacon('#ffffff', 0.6, 0, 0.55, -1.8), beacon('#ff3b2d', 0.9, 0, 0.4, 4)) // white nose, red tail
    const points = new THREE.BufferGeometry()
    points.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_POINTS * 3), 3))
    points.setDrawRange(0, 0)
    this.trail = new THREE.Line(points, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75 }))
    this.trail.frustumCulled = false
    scene.add(this.body, this.trail)
    const { model, rotors, blur } = buildDrone()
    model.position.y = -MODEL_HALF_HEIGHT
    this.rotors = rotors
    this.blur = blur
    const scaled = new THREE.Group()
    scaled.add(model)
    scaled.scale.setScalar(SCALE)
    this.body.add(scaled)
  }

  /** Everything that belongs to the drone, to leave out of its own camera picture. */
  get parts(): THREE.Object3D[] {
    return [this.body, this.trail]
  }

  /** Has the stream said where it is yet? */
  get isKnown(): boolean {
    return this.state !== null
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
    if (!this.state) this.body.visible = true
    this.state = state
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
    for (const rotor of this.rotors) rotor.pivot.rotation.y += rotor.direction * this.spin * seconds
    this.blur.opacity = (this.spin / 35) * 0.16 // fast propellers look like a faint disc

    if (flying) this.extendTrail(this.body.position)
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
