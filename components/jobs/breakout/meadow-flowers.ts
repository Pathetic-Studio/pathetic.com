import * as THREE from "three";
import type { Resource } from "./weapons";
import { bindVegetationBrush, vegetationBrushShader, type VegetationInfluence } from "./vegetation-influence";
import { useOutdoorLighting } from "./outdoor-material";

type FlowerStyle = { name: string; petals: number; color: number; center: number; height: number; radius: number; patches: number[] };

const flowerStyles: FlowerStyle[] = [
  { name: "Cream daisies", petals: 8, color: 0xfffbe8, center: 0xf5bd32, height: .39, radius: .045, patches: [0, 20, 1, 22, 10, 21, 2, 24, 11, 5, 28, 26, 14, 6, 29, 15, 32, 8, 34, 16, 19, 36, 39] },
  { name: "Yellow meadow flowers", petals: 6, color: 0xffdf57, center: 0xc78a24, height: .34, radius: .041, patches: [1, 20, 10, 21, 23, 3, 4, 25, 11, 13, 28, 14, 27, 7, 29, 9, 31, 33, 17, 19, 35, 37] },
  { name: "Little lavender flowers", petals: 5, color: 0xc4a0ff, center: 0xffecc2, height: .44, radius: .036, patches: [0, 22, 2, 10, 21, 24, 12, 23, 3, 5, 25, 13, 26, 15, 27, 30, 8, 32, 34, 16, 18, 38, 39] },
];

// Loose, overlapping islands extend from the threshold into the middle ground.
// Smaller centre clusters stay visible in portrait without making a flower bed.
const patches = [
  [-2.1, -13.8, .85, .7], [2.4, -14.7, .95, .8],
  [-4.9, -17.6, 1.3, 1.1], [5.4, -19.7, 1.4, .95],
  [-3, -22.8, 1.1, 1.2], [3.9, -25.6, 1.4, 1.3],
  [-8.3, -28.7, 1.9, 1.6], [9.4, -32.5, 2.2, 1.5],
  [-11.8, -39, 2.2, 1.8], [7.5, -43, 2.2, 1.5],
  [-.7, -18.2, .65, .75], [1.2, -23, 1.1, .9],
  [-6.4, -23, 1.3, .9], [6.9, -26, 1.5, 1.25],
  [-1.7, -30.8, 1.5, 1.2], [3.1, -35.5, 1.4, 1.6],
  [-5.5, -44.5, 2.2, 1.65], [12.8, -48, 2.5, 1.8],
  [-15.5, -49.5, 2.7, 2.1], [.3, -41.2, 2.1, 1.2],
  [-.5, -12.8, .55, .5], [1.15, -16.3, .55, .6],
  [-3.5, -15.2, .75, .65], [4, -16.7, .8, .6],
  [-2, -20.1, .7, .8], [2.9, -21.2, .75, .7],
  [-4.8, -26.5, 1, .8], [4.6, -29.5, .9, 1],
  [-.15, -26.8, .75, .85], [.7, -33.2, 1, 1],
  [-9.8, -34, 1.4, 1.1], [11.5, -37.6, 1.6, 1.25],
  [-6.8, -36.9, 1.25, 1], [6, -39.6, 1.2, 1],
  [-2.6, -38, 1.1, 1], [3.8, -45, 1.5, 1.2],
  [-10, -46.6, 1.5, 1.3], [16.5, -43.8, 1.7, 1.4],
  [-18, -42.4, 1.75, 1.4], [-1.8, -51.8, 1.7, 1.3],
];

type FlowerPatch = readonly number[];

function surroundingPatches(rings: readonly (readonly [number, number])[]) {
  let seed = 80117;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return (seed >>> 0) / 4294967296; };
  const result: number[][] = [];
  for (const [distance, count] of rings) for (let i = 0; i < count; i++) {
    const angle = (i + random() * .7) / count * Math.PI * 2 + distance * .13;
    const radius = distance * (.86 + random() * .28);
    const x = Math.cos(angle) * radius, z = -22 + Math.sin(angle) * radius;
    if (Math.abs(x) < 9 && z > -8 && z < 9) continue;
    if (distance < 80 && patches.some(patch => Math.hypot(x - patch[0], z - patch[1]) < 3.2)) continue;
    const spread = distance < 80 ? 1.15 + random() * 1.1 : 2.2 + distance * .009 + random() * 1.5;
    result.push([x, z, spread, spread * (.65 + random() * .65)]);
  }
  return result;
}

