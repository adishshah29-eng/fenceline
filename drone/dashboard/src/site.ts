// The solar farm: ground, fence, panels, buildings and lamps. Positions come from shared/zones.json.
import * as THREE from 'three'
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js'
import map from '../../../shared/zones.json'
import { toThree } from './convert'
import { drawn, seeded } from './textures'

const { x_min, x_max, y_min, y_max } = map.boundary
const { zones } = map
const GATE = { x: zones.main_gate.x, width: 10 }
const FENCE_HEIGHT = 3
const PANEL = { width: 10, depth: 4.4, height: 1.9, tilt: 0.38 }

const paint = (color: number, more: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...more })
const glow = (color: number) => new THREE.MeshBasicMaterial({ color })

function box(size: [number, number, number], material: THREE.Material, x: number, y: number, up: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material)
  mesh.position.set(...toThree(x, y, up))
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

/** Something flat on the ground. */
function flat(width: number, length: number, material: THREE.Material, x: number, y: number, up: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, length), material)
  mesh.rotation.x = -Math.PI / 2
  mesh.position.set(...toThree(x, y, up))
  mesh.receiveShadow = true
  return mesh
}

function copies(geometry: THREE.BufferGeometry, material: THREE.Material, places: THREE.Matrix4[]): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, places.length)
  places.forEach((place, i) => mesh.setMatrixAt(i, place))
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

function ground(): THREE.Object3D {
  const random = seeded(7)
  const grass = drawn(512, (g, s) => {
    g.fillStyle = '#4c5a3c'
    g.fillRect(0, 0, s, s)
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = ['#55643f', '#445237', '#5d6847'][Math.floor(random() * 3)]!
      g.fillRect(random() * s, random() * s, 2 + random() * 3, 2 + random() * 3)
    }
  }, [60, 60])
  const all = new THREE.Group()
  all.add(flat(1600, 1600, paint(0xffffff, { map: grass, roughness: 1 }), 0, 0, 0))
  const gravel = paint(0x8b8577, { roughness: 1 })
  const top = y_max - 14
  all.add(flat(7, top - y_min + 120, gravel, GATE.x, (top + y_min - 120) / 2, 0.03)) // in through the gate and north
  all.add(flat(zones.cable_store.x, 6, gravel, zones.cable_store.x / 2, zones.cable_store.y - 8, 0.04))
  all.add(flat(x_max - x_min - 12, 6, gravel, 0, top, 0.05)) // along the north fence
  return all
}

function fence(): THREE.Object3D {
  const all = new THREE.Group()
  const wire = (length: number) => new THREE.MeshStandardMaterial({
    map: drawn(64, (g, s) => {
      g.strokeStyle = '#c3cdd4'
      g.lineWidth = 3
      g.beginPath()
      g.moveTo(0, 0); g.lineTo(s, s); g.moveTo(s, 0); g.lineTo(0, s)
      g.stroke()
    }, [length * 1.6, FENCE_HEIGHT * 1.6]),
    transparent: true, side: THREE.DoubleSide, depthWrite: false,
  })
  const posts: THREE.Matrix4[] = []
  function run(x1: number, y1: number, x2: number, y2: number): void {
    const length = Math.hypot(x2 - x1, y2 - y1)
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(length, FENCE_HEIGHT), wire(length))
    mesh.position.set(...toThree((x1 + x2) / 2, (y1 + y2) / 2, FENCE_HEIGHT / 2))
    if (x1 === x2) mesh.rotation.y = Math.PI / 2
    all.add(mesh)
    const count = Math.round(length / 5)
    for (let i = 0; i <= count; i++) {
      posts.push(new THREE.Matrix4().makeTranslation(...toThree(x1 + ((x2 - x1) * i) / count, y1 + ((y2 - y1) * i) / count, FENCE_HEIGHT / 2)))
    }
  }
  run(x_min, y_max, x_max, y_max)
  run(x_min, y_min, x_min, y_max)
  run(x_max, y_min, x_max, y_max)
  run(x_min, y_min, GATE.x - GATE.width / 2, y_min)
  run(GATE.x + GATE.width / 2, y_min, x_max, y_min)
  all.add(copies(new THREE.CylinderGeometry(0.07, 0.07, FENCE_HEIGHT + 0.3), paint(0x9aa5ad), posts))

  const yellow = paint(0xd9a520)
  for (const side of [-1, 1]) all.add(box([0.5, FENCE_HEIGHT + 0.8, 0.5], yellow, GATE.x + (side * GATE.width) / 2, y_min, (FENCE_HEIGHT + 0.8) / 2))
  for (const up of [0.5, 1.4, 2.3]) all.add(box([GATE.width, 0.12, 0.12], yellow, GATE.x, y_min, up))
  return all
}

function hasRoomForPanel(x: number, y: number): boolean {
  const near = (zone: { x: number; y: number }, dx: number, dy: number) => Math.abs(x - zone.x) < dx && Math.abs(y - zone.y) < dy
  return !(
    Math.abs(x - GATE.x) < 11 || // main road
    near({ x: 0, y: 0 }, 20, 12) || // home pad
    near(zones.control_room, 17, 13) ||
    near(zones.cable_store, 19, 14) ||
    (x > 0 && x < zones.cable_store.x && Math.abs(y - (zones.cable_store.y - 8)) < 6) // road to the cable store
  )
}

