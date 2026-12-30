// The solar farm: roads, fence, panels, buildings and lamps. Positions come from shared/zones.json.
import * as THREE from 'three'
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js'
import map from '../../../shared/zones.json'
import { toThree } from './convert'
import { buildGround, type Road } from './ground'
import { buildPlants } from './plants'
import { drawn, seeded } from './textures'

const { x_min, x_max, y_min, y_max } = map.boundary
const { zones } = map
const GATE = { x: zones.main_gate.x, width: 10 }
const SERVICE_GATE = { y: y_max - 14, width: 9 } // in the east fence, standing open. The truck leaves here
const FENCE_HEIGHT = 3
const PANEL = { width: 10, depth: 4.4, height: 1.9, tilt: 0.38 }
const STORE_ROAD = zones.cable_store.y - 8

const ROADS: Road[] = [
  { from: [GATE.x, -900], to: [GATE.x, SERVICE_GATE.y], half: 3.4, tracks: true }, // in through the gate and north
  { from: [x_min + 8, SERVICE_GATE.y], to: [900, SERVICE_GATE.y], half: 3, tracks: true }, // along the north fence and out
  { from: [GATE.x, STORE_ROAD], to: [zones.cable_store.x, STORE_ROAD], half: 3, tracks: true },
  { from: [zones.cable_store.x - 7, zones.cable_store.y + 2], to: [zones.cable_store.x + 7, zones.cable_store.y + 2], half: 9, tracks: false },
  { from: [zones.control_room.x - 3, zones.control_room.y], to: [GATE.x, zones.control_room.y], half: 7.5, tracks: false },
  { from: [0, 0], to: [0, 0.1], half: 7.5, tracks: false }, // around the home pad
]

const paint = (color: number, more: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...more })
const steel = paint(0xa3abb0, { roughness: 0.45, metalness: 0.7 })
const glass = paint(0x1b2730, { roughness: 0.06, metalness: 0.4 })
const dark = paint(0x2a2e31, { roughness: 0.7 })
const concrete = paint(0xb1aca1, { roughness: 0.95 })

/** Rain marks and dust, so that big surfaces aren't one flat colour. */
const worn = (color: string, seed: number) => drawn(256, (g, s) => {
  const random = seeded(seed)
  g.fillStyle = color
  g.fillRect(0, 0, s, s)
  for (let i = 0; i < 260; i++) {
    g.fillStyle = `rgba(${random() < 0.5 ? '70,55,35' : '255,255,250'}, ${random() * 0.07})`
    g.fillRect(random() * s, random() * s, 1 + random() * 5, 20 + random() * 130)
  }
  const dust = g.createLinearGradient(0, s * 0.75, 0, s)
  dust.addColorStop(0, 'rgba(120, 90, 55, 0)')
  dust.addColorStop(1, 'rgba(120, 90, 55, 0.4)')
  g.fillStyle = dust
  g.fillRect(0, 0, s, s)
})

function box(size: [number, number, number], material: THREE.Material, x: number, y: number, up: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material)
  mesh.position.set(...toThree(x, y, up))
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

function round(radius: number, height: number, material: THREE.Material, x: number, y: number, up: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 20), material)
  mesh.position.set(...toThree(x, y, up))
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

function copies(geometry: THREE.BufferGeometry, material: THREE.Material, places: THREE.Matrix4[]): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, places.length)
  places.forEach((place, i) => mesh.setMatrixAt(i, place))
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

function wires(lines: [number, number, number][][], color: number): THREE.LineSegments {
  const points = lines.flatMap((line) => line.slice(1).flatMap((point, i) => [...toThree(...line[i]!), ...toThree(...point)]))
  const shape = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  return new THREE.LineSegments(shape, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.55 }))
}

