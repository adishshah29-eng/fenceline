// The people, animals and vehicles. They are drawn even when the drone can't see them.
import * as THREE from 'three'
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js'
import { headingToTurn, toThree } from './convert'
import type { Actor } from './stream'
import { drawn } from './textures'

const UPDATE_SECONDS = 0.2 // the stream sends 5 updates a second
const WHEEL = 0.46

const paint = (color: number, roughness = 0.85, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness })
const skin = paint(0x8d5f43, 0.7)
const rubber = paint(0x1d1f21, 0.9)
const glass = paint(0x141d24, 0.05, 0.4)
const steel = paint(0xaab0b3, 0.35, 0.8)

type Place = [number, number, number]

function part(shape: THREE.BufferGeometry, material: THREE.Material, place: Place, turn: Place = [0, 0, 0]): THREE.Mesh {
  const mesh = new THREE.Mesh(shape, material)
  mesh.position.set(...place)
  mesh.rotation.set(...turn)
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

function joint(place: Place, ...parts: THREE.Object3D[]): THREE.Group {
  const group = new THREE.Group()
  group.position.set(...place)
  group.add(...parts)
  return group
}

/** Something that swings while walking. `side` is 1 or -1: which way it swings first. */
interface Limb { at: THREE.Object3D; side: number; far: number; arm?: boolean }
/** Every model faces north, which is -z. */
interface Model { group: THREE.Group; limbs: Limb[]; wheels: THREE.Object3D[]; cable?: THREE.Object3D }

const capsule = (radius: number, length: number) => new THREE.CapsuleGeometry(radius, length, 4, 10)
const CLOTHES = [
  { shirt: 0x54708c, trousers: 0x3b3c40, hair: 0x17130f },
  { shirt: 0xb09a78, trousers: 0x4a4436, hair: 0x2a1f18 },
]

function person(number: number): Model {
  const look = CLOTHES[number % CLOTHES.length]!
  const [shirt, trousers, hair, shoe] = [paint(look.shirt), paint(look.trousers), paint(look.hair), paint(0x2b2521)]
  const leg = (x: number) => joint([x, 0.9, 0],
    part(capsule(0.095, 0.3), trousers, [0, -0.2, 0]),
    part(capsule(0.075, 0.32), trousers, [0, -0.6, 0.01]),
    part(new THREE.BoxGeometry(0.11, 0.09, 0.27), shoe, [0, -0.855, -0.06]))
  const arm = (x: number) => joint([x, 1.43, 0],
    part(capsule(0.06, 0.22), shirt, [0, -0.14, 0]),
    part(capsule(0.045, 0.22), skin, [0, -0.42, -0.03], [0.15, 0, 0]),
    part(new THREE.SphereGeometry(0.055, 10, 8), skin, [0, -0.59, -0.05]))
  const [left, right, leftArm, rightArm] = [leg(-0.11), leg(0.11), arm(-0.27), arm(0.27)]
  const chest = part(capsule(0.17, 0.32), shirt, [0, 1.24, 0])
  chest.scale.set(1.22, 1, 0.78)
  const top = part(new THREE.SphereGeometry(0.125, 16, 12, 0, 7, 0, 1.7), hair, [0, 1.735, 0.012])
  const head = part(new THREE.SphereGeometry(0.115, 18, 14), skin, [0, 1.71, 0])
  head.scale.y = 1.2
  const cable = new THREE.Group()
  for (const [size, up] of [[0.27, 0], [0.25, 0.07], [0.28, -0.07]] as const) {
    cable.add(part(new THREE.TorusGeometry(size, 0.045, 8, 26), paint(0xd9661f, 0.45), [0, up, 0], [Math.PI / 2, 0, 0]))
  }
  cable.position.set(0, 1.12, -0.42)
  const group = new THREE.Group()
  group.add(left, right, leftArm, rightArm, chest, top, head, cable,
    part(new THREE.CylinderGeometry(0.055, 0.065, 0.12, 10), skin, [0, 1.56, 0]),
    part(new THREE.CylinderGeometry(0.17, 0.165, 0.16, 14), trousers, [0, 0.95, 0]))
  return {
    group, cable, wheels: [],
    limbs: [
      { at: left, side: 1, far: 0.5 }, { at: right, side: -1, far: 0.5 },
      { at: leftArm, side: -1, far: 0.4, arm: true }, { at: rightArm, side: 1, far: 0.4, arm: true },
    ],
  }
}

/** A side view cut out like cardboard and given a width. The shape is drawn as [towards the back, up]. */
function sideView(points: [number, number][], width: number, bevel = 0.05): THREE.BufferGeometry {
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)))
  const solid = new THREE.ExtrudeGeometry(shape, { depth: width - bevel * 2, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3 })
  return solid.translate(0, 0, -width / 2 + bevel).rotateY(-Math.PI / 2)
}