function panels(): THREE.Object3D {
  const cells = drawn(256, (g, s) => {
    g.fillStyle = '#16294d'
    g.fillRect(0, 0, s, s)
    g.strokeStyle = '#5f7aa8'
    g.lineWidth = 2
    for (let i = 0; i <= 8; i++) {
      const at = (i * s) / 8
      g.beginPath()
      g.moveTo(at, 0); g.lineTo(at, s); g.moveTo(0, at); g.lineTo(s, at)
      g.stroke()
    }
  })
  const tables: THREE.Matrix4[] = []
  const legs: THREE.Matrix4[] = []
  const lean = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), PANEL.tilt) // towards the south
  const size = new THREE.Vector3(1, 1, 1)
  for (let y = y_min + 13; y <= y_max - 21; y += 8) {
    for (let x = x_min + 9; x <= x_max - 9; x += 11) {
      if (!hasRoomForPanel(x, y)) continue
      tables.push(new THREE.Matrix4().compose(new THREE.Vector3(...toThree(x, y, PANEL.height)), lean, size))
      for (const side of [-3.5, 3.5]) legs.push(new THREE.Matrix4().makeTranslation(...toThree(x + side, y, PANEL.height / 2)))
    }
  }
  const all = new THREE.Group()
  all.add(copies(new THREE.BoxGeometry(PANEL.width, 0.1, PANEL.depth), paint(0xffffff, { map: cells, roughness: 0.3, metalness: 0.35 }), tables))
  all.add(copies(new THREE.BoxGeometry(0.15, PANEL.height, 0.15), paint(0x8b969e), legs))
  return all
}

function buildings(): THREE.Object3D {
  const all = new THREE.Group()
  const { control_room: room, cable_store: store } = zones
  all.add(box([13, 4, 8], paint(0xc9c4b8), room.x, room.y, 2))
  all.add(box([14, 0.4, 9], paint(0x55606a), room.x, room.y, 4.2))
  for (const x of [-4, 0, 4]) all.add(box([2.4, 1.4, 0.1], glow(0xffd990), room.x + x, room.y - 4.03, 2.3))
  all.add(box([0.1, 2.3, 1.3], paint(0x3b4a57), room.x + 6.53, room.y, 1.15))

  all.add(box([12, 2.7, 2.6], paint(0x2f6b5a), store.x, store.y + 4, 1.35))
  all.add(box([12, 2.7, 2.6], paint(0x9a4b2c), store.x + 1, store.y + 8, 1.35))
  const wood = paint(0x9b7a4c)
  const cable = paint(0x1c1f22)
  for (const [dx, dy] of [[-4, -1], [-1, -1.5], [2, -1], [5, -1.4]] as const) {
    const drum = new THREE.Group()
    for (const side of [-0.55, 0.55]) {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.12, 24), wood)
      disc.position.y = side
      drum.add(disc)
    }
    drum.add(new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 1, 24), cable))
    drum.rotation.z = Math.PI / 2
    drum.position.set(...toThree(store.x + dx, store.y + dy, 1))
    drum.traverse((part) => { part.castShadow = true })
    all.add(drum)
  }
  return all
}

function homePad(): THREE.Object3D {
  const letter = drawn(256, (g, s) => {
    g.fillStyle = '#39424a'
    g.fillRect(0, 0, s, s)
    g.strokeStyle = g.fillStyle = '#f2f2f2'
    g.lineWidth = 10
    g.strokeRect(12, 12, s - 24, s - 24)
    g.font = 'bold 150px system-ui'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText('H', s / 2, s / 2 + 8)
  })
  return flat(8, 8, paint(0xffffff, { map: letter }), 0, 0, 0.08)
}

/** Lamps are drawn, not real lights: a glowing head and a bright patch on the ground. Real ones would be slow. */
function lamps(): THREE.Object3D {
  const pool = new THREE.MeshBasicMaterial({
    map: drawn(128, (g, s) => {
      const light = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2)
      light.addColorStop(0, 'rgba(255, 214, 140, 0.6)')
      light.addColorStop(1, 'rgba(255, 214, 140, 0)')
      g.fillStyle = light
      g.fillRect(0, 0, s, s)
    }),
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  })
  const places: [number, number][] = [
    [GATE.x - 8, y_min + 3], [GATE.x + 8, y_min + 3],
    [zones.control_room.x + 10, zones.control_room.y - 7], [zones.cable_store.x - 9, zones.cable_store.y - 3], [8, 8],
  ]
  for (let x = x_min + 20; x < x_max; x += 40) places.push([x, y_max - 3])
  const all = new THREE.Group()
  const pole = paint(0x7c878f)
  const head = glow(0xffe2ac)
  for (const [x, y] of places) {
    all.add(box([0.16, 6, 0.16], pole, x, y, 3), box([0.9, 0.2, 0.5], head, x, y, 6), flat(20, 20, pool, x, y, 0.12))
  }
  return all
}

/** Adds the site to the scene. Returns a function that marks which zone the drone is at. */
export function buildSite(scene: THREE.Scene): (zone: string | null) => void {
  scene.add(ground(), fence(), panels(), buildings(), homePad(), lamps())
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

export function zoneName(zone: string | null): string {
  return zone === null ? 'Between zones' : (zones as Record<string, { spoken_name: string }>)[zone]?.spoken_name ?? zone
}