function fence(): THREE.Object3D {
  const all = new THREE.Group()
  const mesh = (length: number) => new THREE.MeshStandardMaterial({
    map: drawn(128, (g, s) => {
      g.strokeStyle = '#b9c1c5'
      g.lineWidth = 5
      g.beginPath()
      g.moveTo(0, 0); g.lineTo(s, s); g.moveTo(s, 0); g.lineTo(0, s)
      g.stroke()
    }, [length * 3, FENCE_HEIGHT * 3]),
    transparent: true, side: THREE.DoubleSide, depthWrite: false, roughness: 0.5, metalness: 0.5,
  })
  const posts: THREE.Matrix4[] = []
  const barbed: [number, number, number][][] = []
  function run(x1: number, y1: number, x2: number, y2: number): void {
    const length = Math.hypot(x2 - x1, y2 - y1)
    const net = new THREE.Mesh(new THREE.PlaneGeometry(length, FENCE_HEIGHT - 0.4), mesh(length))
    net.position.set(...toThree((x1 + x2) / 2, (y1 + y2) / 2, (FENCE_HEIGHT - 0.4) / 2))
    if (x1 === x2) net.rotation.y = Math.PI / 2
    all.add(net)
    for (const up of [2.6, 2.82, 3.02]) barbed.push([[x1, y1, up], [x2, y2, up]])
    const count = Math.round(length / 4)
    for (let i = 0; i <= count; i++) {
      posts.push(new THREE.Matrix4().makeTranslation(...toThree(x1 + ((x2 - x1) * i) / count, y1 + ((y2 - y1) * i) / count, FENCE_HEIGHT / 2)))
    }
  }
  run(x_min, y_max, x_max, y_max)
  run(x_min, y_min, x_min, y_max)
  run(x_max, y_min, x_max, SERVICE_GATE.y - SERVICE_GATE.width / 2)
  run(x_max, SERVICE_GATE.y + SERVICE_GATE.width / 2, x_max, y_max)
  run(x_min, y_min, GATE.x - GATE.width / 2, y_min)
  run(GATE.x + GATE.width / 2, y_min, x_max, y_min)
  all.add(copies(new THREE.BoxGeometry(0.13, FENCE_HEIGHT + 0.15, 0.13), concrete, posts), wires(barbed, 0x7d8488))

  for (const side of [-1, 1]) {
    all.add(box([0.6, FENCE_HEIGHT + 0.6, 0.6], concrete, GATE.x + (side * GATE.width) / 2, y_min, (FENCE_HEIGHT + 0.6) / 2))
    all.add(box([0.6, FENCE_HEIGHT + 0.6, 0.6], concrete, x_max, SERVICE_GATE.y + (side * SERVICE_GATE.width) / 2, (FENCE_HEIGHT + 0.6) / 2))
  }
  // The main gate is shut: two leaves of steel bars.
  const bars: THREE.Matrix4[] = []
  for (let x = -GATE.width / 2 + 0.5; x <= GATE.width / 2 - 0.5; x += 0.3) bars.push(new THREE.Matrix4().makeTranslation(...toThree(GATE.x + x, y_min, 1.35)))
  const green = paint(0x2f5d50, { roughness: 0.5, metalness: 0.3 })
  all.add(copies(new THREE.BoxGeometry(0.05, 2.4, 0.05), green, bars))
  for (const up of [0.2, 1.35, 2.5]) all.add(box([GATE.width - 0.7, 0.1, 0.1], green, GATE.x, y_min, up))
  // The service gate stands open, swung outwards.
  for (const side of [-1, 1]) for (const up of [0.2, 1.35, 2.5]) all.add(box([4, 0.1, 0.1], green, x_max + 2.2, SERVICE_GATE.y + (side * SERVICE_GATE.width) / 2, up))
  return all
}

function hasRoomForPanel(x: number, y: number): boolean {
  const near = (zone: { x: number; y: number }, dx: number, dy: number) => Math.abs(x - zone.x) < dx && Math.abs(y - zone.y) < dy
  return !(
    Math.abs(x - GATE.x) < 11 || // main road
    near({ x: 0, y: 0 }, 20, 12) || // home pad
    near(zones.control_room, 17, 13) ||
    near(zones.cable_store, 19, 14) ||
    (x > 0 && x < zones.cable_store.x && Math.abs(y - STORE_ROAD) < 6) // road to the cable store
  )
}

/** One table of 18 solar modules: dark cells, thin silver lines, metal frames. */
function modules(): THREE.CanvasTexture {
  const random = seeded(13)
  return drawn(2048, (g, s) => {
    const [across, down] = [9, 2]
    const [w, h] = [s / across, s / down]
    g.fillStyle = '#9aa2a7'
    g.fillRect(0, 0, s, s)
    for (let i = 0; i < across; i++) for (let j = 0; j < down; j++) {
      const [x, y] = [i * w + 4, j * h + 8]
      const [mw, mh] = [w - 8, h - 16]
      g.fillStyle = '#5d6b7e' // the lines that show between the cells
      g.fillRect(x, y, mw, mh)
      const shift = random() * 5
      for (let cx = 0; cx < 6; cx++) for (let cy = 0; cy < 12; cy++) {
        g.fillStyle = `rgb(${9 + shift}, ${17 + shift + random() * 3}, ${38 + shift * 2 + random() * 5})`
        g.fillRect(x + 3 + (cx * (mw - 4)) / 6, y + 4 + (cy * (mh - 6)) / 12, (mw - 4) / 6 - 2.5, (mh - 6) / 12 - 4)
      }
    }
  })
}

