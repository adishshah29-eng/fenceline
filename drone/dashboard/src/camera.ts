// The picture from the drone's own camera, in a small window. It is drawn from the 3D scene, not real video.
// It has the same 90 degree view as api/world/camera.py, which decides what the voice agent is told.
import * as THREE from 'three'

const VIEW_ANGLE = 90 // degrees, from left to right
const SHAPE = 16 / 9
const DRAW_EVERY = 3 // frames. The big picture stays smooth this way

/** The camera sees 90 degrees from left to right. This gives the angle from top to bottom for a picture of any shape. */
export const heightAngle = (shape: number) => (2 * Math.atan(Math.tan((VIEW_ANGLE * Math.PI) / 360) / shape) * 180) / Math.PI

/** Point a camera like the one on the drone: straight ahead and halfway down. */
export function aim(camera: THREE.Camera, place: THREE.Vector3, facing: number): void {
  camera.position.copy(place)
  camera.rotation.set(-Math.PI / 4, facing, 0, 'YXZ')
}

export class DroneCamera {
  private lens = new THREE.PerspectiveCamera(heightAngle(SHAPE), SHAPE, 0.5, 4000)
  private picture = new THREE.WebGLRenderTarget(640, 360, { type: THREE.HalfFloatType, samples: 4 })
  private screen = new THREE.Scene()
  private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private frames = 0

  /** `box` is the empty element on the page where the picture goes. `hidden` is what the camera is attached to. */
  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private box: HTMLElement, private hidden: THREE.Object3D[]) {
    this.screen.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: this.picture.texture })))
  }

  /** Call after the big picture is drawn. */
  draw(place: THREE.Vector3, facing: number): void {
    const { renderer } = this
    const at = this.box.getBoundingClientRect()
    if (!at.width) return // not on the page
    if (this.frames++ % DRAW_EVERY === 0) {
      aim(this.lens, place, facing)
      const shown = this.hidden.map((thing) => thing.visible)
      this.hidden.forEach((thing) => { thing.visible = false })
      renderer.setRenderTarget(this.picture)
      renderer.render(this.scene, this.lens)
      renderer.setRenderTarget(null)
      this.hidden.forEach((thing, i) => { thing.visible = shown[i]! })
    }
    const all = renderer.domElement.getBoundingClientRect()
    renderer.autoClear = false
    renderer.setScissorTest(true)
    const from = [at.left - all.left, all.bottom - at.bottom, at.width, at.height] as const
    renderer.setViewport(...from)
    renderer.setScissor(...from)
    renderer.render(this.screen, this.flat)
    renderer.setScissorTest(false)
    renderer.setViewport(0, 0, all.width, all.height)
    renderer.autoClear = true
  }
}
