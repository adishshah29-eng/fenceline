// The ground: dry grass, bare soil, and gravel roads with wheel tracks. One surface, mixed for every pixel,
// so there are no hard edges and no pattern that you can see repeating.
import * as THREE from 'three'
import { cloudy, drawn, seeded } from './textures'

/** A road or a bare yard: a line from (x1, y1) to (x2, y2), in site metres, and half its width. */
export interface Road { from: [number, number]; to: [number, number]; half: number; tracks: boolean }

function grass(): THREE.Texture {
  const random = seeded(7)
  return drawn(1024, (g, s) => {
    g.fillStyle = '#808080'
    g.fillRect(0, 0, s, s)
    for (let i = 0; i < 42000; i++) {
      const grey = 70 + random() * 130
      g.strokeStyle = `rgb(${grey}, ${grey}, ${grey * 0.92})`
      g.lineWidth = 1 + random() * 1.6
      const [x, y, turn, long] = [random() * s, random() * s, random() * 6.3, 4 + random() * 11]
      g.beginPath()
      g.moveTo(x, y)
      g.lineTo(x + Math.cos(turn) * long, y + Math.sin(turn) * long)
      g.stroke()
    }
  }, [1, 1])
}

function gravel(): THREE.Texture {
  const random = seeded(19)
  return drawn(512, (g, s) => {
    g.fillStyle = '#857c6d'
    g.fillRect(0, 0, s, s)
    for (let i = 0; i < 11000; i++) {
      const light = 85 + random() * 105
      g.fillStyle = `rgb(${light * 1.04}, ${light * 0.97}, ${light * 0.86})`
      g.beginPath()
      g.ellipse(random() * s, random() * s, 1 + random() * 3, 1 + random() * 2, random() * 3, 0, 7)
      g.fill()
    }
  }, [1, 1])
}

export function buildGround(roads: Road[]): THREE.Object3D {
  const material = new THREE.MeshStandardMaterial({ map: grass(), roughness: 1, envMapIntensity: 0.6 })
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      gravel: { value: gravel() },
      patches: { value: cloudy(512, 5) },
      roads: { value: roads.map(({ from, to }) => new THREE.Vector4(...from, ...to)) },
      kinds: { value: roads.map(({ half, tracks }) => new THREE.Vector2(half, tracks ? 1 : 0)) },
    })
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 site;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nsite = position.xy;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying vec2 site;
        uniform sampler2D gravel, patches;
        uniform vec4 roads[${roads.length}];
        uniform vec2 kinds[${roads.length}];`)
      .replace('#include <map_fragment>', /* glsl */ `
        float big = texture2D(patches, site / 420.0).r;
        float middle = texture2D(patches, site.yx / 75.0).r;
        float small = texture2D(patches, site / 11.0).r;
        float blades = texture2D(map, site / 5.0).r * 0.65 + texture2D(map, site.yx / 23.0).r * 0.35;
        vec3 stones = texture2D(gravel, site / 3.5).rgb * 0.6 + texture2D(gravel, site.yx / 13.0).rgb * 0.4;

        vec3 lush = vec3(0.105, 0.15, 0.04), dry = vec3(0.31, 0.27, 0.125), soil = vec3(0.33, 0.235, 0.145);
        vec3 land = mix(lush, dry, smoothstep(0.36, 0.64, big * 0.55 + middle * 0.45));
        land *= 0.45 + blades * 1.9;
        float bare = smoothstep(0.55, 0.72, middle * 0.6 + small * 0.4);
        land = mix(land, soil * (0.7 + small * 0.6), bare * 0.7);

        for (int i = 0; i < ${roads.length}; i++) {
          vec2 start = roads[i].xy, along = roads[i].zw - start;
          float share = clamp(dot(site - start, along) / max(dot(along, along), 0.001), 0.0, 1.0);
          float away = length(site - start - along * share);
          float edge = away + (small - 0.5) * 2.2 + (middle - 0.5) * 1.6;
          float on = 1.0 - smoothstep(kinds[i].x - 0.7, kinds[i].x + 0.5, edge);
          vec3 surface = stones * (0.72 + middle * 0.5);
          float wheels = kinds[i].y * (1.0 - smoothstep(0.25, 0.6, abs(away - 1.0)));
          surface = mix(surface, soil * 0.95, wheels * 0.55);
          // A little grass survives between the wheels.
          float crown = kinds[i].y * (1.0 - smoothstep(0.1, 0.5, away)) * smoothstep(0.45, 0.6, small);
          surface = mix(surface, land, crown * 0.6);
          land = mix(land, surface, on);
        }
        diffuseColor.rgb = land;`)
  }
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(5000, 5000), material)
  mesh.rotation.x = -Math.PI / 2
  mesh.receiveShadow = true
  return mesh
}
