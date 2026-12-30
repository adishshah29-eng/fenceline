// The people and vehicles. They are drawn even when the drone can't see them.
import * as THREE from 'three'
import { headingToTurn, toThree } from './convert'
import type { Actor } from './stream'

const UPDATE_SECONDS = 0.2 // the stream sends 5 updates a second
const PERSON_SCALE = 1.5 // a little bigger than life, to be visible from across the site

const paint = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: 0.8 })
const cloth = [0x7a8aa0, 0xa08468]

function part(shape: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const mesh = new THREE.Mesh(shape, material)
  mesh.position.set(x, y, z)
  return mesh
}

/** Every model faces north, which is -z. */
interface Model { group: THREE.Group; legs: THREE.Object3D[]; cable?: THREE.Object3D }

function person(number: number): Model {
  const group = new THREE.Group()
  const jacket = paint(cloth[number % cloth.length]!)
  const legs = [-0.12, 0.12].map((x) => {
    const hip = new THREE.Group()
    hip.position.set(x, 0.85, 0)
    hip.add(part(new THREE.BoxGeometry(0.17, 0.85, 0.2), paint(0x39414d), 0, -0.42, 0))
    return hip
  })
  const cable = part(new THREE.TorusGeometry(0.3, 0.09, 8, 20), paint(0xe07b2a), 0, 1.15, -0.4)
  group.add(
    ...legs, cable,
    part(new THREE.CapsuleGeometry(0.24, 0.4, 4, 12), jacket, 0, 1.2, 0),
    part(new THREE.SphereGeometry(0.15, 16, 12), paint(0xb98a68), 0, 1.72, 0),
    part(new THREE.BoxGeometry(0.12, 0.6, 0.14), jacket, -0.32, 1.2, -0.05),
    part(new THREE.BoxGeometry(0.12, 0.6, 0.14), jacket, 0.32, 1.2, -0.05),
  )
  group.scale.setScalar(PERSON_SCALE)
  return { group, legs, cable }
}

function truck(): Model {
  const group = new THREE.Group()
  const body = paint(0xd8dcdf)
  const dark = paint(0x23292e)
  group.add(
    part(new THREE.BoxGeometry(2.2, 1.9, 1.7), body, 0, 1.55, -2.1), // cab
    part(new THREE.BoxGeometry(2, 0.7, 0.05), dark, 0, 1.95, -2.97), // windscreen
    part(new THREE.BoxGeometry(2.3, 0.2, 4), dark, 0, 0.8, 0.9), // load bed
    part(new THREE.BoxGeometry(0.1, 0.6, 4), body, -1.1, 1.2, 0.9),
    part(new THREE.BoxGeometry(0.1, 0.6, 4), body, 1.1, 1.2, 0.9),
  )
  const drum = part(new THREE.TorusGeometry(0.45, 0.16, 8, 20), paint(0xe07b2a), 0, 1.08, 0.4)
  drum.rotation.x = Math.PI / 2
  group.add(drum)
  for (const x of [-1, 1]) for (const z of [-2, 2]) {
    const wheel = part(new THREE.CylinderGeometry(0.48, 0.48, 0.3, 20), dark, x, 0.48, z)
    wheel.rotation.z = Math.PI / 2
    group.add(wheel)
  }
  return { group, legs: [] }
}

/** For kinds that have no model yet (car, dog). */
function plainBox(): Model {
  const group = new THREE.Group()
  group.add(part(new THREE.BoxGeometry(1, 1, 1), paint(0xcccccc), 0, 0.5, 0))
  return { group, legs: [] }
}

interface Shown extends Model { from: THREE.Vector3; to: THREE.Vector3; turn: THREE.Quaternion; progress: number; step: number }

export class Actors {
  private shown = new Map<string, Shown>()

  constructor(private scene: THREE.Scene) {}

  update(actors: Actor[]): void {
    for (const actor of actors) {
      let it = this.shown.get(actor.target_id)
      const place = new THREE.Vector3(...toThree(actor.x, actor.y, 0))
      if (!it) {
        const model = actor.type === 'person' ? person(this.shown.size) : actor.type === 'truck' ? truck() : plainBox()
        it = { ...model, from: place.clone(), to: place, turn: new THREE.Quaternion(), progress: 1, step: 0 }
        it.group.position.copy(place)
        this.shown.set(actor.target_id, it)
        this.scene.add(it.group)
      }
      it.from.copy(it.group.position)
      it.to.copy(place)
      it.progress = 0
      it.turn.setFromAxisAngle(new THREE.Vector3(0, 1, 0), headingToTurn(actor.heading))
      if (it.cable) it.cable.visible = actor.activity === 'carrying cable'
    }
    for (const [id, it] of this.shown) {
      if (actors.some((actor) => actor.target_id === id)) continue
      this.scene.remove(it.group)
      this.shown.delete(id)
    }
  }

  frame(seconds: number): void {
    for (const it of this.shown.values()) {
      it.progress = Math.min(1, it.progress + seconds / UPDATE_SECONDS)
      it.group.position.lerpVectors(it.from, it.to, it.progress)
      it.group.quaternion.slerp(it.turn, 1 - Math.exp(-seconds * 8))
      const walking = it.from.distanceTo(it.to) > 0.05
      it.step += seconds * 7
      it.legs.forEach((leg, i) => { leg.rotation.x = walking ? Math.sin(it.step + i * Math.PI) * 0.5 : 0 })
    }
  }
}
