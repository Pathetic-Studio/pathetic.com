import * as THREE from "three";
import type { Resource } from "./weapons";
import { lightWorkshopMaterial } from "./workshop-light";

const columns = 24;
const lidRows = 5;
const poseCount = 5;

function eyeBasis(side: number) {
  const normal = new THREE.Vector3(side * .86, .39, .32).normalize();
  const forward = new THREE.Vector3(0, 0, 1).addScaledVector(normal, -normal.z).normalize();
  const up = forward.clone().cross(normal).multiplyScalar(side).normalize();
  return { center: new THREE.Vector3(side * 66.8, 82.5, 132), normal, forward, up };
}

function patchIndices(indices: number[], start: number, rows: number, reverse: boolean) {
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < columns; i++) {
      const a = start + j * (columns + 1) + i, b = a + columns + 1;
      if (reverse) indices.push(a, b, a + 1, a + 1, b, b + 1);
      else indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
}

// A curved cornea stays in its socket throughout the blink. The margins of
// the lids follow the same dome, meeting just below the centre of the pupil.
function eyePoint(basis: ReturnType<typeof eyeBasis>, x: number, arch: number, angle: number, outer = 0, clearance = 0) {
  const y = Math.sin(angle);
  return basis.center.clone()
    .addScaledVector(basis.forward, x * (17.35 + Math.abs(outer) * .42))
    .addScaledVector(basis.up, arch * (y * (y > 0 ? 14.8 : 12.3) + outer) + x * .85)
    .addScaledVector(basis.normal, arch * (8.8 * Math.cos(angle) + clearance) + clearance * .18);
}

export function buildRatEyes(head: THREE.Group, atlas: THREE.Texture, cabinet: THREE.Group, resources: Resource[],
  fitToCheek: (p: THREE.Vector3, side: number, outer: number, uv?: THREE.Vector2) => void) {
  const eyePositions: number[] = [], eyeUv: number[] = [], eyeIndices: number[] = [];
  const poses = Array.from({ length: poseCount }, () => [] as number[]);
  const lidUv: number[] = [], lidColors: number[] = [], lidNormals: number[] = [], lidIndices: number[] = [];
  const uv = new THREE.Vector2();
  const eyeRows = 12;
  for (const side of [-1, 1]) {
    const basis = eyeBasis(side);
    patchIndices(eyeIndices, eyePositions.length / 3, eyeRows, side > 0);
    for (let j = 0; j <= eyeRows; j++) {
      const angle = Math.PI * (j / eyeRows - .5);
      for (let i = 0; i <= columns; i++) {
        const phi = Math.PI * i / columns, x = -Math.cos(phi), arch = Math.sin(phi);
        const p = eyePoint(basis, x, arch, angle);
        eyePositions.push(p.x, p.y, p.z);
        // The dark iris and its small soft reflections occupy the last atlas swatch.
        eyeUv.push((387 + 121 * (.5 + x * .5)) / 512, (80.4 + 45.4 * arch * Math.sin(angle)) / 640);
      }
    }
    for (const upper of [true, false]) {
      patchIndices(lidIndices, lidUv.length / 2, lidRows, upper ? side < 0 : side > 0);
      for (let j = 0; j <= lidRows; j++) {
        const row = j / lidRows, sign = upper ? 1 : -1;
        for (let i = 0; i <= columns; i++) {
          const phi = Math.PI * i / columns, x = -Math.cos(phi), arch = Math.sin(phi);
          const lip = j === lidRows ? .19 : j === lidRows - 1 ? .53 : .94;
          lidColors.push(.87 * lip, .83 * lip, .8 * lip);
          lidNormals.push(basis.normal.x, basis.normal.y, basis.normal.z);
          for (let k = 0; k < poseCount; k++) {
            const shut = k / (poseCount - 1);
            const margin = THREE.MathUtils.lerp(sign * 1.45, upper ? -.36 : -.29, shut);
            const angle = THREE.MathUtils.lerp(sign * 1.72, margin, row);
            const p = eyePoint(basis, x, arch, angle, sign * (1 - row) * 3.8, .78);
            const final = k === poseCount - 1;
            fitToCheek(p, side, Math.max(0, 1 - 2 * row), final ? uv : undefined);
            if (final) lidUv.push(uv.x, uv.y);
            poses[k].push(p.x, p.y, p.z);
          }
        }
      }
    }
  }
  const eyes = new THREE.BufferGeometry();
  eyes.setIndex(eyeIndices);
  eyes.setAttribute("position", new THREE.Float32BufferAttribute(eyePositions, 3));
  eyes.setAttribute("uv", new THREE.Float32BufferAttribute(eyeUv, 2));
  eyes.computeVertexNormals();
  const cornea = new THREE.MeshStandardMaterial({ map: atlas, roughness: .13 });
  // Two tiny window reflections and an amber limbus follow the curved eye.
  // Both are occluded by the physical lids through the entire blink.
  cornea.onBeforeCompile = shader => {
    shader.fragmentShader=shader.fragmentShader.replace("#include <map_fragment>",`#include <map_fragment>
      vec2 e=(vMapUv*vec2(512.,640.)-vec2(447.5,80.4))/vec2(60.5,45.4);
      float iris=smoothstep(.49,.75,length(e))*(1.-smoothstep(.76,.97,length(e)));
      float lamp=1.-smoothstep(.082,.155,length(e-vec2(.22,.32)));
      float eyeGlint=1.-smoothstep(.035,.075,length(e-vec2(.36,.15)));
      diffuseColor.rgb+=iris*vec3(.081,.032,.012)+vec3(lamp*1.4+eyeGlint*.75)
        +vec3(.03,.045,.082)*smoothstep(.1,.86,e.y);
    `);
  };
  lightWorkshopMaterial(cornea, cabinet);
  const eyesMesh = new THREE.Mesh(eyes, cornea);
  eyesMesh.name = "Rat eyes";
  head.add(eyesMesh);

  // Short intermediate poses keep the lids outside the glassy surface.
  // Three blends them on the GPU; a blink only changes two weights.
  const lids = new THREE.BufferGeometry();
  lids.setIndex(lidIndices);
  lids.setAttribute("position", new THREE.Float32BufferAttribute(poses[0], 3));
  lids.setAttribute("uv", new THREE.Float32BufferAttribute(lidUv, 2));
  lids.setAttribute("color", new THREE.Float32BufferAttribute(lidColors, 3));
  lids.setAttribute("normal", new THREE.Float32BufferAttribute(lidNormals, 3));
  lids.morphAttributes.position = poses.slice(1).map(p => new THREE.Float32BufferAttribute(p, 3));
  const lining = new THREE.MeshBasicMaterial({ map: atlas, vertexColors: true, toneMapped: false });
  lightWorkshopMaterial(lining, cabinet, true);
  const lidsMesh = new THREE.Mesh(lids, lining);
  lidsMesh.name = "Rat eyelids";
  head.add(lidsMesh);
  resources.push(eyes, cornea, lids, lining);
  const weights = lidsMesh.morphTargetInfluences!;
  let previous = 0;
  return (closure: number) => {
    if (closure === previous) return;
    previous = closure;
    const pose = closure * (poseCount - 1);
    for (let i = 0; i < weights.length; i++) weights[i] = Math.max(0, 1 - Math.abs(pose - i - 1));
  };
}
