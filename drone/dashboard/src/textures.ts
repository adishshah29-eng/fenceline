// Pictures drawn in code, so there is nothing to download.
import * as THREE from 'three'

export function drawn(size: number, draw: (g: CanvasRenderingContext2D, size: number) => void, repeat?: [number, number]): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  draw(canvas.getContext('2d')!, size)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  if (repeat) {
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping
    texture.repeat.set(...repeat)
  }
  return texture
}

/** The same "random" numbers every time, so the site always looks the same. */
export function seeded(seed: number): () => number {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
}

/** Soft, cloud-like noise from 0 to 1 that repeats without a seam. */
export function cloudy(size: number, seed: number, first = 4, layers = 5): THREE.DataTexture {
  const random = seeded(seed)
  const values = new Float32Array(size * size)
  let total = 0
  for (let layer = 0; layer < layers; layer++) {
    const cells = first * 2 ** layer
    const weight = 0.55 ** layer
    total += weight
    const grid = Float32Array.from({ length: cells * cells }, random)
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const [gx, gy] = [(x / size) * cells, (y / size) * cells]
      const [x0, y0] = [Math.floor(gx), Math.floor(gy)]
      const smooth = (t: number) => t * t * (3 - 2 * t)
      const [fx, fy] = [smooth(gx - x0), smooth(gy - y0)]
      const at = (cx: number, cy: number) => grid[(cy % cells) * cells + (cx % cells)]!
      const top = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx
      const bottom = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx
      values[y * size + x]! += (top * (1 - fy) + bottom * fy) * weight
    }
  }
  const bytes = new Uint8Array(size * size * 4)
  values.forEach((value, i) => bytes.fill((value / total) * 255, i * 4, i * 4 + 4))
  const texture = new THREE.DataTexture(bytes, size, size)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}