/** Made up: no real place in India uses the code GJ 00, so this can't be anyone's truck. */
export const PLATE = 'GJ 00 FL 2027'
export const PLATE_AT = { up: 0.84, rear: 3.27, front: -3.28 } // metres from the middle of the truck

function plate(): THREE.Material {
  const picture = drawn(512, (g, s) => {
    g.fillStyle = '#f2c230' // yellow, as on lorries in India
    g.fillRect(0, 0, s, s)
    g.strokeStyle = g.fillStyle = '#121212'
    g.lineWidth = 12
    g.strokeRect(14, 14, s - 28, s - 28)
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.setTransform(1, 0, 0, 1.55, 0, 0) // the plate is wider than high, so stretch the letters here
    g.font = 'bold 112px Arial, sans-serif'
    g.fillText(PLATE.slice(0, 8), s / 2, s * 0.18)
    g.font = 'bold 150px Arial, sans-serif'
    g.fillText(PLATE.slice(9), s / 2, s * 0.46)
  })
  // Number plates throw light back, so they stay readable in the shade.
  return new THREE.MeshStandardMaterial({ roughness: 0.5, map: picture, emissive: 0xffffff, emissiveMap: picture, emissiveIntensity: 0.45 })
}

function truck(): Model {
  const white = paint(0xe6e6e0, 0.35, 0.1)
  const dark = paint(0x2b2f32, 0.7)
  const blue = paint(0x2d5f86, 0.5, 0.15)
  const wood = paint(0x8a6d47, 0.9)
  const group = new THREE.Group()
  group.add(
    part(sideView([[-3.1, 0.62], [-3.12, 1.35], [-2.72, 2.5], [-2.5, 2.62], [-1.35, 2.62], [-1.25, 2.5], [-1.25, 0.62]], 2.1), white, [0, 0, 0]), // cab
    part(sideView([[-2.75, 1.5], [-2.5, 2.35], [-1.55, 2.35], [-1.55, 1.5]], 2.14, 0.01), glass, [0, 0, 0]), // side windows
    part(new THREE.BoxGeometry(1.8, 0.95, 0.05), glass, [0, 1.94, -2.965], [0.335, 0, 0]), // windscreen
    part(new THREE.BoxGeometry(1.3, 0.28, 0.05), dark, [0, 1.08, -3.17]), // grille
    part(new THREE.BoxGeometry(2.15, 0.26, 0.2), dark, [0, 0.62, -3.15]), // bumper
    part(new THREE.BoxGeometry(0.75, 0.22, 5.6), dark, [0, 0.72, 0.1]), // chassis
    part(new THREE.BoxGeometry(2.2, 0.12, 4.3), wood, [0, 1, 1.05]), // floor
    part(new THREE.BoxGeometry(2.2, 1.25, 0.08), blue, [0, 1.62, -1.1]), // front of the bed
    part(new THREE.BoxGeometry(2.2, 0.62, 0.07), blue, [0, 1.35, 3.18]),
  )
  for (const side of [-1, 1]) {
    group.add(
      part(new THREE.BoxGeometry(0.07, 0.62, 4.3), blue, [side * 1.08, 1.35, 1.05]),
      part(new THREE.BoxGeometry(0.3, 0.2, 0.06), paint(0xfff6dc, 0.15), [side * 0.82, 1.08, -3.17]), // headlight
      part(new THREE.BoxGeometry(0.28, 0.14, 0.05), paint(0xa61d17, 0.3), [side * 0.85, 0.85, 3.23]), // tail light
      part(new THREE.BoxGeometry(0.1, 0.42, 0.2), dark, [side * 1.24, 1.95, -2.85]), // mirror
      part(new THREE.BoxGeometry(0.02, 0.05, 0.2), steel, [side * 1.06, 1.38, -1.65]), // door handle
    )
    for (let z = -0.8; z <= 3.1; z += 0.95) group.add(part(new THREE.BoxGeometry(0.1, 0.66, 0.08), paint(0x234c6c, 0.5), [side * 1.1, 1.35, z]))
  }
  for (const [x, z] of [[-0.4, 0.2], [0.42, 0.9], [-0.35, 1.9]] as const) for (const up of [0, 0.12]) {
    group.add(part(new THREE.TorusGeometry(0.42, 0.075, 8, 28), paint(up ? 0xd9661f : 0x25282a, 0.45), [x, 1.14 + up, z], [Math.PI / 2, 0, 0]))
  }
  const number = plate()
  for (const [z, turn] of [[PLATE_AT.rear, 0], [PLATE_AT.front, Math.PI]] as const) {
    group.add(
      part(new THREE.BoxGeometry(0.4, 0.26, 0.03), dark, [0, PLATE_AT.up, z - Math.sign(z) * 0.02]),
      part(new THREE.PlaneGeometry(0.34, 0.22), number, [0, PLATE_AT.up, z], [0, turn, 0]),
    )
  }
  const wheels = [-1, 1].flatMap((x) => [-2.15, 2].map((z) => {
    const lie: Place = [0, 0, Math.PI / 2]
    const nuts = [0, 1, 2, 3, 4].map((i) => part(new THREE.BoxGeometry(0.03, 0.06, 0.06), dark, [x * 0.17, Math.cos(i * 1.257) * 0.14, Math.sin(i * 1.257) * 0.14]))
    return joint([x * 0.95, WHEEL, z],
      part(new THREE.CylinderGeometry(WHEEL, WHEEL, 0.28, 28), rubber, [0, 0, 0], lie),
      part(new THREE.CylinderGeometry(0.25, 0.25, 0.31, 20), steel, [0, 0, 0], lie), ...nuts)
  }))
  group.add(...wheels)
  return { group, limbs: [], wheels }
}

