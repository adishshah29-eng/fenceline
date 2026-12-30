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