// Flowers continue through the walking area and around the sides/rear, then
// across the distant hills. Jittered islands avoid obvious rings or a grid.
const nearbyPatches = [
  ...patches,
  [-1.3, -15.8, .55, .6], [2.4, -18.4, .6, .7], [-.1, -21.2, .55, .65],
  [-4.1, -21, .7, .65], [4.7, -23.1, .7, .8], [-1.8, -24.6, .6, .75],
  [2.2, -28.1, .7, .65], [-6.1, -30.2, .85, .7], [7.1, -32.8, .8, .9],
  [-.8, -36.1, .7, .8], [1.2, -39.2, .8, .8], [-4.1, -40.2, .9, .8],
  [8.3, -46.8, 1.1, 1], [.6, -47.2, 1.1, .9], [-3.6, -56, 1.2, 1],
  [5.7, -52.1, 1.1, .9], [-10.6, -57.2, 1.3, 1.1], [11.3, -60.8, 1.4, 1.1],
  [.1, -59, 1.3, 1.1], [-19, -62.2, 1.4, 1.2], [18.7, -68.1, 1.5, 1.1],
  [-29.1, -71.4, 1.5, 1.3], [32.4, -74.8, 1.7, 1.4], [-7.8, -69.2, 1.4, 1.2],
  ...surroundingPatches([[22, 14], [42, 22], [64, 28]]),
];
const distantPatches = surroundingPatches([[95, 32], [140, 40], [200, 48], [275, 56]]);

function flowerGeometry(style: FlowerStyle, distant = false) {
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  const stem = new THREE.Color(0x4f7832), leaf = new THREE.Color(0x638b3d);
  const petal = new THREE.Color(style.color), center = new THREE.Color(style.center);
  const vertex = (x: number, y: number, z: number, color: THREE.Color) => {
    const index = positions.length / 3;
    positions.push(x, y, z); colors.push(color.r, color.g, color.b);
    return index;
  };
  // Distant bunches only need their small coloured flower heads. Keeping the
  // near stems/leaves out of this mesh makes broad coverage inexpensive.
  if (!distant) {
    // Crossed fine stems stay visible from either side without cylinders.
    for (const angle of [0, Math.PI / 2]) {
      const first = positions.length / 3;
      for (const [x, y] of [[-.002, 0], [.002, 0], [-.002, style.height], [.002, style.height]]) {
        vertex(x * Math.cos(angle) + y * .045, y, x * Math.sin(angle), stem);
      }
      indices.push(first, first + 1, first + 2, first + 2, first + 1, first + 3);
    }
    for (const side of [-1, 1]) {
      const y = style.height * (side < 0 ? .37 : .58), x = y * .045;
      const a = vertex(x, y, 0, stem);
      const b = vertex(x + side * .042, y + .018, -.014, leaf);
      const c = vertex(x + side * .075, y + .055, .004, leaf);
      const d = vertex(x + side * .039, y + .034, .016, leaf);
      indices.push(a, b, c, a, c, d);
    }
  }
  // Slightly cupped heads lean toward the view; per-instance yaw varies that lean.
  const headVertex = (x: number, z: number, lift: number, color: THREE.Color) =>
    vertex(x + style.height * .045, style.height + z * .7 + lift, z, color);
  for (let i = 0; i < style.petals; i++) {
    const angle = i / style.petals * Math.PI * 2;
    const radial = style.radius * .61, halfLength = style.radius * .47;
    const halfWidth = style.radius * (style.petals === 8 ? .21 : .34);
    const cx = Math.cos(angle) * radial, cz = Math.sin(angle) * radial;
    if (distant) {
      const a = headVertex(Math.cos(angle) * style.radius, Math.sin(angle) * style.radius, -.003, petal);
      const inner = style.radius * .2;
      const b = headVertex(Math.cos(angle) * inner - Math.sin(angle) * halfWidth, Math.sin(angle) * inner + Math.cos(angle) * halfWidth, 0, petal);
      const c = headVertex(Math.cos(angle) * inner + Math.sin(angle) * halfWidth, Math.sin(angle) * inner - Math.cos(angle) * halfWidth, 0, petal);
      indices.push(a, b, c);
      continue;
    }
    const centre = headVertex(cx, cz, .002, petal);
    const edge: number[] = [];
    for (let j = 0; j < 6; j++) {
      const t = j / 6 * Math.PI * 2;
      const along = Math.cos(t) * halfLength, across = Math.sin(t) * halfWidth;
      edge.push(headVertex(cx + Math.cos(angle) * along - Math.sin(angle) * across, cz + Math.sin(angle) * along + Math.cos(angle) * across, -.003, petal));
    }
    for (let j = 0; j < edge.length; j++) indices.push(centre, edge[(j + 1) % edge.length], edge[j]);
  }
  const centre = headVertex(0, 0, .006, center), edge: number[] = [];
  const centreSegments = distant ? 4 : 8;
  for (let i = 0; i < centreSegments; i++) {
    const angle = i / centreSegments * Math.PI * 2;
    edge.push(headVertex(Math.cos(angle) * style.radius * .27, Math.sin(angle) * style.radius * .27, .003, center));
  }
  for (let i = 0; i < edge.length; i++) indices.push(centre, edge[(i + 1) % edge.length], edge[i]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices); geometry.computeVertexNormals();
  return geometry;
}