function dog(): Model {
  const [fur, darkFur] = [paint(0xb1824d, 0.95), paint(0x4a3524, 0.95)]
  const leg = (x: number, z: number) => joint([x, 0.42, z],
    part(capsule(0.045, 0.14), fur, [0, -0.1, 0]), part(capsule(0.028, 0.18), fur, [0, -0.28, 0]),
    part(new THREE.BoxGeometry(0.06, 0.04, 0.1), fur, [0, -0.4, -0.02]))
  const legs = [leg(-0.1, -0.27), leg(0.1, 0.27), leg(0.1, -0.27), leg(-0.1, 0.27)]
  const chest = part(capsule(0.145, 0.22), fur, [0, 0.53, -0.16], [Math.PI / 2, 0, 0])
  chest.scale.x = 0.85
  const head = part(new THREE.SphereGeometry(0.115, 14, 12), fur, [0, 0.82, -0.47])
  head.scale.z = 1.15
  const group = new THREE.Group()
  group.add(...legs, chest, head,
    part(capsule(0.115, 0.34), fur, [0, 0.54, 0.14], [Math.PI / 2, 0, 0]),
    part(capsule(0.075, 0.2), fur, [0, 0.69, -0.36], [-0.75, 0, 0]), // neck
    part(new THREE.CylinderGeometry(0.035, 0.06, 0.17, 10), fur, [0, 0.79, -0.63], [Math.PI / 2 + 0.1, 0, 0]),
    part(new THREE.SphereGeometry(0.028, 8, 8), rubber, [0, 0.8, -0.72]),
    part(new THREE.ConeGeometry(0.04, 0.13, 8), darkFur, [-0.07, 0.94, -0.44], [0, 0, 0.25]),
    part(new THREE.ConeGeometry(0.04, 0.13, 8), darkFur, [0.07, 0.94, -0.44], [0, 0, -0.25]),
    part(capsule(0.025, 0.3), darkFur, [0, 0.72, 0.5], [0.8, 0, 0]))
  return { group, wheels: [], limbs: legs.map((at, i) => ({ at, side: i < 2 ? 1 : -1, far: 0.5 })) }
}

/** For kinds that have no model yet (car). */
function plainBox(): Model {
  const group = new THREE.Group()
  group.add(part(new THREE.BoxGeometry(1, 1, 1), paint(0xcccccc), [0, 0.5, 0]))
  return { group, limbs: [], wheels: [] }
}

/** The frame and words around something on screen. `size` is how much of the world the frame covers, in metres. */
const FRAMES: Record<Actor['type'], { size: number; up: number }> = {
  person: { size: 2.5, up: 0.95 }, truck: { size: 7.5, up: 1.3 }, car: { size: 5, up: 1 }, dog: { size: 1.8, up: 0.45 },
}
interface Mark { label: CSS2DObject; box: HTMLElement; words: HTMLElement; type: Actor['type'] }

function mark(type: Actor['type']): Mark {
  const [box, words] = [document.createElement('div'), document.createElement('span')]
  box.className = `mark ${type}`
  box.append(words)
  const label = new CSS2DObject(box)
  label.position.y = FRAMES[type].up
  return { label, box, words, type }
}

const MODELS: Partial<Record<Actor['type'], (number: number) => Model>> = { person, truck, dog }