function panels(): THREE.Object3D {
  const tables: THREE.Matrix4[] = []
  const front: THREE.Matrix4[] = []
  const back: THREE.Matrix4[] = []
  const beams: THREE.Matrix4[] = []
  const boxes: THREE.Matrix4[] = []
  const lean = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), PANEL.tilt) // towards the south
  const size = new THREE.Vector3(1, 1, 1)
  const rise = Math.tan(PANEL.tilt) * 1.4
  for (let y = y_min + 13; y <= y_max - 21; y += 8) {
    for (let x = x_min + 9; x <= x_max - 9; x += 11) {
      if (!hasRoomForPanel(x, y)) continue
      tables.push(new THREE.Matrix4().compose(new THREE.Vector3(...toThree(x, y, PANEL.height)), lean, size))
      for (const side of [-1.4, 1.4]) {
        const up = PANEL.height - 0.16 + (side > 0 ? rise : -rise)
        beams.push(new THREE.Matrix4().makeTranslation(...toThree(x, y + side, up)))
        for (const along of [-3.8, 0, 3.8]) {
          (side > 0 ? back : front).push(new THREE.Matrix4().makeTranslation(...toThree(x + along, y + side, up / 2)))
        }
      }
      if (tables.length % 9 === 4) boxes.push(new THREE.Matrix4().makeTranslation(...toThree(x + 3.4, y + 1.7, 1.1)))
    }
  }
  const shiny = paint(0xffffff, { map: modules(), roughness: 0.16, metalness: 0, envMapIntensity: 1.25 })
  const all = new THREE.Group()
  all.add(
    copies(new THREE.BoxGeometry(PANEL.width, 0.06, PANEL.depth), shiny, tables),
    copies(new THREE.BoxGeometry(0.09, PANEL.height - 0.16 - rise, 0.09), steel, front),
    copies(new THREE.BoxGeometry(0.09, PANEL.height - 0.16 + rise, 0.09), steel, back),
    copies(new THREE.BoxGeometry(PANEL.width - 0.4, 0.1, 0.07), steel, beams),
    copies(new THREE.BoxGeometry(0.8, 0.9, 0.3), paint(0xdfe2e0, { roughness: 0.5 }), boxes), // inverters
  )
  return all
}

function controlRoom(): THREE.Object3D {
  const { x, y } = zones.control_room
  const all = new THREE.Group()
  const wall = paint(0xffffff, { map: worn('#ddd3bd', 4), roughness: 0.95 })
  const trim = paint(0x7f8d92, { roughness: 0.6 })
  all.add(box([15, 0.3, 10], concrete, x, y, 0.15), box([13, 4, 8], wall, x, y, 2.1))
  all.add(box([13.5, 0.25, 8.5], concrete, x, y, 4.2)) // roof
  for (const side of [-1, 1]) {
    all.add(box([13.5, 0.6, 0.18], wall, x, y + side * 4.16, 4.6), box([0.18, 0.6, 8.5], wall, x + side * 6.66, y, 4.6))
  }
  const window = (across: number, side: number) => {
    const face = y + side * 4.02
    all.add(box([2.3, 1.5, 0.12], trim, x + across, face, 2.5), box([2.05, 1.25, 0.16], glass, x + across, face, 2.5))
    all.add(box([0.07, 1.25, 0.2], trim, x + across, face, 2.5), box([2.6, 0.1, 0.7], concrete, x + across, y + side * 4.3, 3.4))
  }
  for (const across of [-4, 0, 4]) window(across, -1)
  for (const across of [-3.5, 3.5]) window(across, 1)
  all.add(box([0.14, 2.3, 1.3], paint(0x36566b, { roughness: 0.5 }), x + 6.5, y, 1.45), box([1.4, 0.12, 2.2], concrete, x + 7.1, y, 2.9))
  all.add(box([1.2, 0.3, 1.8], concrete, x + 7.2, y, 0.15))
  // On the roof: water tank, air conditioning, mast.
  all.add(round(0.95, 1.7, dark, x - 4.4, y + 1.8, 5.3), round(0.4, 0.2, dark, x - 4.4, y + 1.8, 6.25))
  for (const across of [0.5, 2.6]) all.add(box([1.4, 0.95, 0.8], paint(0xe3e5e2), x + across, y + 1.5, 4.85), round(0.33, 0.04, dark, x + across, y + 1.5, 5.35))
  all.add(box([0.09, 5, 0.09], steel, x + 5.6, y - 3.3, 6.8), box([1.1, 0.06, 0.06], steel, x + 5.6, y - 3.3, 8.6))
  // The transformer beside it.
  const tank = paint(0x7c8a86, { roughness: 0.5, metalness: 0.2 })
  all.add(box([3.4, 0.25, 2.6], concrete, x - 9.6, y + 1, 0.12), box([1.9, 1.6, 1.2], tank, x - 9.6, y + 1, 1.1))
  for (let i = -3; i <= 3; i++) all.add(box([0.06, 1.2, 1.7], tank, x - 9.6 + i * 0.26, y + 1, 1))
  for (const i of [-0.55, 0, 0.55]) all.add(round(0.08, 0.6, paint(0x6b3a26, { roughness: 0.3 }), x - 9.6 + i, y + 1, 2.2))
  return all
}

