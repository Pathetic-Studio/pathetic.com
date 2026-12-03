import * as THREE from "three";
import type { Resource } from "./weapons";

export const SPEAKER_X = .222, SPEAKER_Y = .148;

/** Concentric rings in the plane of each speaker, drawn together in one pass. */
export function createStereoWaves(center: THREE.Vector3, resources: Resource[]) {
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  const segments = 48;
  for (const side of [-1, 1]) for (let wave = 0; wave < 3; wave++) {
    const start = positions.length / 3;
    for (let i = 0; i <= segments; i++) {
      const angle = i / segments * Math.PI * 2;
      for (const edge of [0, 1]) {
        positions.push(Math.cos(angle), Math.sin(angle), side);
        uvs.push(wave / 3, edge);
      }
      if (i < segments) {
        const n = start + i * 2;
        indices.push(n, n + 1, n + 2, n + 2, n + 1, n + 3);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  const material = new THREE.ShaderMaterial({
    uniforms: { playhead: { value: 0 }, origin: { value: new THREE.Vector3(0, SPEAKER_Y, .121).sub(center) }, speakerX: { value: SPEAKER_X } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false,
    vertexShader: `
      uniform float playhead, speakerX;
      uniform vec3 origin;
      varying float fade, edge;
      void main() {
        float t = fract(playhead * .84 + uv.x);
        float radius = .050 + .13 * t + (uv.y - .5) * .014;
        vec3 p = origin + vec3(position.z * speakerX, .03 * t, .14 * t);
        p.xy += position.xy * radius;
        fade = smoothstep(0., .13, t) * (1. - smoothstep(.62, 1., t));
        edge = uv.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: `
      varying float fade, edge;
      void main() {
        float centre = 1. - abs(edge * 2. - 1.);
        gl_FragColor = vec4(vec3(.80, .98, .85), .32 * fade * smoothstep(0., .62, centre));
        #include <colorspace_fragment>
      }`,
  });
  const waves = new THREE.Mesh(geometry, material);
  waves.name = "Stereo sound waves";
  waves.visible = false;
  waves.frustumCulled = false; // The vertex shader positions the rings at the two cones.
  resources.push(geometry, material);
  return waves;
}
