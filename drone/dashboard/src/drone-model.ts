// The drone, built from Adish's drawing: a T-shaped frame with three arms and a motor above and below each arm.
// Sizes are in metres. The nose points north (-z), it stands on y = 0, and x = z = 0 is the middle.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { drawn } from './textures'

export const HEIGHT = 0.46
/** `direction`: the two propellers on one arm turn opposite ways, so the drone doesn't spin. */
export interface Rotor { pivot: THREE.Object3D; direction: number }

const DECK = 0.33 // height of the arms
const FRONT = -0.2 // the bar with two arms
const BACK = 0.29 // the joint of the tail arm
const JOINT = 0.15 // how far the front joints are from the middle
const ARM = 0.3 // from a joint to its motor
const TUBE = 0.027

const weave = drawn(64, (g, s) => {
  for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) {
    g.fillStyle = (x + y) % 4 < 2 ? '#202325' : '#111315'
    g.fillRect((x * s) / 8, (y * s) / 8, s / 8, s / 8)
  }
}, [9, 9])
const carbon = new THREE.MeshStandardMaterial({ map: weave, roughness: 0.62, metalness: 0.1, envMapIntensity: 0.5 })
const green = new THREE.MeshStandardMaterial({ color: 0x17c21d, roughness: 0.48 })
const metal = new THREE.MeshStandardMaterial({ color: 0xc9ccca, roughness: 0.32, metalness: 0.75 })
const black = new THREE.MeshStandardMaterial({ color: 0x17191b, roughness: 0.45, metalness: 0.3 })
const clear = new THREE.MeshStandardMaterial({ color: 0xe6eef2, roughness: 0.12, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false })
const blur = new THREE.MeshBasicMaterial({ color: 0x20262a, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false })

/** Collects shapes and joins those of the same material, which draws much faster than a hundred small parts. */
class Parts {
  private shapes = new Map<THREE.Material, THREE.BufferGeometry[]>()

  add(material: THREE.Material, shape: THREE.BufferGeometry, x: number, y: number, z: number, turn: [number, number, number] = [0, 0, 0]): void {
    const place = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn)).setPosition(x, y, z)
    const list = this.shapes.get(material) ?? []
    list.push((shape.index ? shape.toNonIndexed() : shape).applyMatrix4(place))
    this.shapes.set(material, list)
  }

  build(): THREE.Group {
    const group = new THREE.Group()
    for (const [material, list] of this.shapes) {
      const mesh = new THREE.Mesh(mergeGeometries(list), material)
      mesh.castShadow = mesh.receiveShadow = !material.transparent
      group.add(mesh)
    }
    return group
  }
}

const cube = (size: number, height = size) => new RoundedBoxGeometry(size, height, size, 2, 0.01)
const tube = (radius: number, length: number, low = radius) => new THREE.CylinderGeometry(radius, low, length, 24)

/** The carbon plate from above: wide over the drum, narrow towards the tail. Points are [half the width, along]. */
function plate(): THREE.BufferGeometry {
  const side = [[0.1, -0.29], [0.13, -0.27], [0.13, -0.13], [0.17, -0.09], [0.17, 0.09], [0.15, 0.13], [0.1, 0.16], [0.085, 0.2], [0.085, 0.3], [0.07, 0.32]] as const
  const outline = [...side, ...side.map(([x, z]) => [-x, z] as const).reverse()].map(([x, z]) => new THREE.Vector2(x, -z))
  const solid = new THREE.ExtrudeGeometry(new THREE.Shape(outline), { depth: 0.006, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 1 })
  return solid.rotateX(-Math.PI / 2)
}

function propeller(): THREE.BufferGeometry {
  const half = (way: number) => {
    const shape = new THREE.Shape([[0, 0.008], [0.03, 0.02], [0.08, 0.021], [0.15, 0.014], [0.185, 0.006], [0.187, -0.003], [0.15, -0.007], [0.05, -0.011], [0, -0.008]]
      .map(([x, y]) => new THREE.Vector2(x! * way, y! * way)))
    return new THREE.ExtrudeGeometry(shape, { depth: 0.003, bevelEnabled: false }).rotateX(-Math.PI / 2 + 0.12 * way)
  }
  return mergeGeometries([half(1), half(-1)])
}