/** Three varieties in two detail levels; six draws, no alpha textures or shadow passes. */
export function createMeadowFlowers(scene: THREE.Object3D, resources: Resource[], compact: boolean, heightAt: (x: number, z: number) => number, influence?: VegetationInfluence) {
  const group = new THREE.Group();
  group.name = "Meadow flower patches";
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, side: THREE.DoubleSide, envMapIntensity: .1 });
  material.onBeforeCompile = shader => {
    bindVegetationBrush(shader, influence);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
        ${vegetationBrushShader}
        vec3 rotateFlowerBrush(vec3 v,vec3 axis,vec2 turn){
          return v*turn.y+cross(axis,v)*turn.x+axis*dot(axis,v)*(1.-turn.y);
        }`)
      .replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>
        vec3 flowerBrushAxis=vec3(1.,0.,0.);
        vec2 flowerBrushTurn=vec2(0.,1.);
        #ifdef USE_INSTANCING
          vec3 flowerRoot=(modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.)).xyz;
          vec2 flowerBrush=meadowBrush(flowerRoot.xz);
          float flowerAngle=length(flowerBrush);
          if(flowerAngle>.001){
            vec2 direction=flowerBrush/flowerAngle;
            flowerBrushAxis=vec3(direction.y,0.,-direction.x);
            flowerBrushTurn=vec2(sin(flowerAngle),cos(flowerAngle));
          }
        #endif`)
      .replace("#include <defaultnormal_vertex>", `#include <defaultnormal_vertex>
        if(flowerBrushTurn.x>.001){
          vec3 viewAxis=mat3(viewMatrix)*flowerBrushAxis;
          transformedNormal=rotateFlowerBrush(transformedNormal,viewAxis,flowerBrushTurn);
        }`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        #ifdef USE_INSTANCING
          if(flowerBrushTurn.x>.001){
            // Rotate the complete flower about its planted root. Petals and
            // stems retain their shape and length instead of stretching.
            mat3 basis=mat3(modelMatrix)*mat3(instanceMatrix);
            vec3 relative=basis*transformed;
            vec3 displacement=rotateFlowerBrush(relative,flowerBrushAxis,flowerBrushTurn)-relative;
            transformed+=vec3(dot(basis[0],displacement)/dot(basis[0],basis[0]),
              dot(basis[1],displacement)/dot(basis[1],basis[1]),
              dot(basis[2],displacement)/dot(basis[2],basis[2]));
          }
        #endif`);
    useOutdoorLighting(shader);
  };
  material.customProgramCacheKey = () => "meadow-flower-brush-v5";
  resources.push(material);
  let seed = 61943;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return (seed >>> 0) / 4294967296; };
  const transform = new THREE.Object3D(), tint = new THREE.Color();
  const nearFlowers: { mesh: THREE.InstancedMesh; detail: THREE.BufferGeometry; silhouette: THREE.BufferGeometry }[] = [];
  const silhouettes = flowerStyles.map(style => flowerGeometry(style, true));
  for (const [styleIndex, style] of flowerStyles.entries()) for (const distant of [false, true]) {
    const geometry = distant ? silhouettes[styleIndex] : flowerGeometry(style);
    const count = Math.round((distant ? [2300, 1450, 1250][styleIndex] : [1380, 900, 720][styleIndex]) * (compact ? .6 : 1));
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    if (!distant) nearFlowers.push({ mesh, detail: geometry, silhouette: silhouettes[styleIndex] });
    mesh.name = style.name + (distant ? " — hills" : ""); mesh.receiveShadow = !distant;
    resources.push(geometry, mesh);
    const existingChoices = style.patches.map(index => patches[index]);
    const existingCount = Math.round([640, 420, 340][styleIndex] * (compact ? .6 : 1));
    const choices: FlowerPatch[] = distant ? distantPatches : nearbyPatches.slice(patches.length);
    for (let i = 0; i < count; i++) {
      // Visit every island before repeating, so all viewing directions have
      // actual bunches rather than spending the budget only in front of us.
      const patchChoices = !distant && i < existingCount ? existingChoices : choices;
      const patch = patchChoices[(i + styleIndex * 17) % patchChoices.length];
      const angle = random() * Math.PI * 2, radius = Math.pow(random(), .7);
      const portraitNear = compact && (patch === patches[0] || patch === patches[1]);
      const x = patch[0] * (portraitNear ? .68 : 1) + Math.cos(angle) * radius * patch[2];
      const z = patch[1] - (portraitNear ? 2.2 : 0) + Math.sin(angle) * radius * patch[3];
      const size = (distant ? 1.3 : .8) + random() * .45;
      transform.position.set(x, heightAt(x, z) - .012, z);
      transform.rotation.set((random() - .5) * .1, random() * Math.PI * 2, (random() - .5) * .12);
      transform.scale.set(size, size * (.88 + random() * .24), size);
      transform.updateMatrix(); mesh.setMatrixAt(i, transform.matrix);
      tint.setScalar(.9 + random() * .1); mesh.setColorAt(i, tint);
    }
    mesh.computeBoundingSphere();
    if (mesh.boundingSphere) mesh.boundingSphere.radius += .4;
    group.add(mesh);
  }
  scene.add(group);
  let distantView = false;
  return { group, setDistantView(distant: boolean) {
    if (distant === distantView) return;
    distantView = distant;
    for (const flower of nearFlowers) flower.mesh.geometry = distant ? flower.silhouette : flower.detail;
  } };
}