function cableStore(): THREE.Object3D {
  const { x, y } = zones.cable_store
  const all = new THREE.Group()
  const ribs = drawn(64, (g, s) => {
    const wave = g.createLinearGradient(0, 0, s, 0)
    for (const [at, light] of [[0, 0], [0.2, 0], [0.32, 1], [0.7, 1], [0.82, 0], [1, 0]] as const) wave.addColorStop(at, light ? '#fff' : '#000')
    g.fillStyle = wave
    g.fillRect(0, 0, s, s)
  }, [36, 1])
  function container(color: string, seed: number, dx: number, dy: number): void {
    const side = paint(0xffffff, { map: worn(color, seed), bumpMap: ribs, bumpScale: 5, roughness: 0.6, metalness: 0.15 })
    all.add(box([12, 2.6, 2.5], side, x + dx, y + dy, 1.5))
    for (const end of [-1, 1]) for (const edge of [-1, 1]) all.add(box([0.16, 2.75, 0.16], dark, x + dx + end * 5.95, y + dy + edge * 1.2, 1.5))
    for (const edge of [-0.8, -0.3, 0.3, 0.8]) all.add(box([0.05, 2.3, 0.05], steel, x + dx - 6.04, y + dy + edge, 1.5))
  }
  container('#35695c', 8, 0, 4)
  container('#93492f', 9, 1, 8)

  const wood = paint(0xffffff, { map: drawn(256, (g, s) => {
    const random = seeded(6)
    for (let i = 0; i < 8; i++) {
      g.fillStyle = `hsl(33, ${28 + random() * 14}%, ${42 + random() * 16}%)`
      g.fillRect((i * s) / 8, 0, s / 8 - 2, s)
    }
  }) })
  const wound = paint(0xffffff, { roughness: 0.5, map: drawn(64, (g, s) => {
    for (let i = 0; i < 8; i++) {
      const line = g.createLinearGradient(0, (i * s) / 8, 0, ((i + 1) * s) / 8)
      for (const [at, light] of [[0, 8], [0.5, 62], [1, 8]] as const) line.addColorStop(at, `rgb(${light}, ${light}, ${light + 3})`)
      g.fillStyle = line
      g.fillRect(0, (i * s) / 8, s, s / 8 + 1)
    }
  }, [1, 2]) })
  for (const [dx, dy, turn] of [[-4, -1, 0.1], [-1, -1.5, -0.15], [2, -1, 0.05], [5, -1.4, 0.5]] as const) {
    const drum = new THREE.Group()
    for (const side of [-0.55, 0.55]) {
      const disc = round(1, 0.1, wood, 0, 0, side)
      drum.add(disc, round(0.16, 0.13, dark, 0, 0, side))
    }
    drum.add(round(0.72, 1, wound, 0, 0, 0))
    drum.rotation.set(0, turn, Math.PI / 2)
    drum.position.set(...toThree(x + dx, y + dy, 1))
    all.add(drum)
  }
  for (const [dx, dy, up] of [[8.5, 3, 0.3], [8.5, 3, 0.65], [8.6, 5.2, 0.3]] as const) all.add(box([1.8, 0.25, 1.3], wood, x + dx, y + dy, up)) // pallets
  return all
}

