// Trees and bushes around the site, and hills far away. All outside the fence, so nothing blocks the drone.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { toThree } from './convert'
import { cloudy, drawn, seeded } from './textures'

const TREES = 330
const BUSHES = 420

/** A cluster of leaves. `mask` gives white leaves on black, which says where to see through. */
function leaves(mask: boolean): THREE.CanvasTexture {
  const random = seeded(3)
  const picture = drawn(256, (g, s) => {
    g.fillStyle = mask ? '#000' : '#475430'
    g.fillRect(0, 0, s, s)
    for (let i = 0; i < 330; i++) {
      const [turn, far] = [random() * 6.3, Math.sqrt(random()) * s * 0.42]
      const shade = random()
      g.fillStyle = mask ? '#fff' : `hsl(${70 + shade * 22}, ${26 + shade * 12}%, ${19 + shade * 24}%)`
      g.beginPath()
      g.ellipse(s / 2 + Math.cos(turn) * far, s / 2 + Math.sin(turn) * far, 13, 5.5, random() * 6.3, 0, 7)
      g.fill()
    }
  })
  if (mask) picture.colorSpace = THREE.NoColorSpace
  return picture
}

/** Many flat pieces with leaves on them, spread over a round crown. */
function crown(pieces: number, seed: number): THREE.BufferGeometry {
  const random = seeded(seed)
  const parts: THREE.BufferGeometry[] = []
  for (let i = 0; i < pieces; i++) {
    const up = random() * 1.7 - 0.7
    const turn = random() * 6.3
    const flat = Math.sqrt(Math.max(0, 1 - up * up))
    const out = new THREE.Vector3(Math.cos(turn) * flat, up, Math.sin(turn) * flat)
    const far = 0.55 + random() * 0.4
    const piece = new THREE.PlaneGeometry(1, 1)
    piece.rotateX(random() * 3).rotateY(random() * 6.3).translate(out.x * far, out.y * far * 0.85, out.z * far)
    // Light it like a round crown, not like separate flat cards.
    const normals = piece.getAttribute('normal')
    const soft = out.clone().add(new THREE.Vector3(0, 0.45, 0)).normalize()
    for (let n = 0; n < normals.count; n++) normals.setXYZ(n, soft.x, soft.y, soft.z)
    parts.push(piece)
  }
  return mergeGeometries(parts)
}

export function buildPlants(isFree: (x: number, y: number) => boolean, edge: { x: number; y: number }): THREE.Object3D {
  const random = seeded(23)
  const trees: { x: number; y: number; size: number }[] = []
  const bushes: { x: number; y: number; size: number }[] = []
  while (trees.length < TREES || bushes.length < BUSHES) {
    const [turn, far] = [random() * 6.3, 85 + random() ** 1.6 * 480]
    const [x, y] = [Math.cos(turn) * far * 1.25, Math.sin(turn) * far]
    if ((Math.abs(x) < edge.x + 9 && Math.abs(y) < edge.y + 9) || !isFree(x, y)) continue
    if (trees.length < TREES) trees.push({ x, y, size: 2.6 + random() * 2.6 })
    else bushes.push({ x, y, size: 0.7 + random() * 1.1 })
  }

  const foliage = new THREE.MeshStandardMaterial({
    map: leaves(false), alphaMap: leaves(true), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.9, envMapIntensity: 0.7,
  })
  // The leaves are lit like one round crown. Without this, the back of every flat piece would turn dark.
  foliage.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>',
      THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''))
  }
  const bark = new THREE.MeshStandardMaterial({ color: 0x5b4a38, roughness: 1 })
  const place = new THREE.Object3D()
  const tint = new THREE.Color()

  function grow(shape: THREE.BufferGeometry, spots: typeof trees, lift: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(shape, foliage, spots.length)
    spots.forEach(({ x, y, size }, i) => {
      place.position.set(...toThree(x, y, size * lift))
      place.rotation.set(0, i * 2.4, 0)
      place.scale.set(size, size * (0.85 + (i % 5) * 0.08), size)
      place.updateMatrix()
      mesh.setMatrixAt(i, place.matrix)
      mesh.setColorAt(i, tint.setHSL(0.17 + (i % 7) * 0.012, 0.35, 0.72 + (i % 4) * 0.07))
    })
    mesh.castShadow = true
    return mesh
  }

  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.11, 1.5, 7), bark, trees.length)
  trees.forEach(({ x, y, size }, i) => {
    place.position.set(...toThree(x, y, size * 0.75))
    place.rotation.set(0, 0, 0)
    place.scale.setScalar(size)
    place.updateMatrix()
    trunks.setMatrixAt(i, place.matrix)
  })
  trunks.castShadow = true

  const all = new THREE.Group()
  all.add(grow(crown(70, 11), trees, 1.75), grow(crown(26, 12), bushes, 0.45), trunks, hills())
  return all
}

function hills(): THREE.Object3D {
  const noise = cloudy(256, 41, 8, 5)
  const height = (turn: number) => {
    const data = noise.image.data as Uint8Array
    const at = (row: number) => data[(row * 256 + (Math.round((turn / 6.2831853) * 256) % 256)) * 4]! / 255
    return Math.max(0, at(40) * 1.3 + at(90) * 0.9 - 0.75)
  }
  const points: number[] = []
  const faces: number[] = []
  const rings = [[1150, 0], [1320, 0.45], [1480, 1], [1700, 0.6]] as const
  const around = 256
  for (let i = 0; i <= around; i++) for (const [far, rise] of rings) {
    const turn = ((i % around) / around) * 6.2831853
    points.push(Math.cos(turn) * far, -2 + height(turn) * rise * 125, Math.sin(turn) * far)
  }
  for (let i = 0; i < around; i++) for (let r = 0; r < rings.length - 1; r++) {
    const [a, b] = [i * rings.length + r, (i + 1) * rings.length + r]
    faces.push(a, a + 1, b, b, a + 1, b + 1)
  }
  const shape = new THREE.BufferGeometry()
  shape.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  shape.setIndex(faces)
  shape.computeVertexNormals()
  return new THREE.Mesh(shape, new THREE.MeshStandardMaterial({ color: 0x4f5c38, roughness: 1, side: THREE.DoubleSide }))
}
