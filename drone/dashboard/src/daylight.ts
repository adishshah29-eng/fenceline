// A clear morning: the sky, the sun, and the light and reflections that come from them.
import * as THREE from 'three'
import { cloudy } from './textures'

/** Direction to the sun: south-east and fairly high, so it shines on the front of the panels. */
const SUN = new THREE.Vector3(0.62, 0.72, 0.5).normalize()
/** Everything far away fades into this, like dust in the air. */
const HAZE = new THREE.Color(0.47, 0.63, 0.82)
const FAR = 2400

const half = (from: number, material: THREE.Material) =>
  new THREE.Mesh(new THREE.SphereGeometry(FAR, 48, 24, 0, Math.PI * 2, from, Math.PI / 2), material)

/** The sky is drawn once into a picture. Working out clouds on every frame would be slow. */
function skyPicture(renderer: THREE.WebGLRenderer): THREE.Texture {
  const target = new THREE.WebGLRenderTarget(4096, 1024, { type: THREE.HalfFloatType })
  const painter = new THREE.ShaderMaterial({
    uniforms: { sun: { value: SUN }, haze: { value: HAZE }, noise: { value: cloudy(512, 31, 4, 7) } },
    vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec2 at;
      uniform vec3 sun, haze;
      uniform sampler2D noise;
      void main() {
        float turn = at.x * 6.2831853, down = (1.0 - at.y) * 1.5707963;
        vec3 look = vec3(-cos(turn) * sin(down), cos(down), sin(turn) * sin(down));
        vec3 color = mix(haze, vec3(0.035, 0.14, 0.5), pow(smoothstep(0.0, 0.7, look.y), 0.55));
        float towards = max(dot(look, sun), 0.0);
        color += vec3(1.0, 0.85, 0.6) * (pow(towards, 10.0) * 0.12 + pow(towards, 350.0) * 0.8);
        // Clouds lie on a flat layer, so they shrink towards the horizon.
        vec2 place = look.xz / (look.y + 0.16) * 1.9;
        float thick = texture2D(noise, place * 0.045).r * 0.7 + texture2D(noise, place * 0.17 + 0.3).r * 0.3;
        float cloud = smoothstep(0.52, 0.66, thick) * smoothstep(0.03, 0.16, look.y);
        float lit = texture2D(noise, place * 0.045 + sun.xz * 0.012).r;
        vec3 white = mix(vec3(1.0, 0.98, 0.95), vec3(0.6, 0.67, 0.76), smoothstep(0.5, 0.75, lit));
        color = mix(color, white, cloud * 0.88);
        color = mix(color, vec3(4.0, 3.7, 3.1), smoothstep(0.99985, 0.99993, towards));
        gl_FragColor = vec4(color, 1.0);
      }`,
  })
  const page = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), painter)
  renderer.setRenderTarget(target)
  renderer.render(page, new THREE.Camera())
  renderer.setRenderTarget(null)
  return target.texture
}

export function addDaylight(scene: THREE.Scene, renderer: THREE.WebGLRenderer): void {
  const picture = skyPicture(renderer)
  const plain = { side: THREE.BackSide, fog: false, depthWrite: false }
  const sky = half(0, new THREE.MeshBasicMaterial({ ...plain, map: picture }))
  scene.add(sky, half(Math.PI / 2, new THREE.MeshBasicMaterial({ ...plain, color: HAZE })))
  scene.fog = new THREE.Fog(HAZE, 200, 2600)

  // What shiny things reflect, and the soft light in the shade: blue from above, green-brown from below.
  const around = new THREE.Scene()
  // A little warmer than the sky itself, or everything in the shade turns blue.
  const soft = half(0, new THREE.MeshBasicMaterial({ ...plain, map: picture, color: new THREE.Color(1.1, 0.88, 0.7) }))
  around.add(soft, half(Math.PI / 2, new THREE.MeshBasicMaterial({ ...plain, color: 0x6d6a4c })))
  const maker = new THREE.PMREMGenerator(renderer)
  scene.environment = maker.fromScene(around, 0, 1, FAR * 2).texture
  scene.environmentIntensity = 0.65
  maker.dispose()

  const light = new THREE.DirectionalLight(0xfff0d8, 3.6)
  light.position.copy(SUN).multiplyScalar(220)
  light.castShadow = true
  light.shadow.mapSize.set(3072, 3072)
  light.shadow.bias = -0.0004
  light.shadow.normalBias = 0.12
  Object.assign(light.shadow.camera, { left: -128, right: 128, top: 105, bottom: -105, near: 20, far: 420 })
  scene.add(light)
}