function homePad(): THREE.Object3D {
  const letter = drawn(512, (g, s) => {
    g.fillStyle = '#6d7275'
    g.fillRect(0, 0, s, s)
    const random = seeded(17)
    for (let i = 0; i < 4000; i++) {
      g.fillStyle = `rgba(${random() < 0.5 ? '0,0,0' : '255,255,255'}, ${random() * 0.1})`
      g.fillRect(random() * s, random() * s, 3, 3)
    }
    g.strokeStyle = g.fillStyle = '#eeeae0'
    g.lineWidth = 16
    g.beginPath()
    g.arc(s / 2, s / 2, s * 0.4, 0, 7)
    g.stroke()
    g.font = 'bold 250px system-ui'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText('H', s / 2, s / 2 + 14)
  })
  const side = concrete
  const pad = new THREE.Mesh(new THREE.BoxGeometry(8, 0.16, 8), [side, side, paint(0xffffff, { map: letter }), side, side, side])
  pad.position.y = 0.08
  pad.receiveShadow = true
  return pad
}

function lamps(): THREE.Object3D {
  const places: [number, number][] = [
    [GATE.x - 8, y_min + 3], [GATE.x + 8, y_min + 3],
    [zones.control_room.x + 10, zones.control_room.y - 7], [zones.cable_store.x - 9, zones.cable_store.y - 3], [8, 8],
  ]
  for (let x = x_min + 20; x < x_max; x += 40) places.push([x, y_max - 3])
  const at = (dx: number, up: number) => places.map(([x, y]) => new THREE.Matrix4().makeTranslation(...toThree(x + dx, y, up)))
  const all = new THREE.Group()
  all.add(
    copies(new THREE.CylinderGeometry(0.06, 0.1, 6, 8), steel, at(0, 3)),
    copies(new THREE.BoxGeometry(1.2, 0.07, 0.07), steel, at(0.5, 6)),
    copies(new THREE.BoxGeometry(0.7, 0.1, 0.3), paint(0xe4e6e4, { roughness: 0.4 }), at(1.1, 5.96)),
    copies(new THREE.BoxGeometry(0.4, 0.4, 0.4), concrete, at(0, 0.2)),
  )
  return all
}

/** A power line outside the north fence, carrying the power away. */
function powerLine(): THREE.Object3D {
  const all = new THREE.Group()
  const y = y_max + 22
  const xs = Array.from({ length: 15 }, (_, i) => -420 + i * 60)
  const at = (up: number) => xs.map((x) => new THREE.Matrix4().makeTranslation(...toThree(x, y, up)))
  all.add(copies(new THREE.CylinderGeometry(0.12, 0.2, 10, 8), concrete, at(5)), copies(new THREE.BoxGeometry(0.12, 0.12, 2.6), steel, at(9.4)))
  const lines = [-1.2, 0, 1.2].map((side) => xs.slice(1).flatMap((x) => Array.from({ length: 9 }, (_, i): [number, number, number] => {
    const share = i / 8
    return [x - 60 + share * 60, y + side, 9.6 - Math.sin(share * Math.PI) * 1.3]
  })))
  all.add(wires(lines, 0x3a3f42))
  return all
}

/** Adds the site to the scene. Returns a function that marks which zone the drone is at. */
export function buildSite(scene: THREE.Scene): (zone: string | null) => void {
  const isFree = (x: number, y: number) =>
    !(Math.abs(x - GATE.x) < 9 && y < 0) && !(Math.abs(y - SERVICE_GATE.y) < 9 && x > 0) && Math.abs(y - (y_max + 22)) > 6
  scene.add(ground(), fence(), panels(), controlRoom(), cableStore(), homePad(), lamps(), powerLine(), buildPlants(isFree, { x: x_max, y: y_max }))
  // The site never moves, so work out where everything is only once.
  scene.traverse((thing) => {
    thing.updateMatrix()
    thing.matrixAutoUpdate = thing instanceof THREE.Light
  })
  const labels = new Map<string, HTMLElement>()
  for (const [name, zone] of Object.entries(zones)) {
    const text = document.createElement('div')
    text.className = 'zone'
    text.textContent = zone.spoken_name
    const label = new CSS2DObject(text)
    label.position.set(...toThree(zone.x, zone.y, 7))
    scene.add(label)
    labels.set(name, text)
  }
  return (zone) => labels.forEach((text, name) => text.classList.toggle('here', name === zone))
}

const ground = () => buildGround(ROADS)

export function zoneName(zone: string | null): string {
  return zone === null ? 'Between zones' : (zones as Record<string, { spoken_name: string }>)[zone]?.spoken_name ?? zone
}
