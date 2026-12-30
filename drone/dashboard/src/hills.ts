// Low hills far away, so the ground doesn't end in a straight line.
import * as THREE from 'three'
import { cloudy } from './textures'

export function hills(): THREE.Object3D {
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