export function buildDrone(): { model: THREE.Group; rotors: Rotor[]; blur: THREE.MeshBasicMaterial } {
  const parts = new Parts()
  const rotors: Rotor[] = []
  const model = new THREE.Group()

  // The body: two carbon plates with a block between them, and the clear drum below.
  for (const up of [DECK + 0.045, DECK - 0.052]) parts.add(carbon, plate(), 0, up, 0)
  parts.add(black, new RoundedBoxGeometry(0.17, 0.08, 0.36, 2, 0.01), 0, DECK, 0)
  parts.add(clear, new THREE.CylinderGeometry(0.15, 0.15, 0.17, 48, 1, true), 0, DECK - 0.14, 0)
  parts.add(clear, tube(0.15, 0.004), 0, DECK - 0.225, 0)
  for (let i = 0; i < 48; i++) { // the fine ribs around the drum
    const turn = (i / 48) * Math.PI * 2
    parts.add(clear, new THREE.BoxGeometry(0.003, 0.17, 0.004), Math.cos(turn) * 0.151, DECK - 0.14, Math.sin(turn) * 0.151, [0, -turn, 0])
  }
  for (const turn of [0.6, 2.54, 3.74, 5.68]) parts.add(black, new THREE.BoxGeometry(0.012, 0.04, 0.03), Math.cos(turn) * 0.155, DECK - 0.09, Math.sin(turn) * 0.155, [0, -turn, 0])
  // The camera under the nose. It isn't in the drawing, but this drone needs one.
  parts.add(black, new RoundedBoxGeometry(0.05, 0.045, 0.05, 2, 0.008), 0, DECK - 0.08, -0.255, [0.78, 0, 0])
  parts.add(metal, tube(0.017, 0.02), 0, DECK - 0.1, -0.275, [-0.78, 0, 0])

  // One arm: joint, leg, foot, carbon tube, and a motor block. `out` is the direction it points in.
  function arm(x: number, z: number, out: THREE.Vector2): void {
    const at = (far: number): [number, number] => [x + out.x * far, z + out.y * far]
    const lie: [number, number, number] = out.x ? [0, 0, Math.PI / 2] : [Math.PI / 2, 0, 0]
    const bolts = (px: number, pz: number, up: number, apart: number) => {
      for (const i of [-1, 1]) for (const j of [-1, 1]) parts.add(black, tube(0.005, 0.006), px + i * apart, up, pz + j * apart)
    }
    parts.add(green, cube(0.115, 0.1), x, DECK, z)
    bolts(x, z, DECK + 0.052, 0.042)
    parts.add(green, tube(0.036, 0.04), x, DECK - 0.065, z)
    parts.add(carbon, tube(TUBE, 0.2), x, DECK - 0.165, z)
    parts.add(green, tube(0.038, 0.022), x, 0.085, z)
    parts.add(green, new THREE.CylinderGeometry(0.052, 0.082, 0.03, 4, 1).rotateY(Math.PI / 4), x, 0.062, z)
    parts.add(green, new RoundedBoxGeometry(0.116, 0.048, 0.116, 2, 0.012), x, 0.024, z)

    const [mx, mz] = at(ARM)
    const [tx, tz] = at(ARM / 2)
    parts.add(green, tube(0.035, 0.03), ...withHeight(at(0.07)), lie)
    parts.add(carbon, tube(TUBE, ARM - 0.06), tx, DECK, tz, lie)
    parts.add(green, cube(0.1, 0.082), mx, DECK, mz)
    const [hx, hz] = at(ARM + 0.049)
    parts.add(black, tube(0.024, 0.006), hx, DECK, hz, lie) // the open end of the tube
    for (const way of [1, -1]) {
      const up = (height: number) => DECK + way * height
      parts.add(metal, new THREE.BoxGeometry(0.108, 0.007, 0.108), mx, up(0.045), mz)
      bolts(mx, mz, up(0.05), 0.043)
      parts.add(black, tube(0.026, 0.014), mx, up(0.056), mz)
      parts.add(black, tube(0.036, 0.034), mx, up(0.08), mz)
      parts.add(metal, tube(0.0365, 0.004), mx, up(0.066), mz)
      parts.add(metal, tube(0.004, 0.032), mx, up(0.112), mz)
      const pivot = new THREE.Group()
      pivot.position.set(mx, up(0.108), mz)
      const blades = new THREE.Mesh(propeller(), black)
      blades.castShadow = true
      blades.rotation.y = way * 0.5 + mx * 3
      pivot.add(blades, new THREE.Mesh(tube(0.012, 0.012), metal), new THREE.Mesh(new THREE.CircleGeometry(0.187, 40).rotateX(-Math.PI / 2), blur))
      model.add(pivot)
      rotors.push({ pivot, direction: way * (out.x < 0 ? -1 : 1) })
    }
  }
  const withHeight = ([x, z]: [number, number]): [number, number, number] => [x, DECK, z]
  arm(-JOINT, FRONT, new THREE.Vector2(-1, 0))
  arm(JOINT, FRONT, new THREE.Vector2(1, 0))
  arm(0, BACK, new THREE.Vector2(0, 1))
  parts.add(carbon, tube(TUBE, JOINT * 2), 0, DECK, FRONT, [0, 0, Math.PI / 2])

  model.add(parts.build())
  return { model, rotors, blur }
}