interface Shown extends Model { from: THREE.Vector3; to: THREE.Vector3; turn: THREE.Quaternion; progress: number; step: number; carrying: boolean; mark: Mark }

export class Actors {
  private shown = new Map<string, Shown>()

  constructor(private scene: THREE.Scene) {}

  update(actors: Actor[]): void {
    for (const actor of actors) {
      let it = this.shown.get(actor.target_id)
      const place = new THREE.Vector3(...toThree(actor.x, actor.y, 0))
      if (!it) {
        const model = (MODELS[actor.type] ?? plainBox)(this.shown.size)
        it = { ...model, from: place.clone(), to: place, turn: new THREE.Quaternion(), progress: 1, step: 0, carrying: false, mark: mark(actor.type) }
        it.group.add(it.mark.label)
        it.group.position.copy(place)
        this.shown.set(actor.target_id, it)
        this.scene.add(it.group)
      }
      it.from.copy(it.group.position)
      it.to.copy(place)
      it.progress = 0
      it.turn.setFromAxisAngle(new THREE.Vector3(0, 1, 0), headingToTurn(actor.heading))
      const activity = actor.activity === 'unknown' ? '' : actor.activity
      const words = actor.type[0]!.toUpperCase() + actor.type.slice(1) + (activity && `, ${activity}`)
      if (it.mark.words.textContent !== words) it.mark.words.textContent = words
      it.carrying = actor.activity === 'carrying cable'
      if (it.cable) it.cable.visible = it.carrying
    }
    for (const [id, it] of this.shown) {
      if (actors.some((actor) => actor.target_id === id)) continue
      it.group.remove(it.mark.label) // also takes the words off the page
      this.scene.remove(it.group)
      this.shown.delete(id)
    }
  }

  /** Where a point on someone or something is right now, in the 3D world. Null if it's gone. */
  pointOn(id: string, x: number, up: number, z: number): THREE.Vector3 | null {
    const it = this.shown.get(id)
    it?.group.updateMatrixWorld()
    return it ? it.group.localToWorld(new THREE.Vector3(x, up, z)) : null
  }

  /** True if someone or something else is in the way of a photo. */
  blocked(id: string, from: THREE.Vector3, to: THREE.Vector3): boolean {
    const others = [...this.shown].filter(([other]) => other !== id).map(([, it]) => it.group)
    const ray = new THREE.Raycaster(from, to.clone().sub(from).normalize(), 0, from.distanceTo(to))
    return ray.intersectObjects(others).some((hit) => hit.object instanceof THREE.Mesh)
  }

  /** Fit each frame to its size on screen, and stack the words so they never cover each other. */
  placeMarks(camera: THREE.PerspectiveCamera, width: number, height: number): void {
    const taken: { x: number; y: number; half: number }[] = []
    const place = new THREE.Vector3()
    for (const { mark: { label, box, words, type } } of this.shown.values()) {
      label.getWorldPosition(place)
      const far = place.distanceTo(camera.position)
      const size = Math.max(22, (FRAMES[type].size * height) / (2 * far * Math.tan((camera.fov * Math.PI) / 360)))
      box.style.width = box.style.height = `${size.toFixed(0)}px`
      place.project(camera)
      const [x, middle] = [((place.x + 1) / 2) * width, ((1 - place.y) / 2) * height]
      const half = (words.textContent?.length ?? 0) * 3.8 + 12
      const way = type === 'person' ? -1 : 1 // people have their words above, vehicles and dogs below
      let y = middle + way * (size / 2 + 18)
      while (taken.some((other) => Math.abs(other.x - x) < other.half + half && Math.abs(other.y - y) < 27)) y += way * 28
      taken.push({ x, y, half })
      words.style.translate = `-50% calc(-50% + ${(y - middle).toFixed(0)}px)`
    }
  }

  frame(seconds: number): void {
    const soft = 1 - Math.exp(-seconds * 8)
    for (const it of this.shown.values()) {
      it.progress = Math.min(1, it.progress + seconds / UPDATE_SECONDS)
      it.group.position.lerpVectors(it.from, it.to, it.progress)
      it.group.quaternion.slerp(it.turn, soft)
      const moved = it.from.distanceTo(it.to)
      const walking = moved > 0.05
      it.step += seconds * 7
      for (const { at, side, far, arm } of it.limbs) {
        const wanted = arm && it.carrying ? 1.05 : walking ? Math.sin(it.step) * side * far : 0
        at.rotation.x += (wanted - at.rotation.x) * Math.min(1, soft * 2)
      }
      for (const wheel of it.wheels) wheel.rotation.x -= ((moved / UPDATE_SECONDS) * seconds) / WHEEL
    }
  }
}
