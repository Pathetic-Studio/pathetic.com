import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Resource } from "./weapons";
import { lightWorkshopMaterial } from "./workshop-light";
import { PartBuilder } from "./office-equipment";
import { buildRatEyes } from "./workshop-rat-eyes";

type Section = [number, number, number, number]; // position along profile, upper/lower silhouette, transverse radius
const flank: Section[] = [
  [303, 609, 673, 12],
  [320, 509, 751, 53],
  [349, 458, 790, 86],
  [397, 411, 809, 110],
  [450, 368, 816, 123],
  [502, 337, 808, 126],
  [551, 314, 785, 118],
  [588, 307, 746, 106],
  [620, 318, 682, 89],
  [644, 339, 588, 72],
  [653, 372, 510, 48],
  [649, 398, 449, 21],
];
const haunch: Section[] = [
  [348, 625, 719, 22],
  [372, 587, 760, 40],
  [414, 563, 801, 53],
  [459, 553, 812, 64],
  [507, 564, 816, 68],
  [550, 605, 818, 57],
  [578, 660, 811, 40],
  [591, 722, 779, 18],
  [598, 742, 767, 10],
  [601, 753, 759, 2],
];
const skull: Section[] = [
  [513, 382, 416, 6],
  [525, 358, 436, 26],
  [541, 343, 447, 45],
  [563, 305, 470, 69],
  [597, 278, 482, 81],
  [631, 262, 485, 91],
  [669, 265, 478, 94],
  [706, 270, 464, 88],
  [746, 286, 447, 77],
  [785, 314, 437, 66],
  [816, 342, 427, 53],
  [845, 362, 419, 38],
  [864, 370, 413, 22],
  [874, 386, 406, 10],
  [877, 394, 402, 3],
];
// The neck stays rooted in the shoulders when the independent skull swivels.
const nape: Section[] = [
  [537, 367, 510, 45],
  [560, 330, 545, 66],
  [586, 307, 547, 76],
  [606, 295, 531, 77],
  [625, 297, 498, 72],
  [644, 316, 475, 63],
  [659, 345, 448, 47],
  [667, 372, 419, 24],
];
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

const unit = 1 / 1150;

function whiskerPad(z: number, y: number) {
  return 11.5 * Math.exp(-(((z - 825) / 45) ** 2) - ((y - 393) / 22) ** 2);
}

function skinAt(rows: Section[], t: number, a: number) {
  const segment = Math.min(rows.length - 2, Math.floor(t * (rows.length - 1)));
  const u = t * (rows.length - 1) - segment;
  const sample = (column: number) => {
    const p = rows[Math.max(0, segment - 1)][column],
      a = rows[segment][column],
      b = rows[segment + 1][column],
      q = rows[Math.min(rows.length - 1, segment + 2)][column];
    return a + 0.5 * u * (b - p + u * (2 * p - 5 * a + 4 * b - q + u * (3 * (a - b) + q - p)));
  };
  const along = sample(0),
    top = sample(1),
    bottom = sample(2);
  const y = (top + bottom) / 2 - (Math.cos(a) * (bottom - top)) / 2;
  // Paired whisker pads flare low on the muzzle. A slimmer bridge leads to the nose.
  const cheek = rows === skull ? whiskerPad(along, y) : 0;
  return V(Math.sin(a) * (sample(3) + cheek), y, along);
}

// The top of the atlas holds two unwrapped pelts, body on the left and face on
// the right. Both flanks share the markings running from the spine to the belly.
function coatU(head: boolean, around: number) {
  return ((head ? 260 : 4) + 248 * around) / 512;
}

function coatV(head: boolean, z: number) {
  const t = THREE.MathUtils.clamp(head ? (z - 513) / 364 : (z - 303) / 350, 0, 1);
  return 1 - (4 + 504 * (1 - t)) / 640;
}

function cheekSurface(z: number, y: number, uv?: THREE.Vector2) {
  const i = skull.findIndex(section => section[0] >= z);
  const lo = skull[i - 1], hi = skull[i]; // both eyes and whiskers lie inside these profile sections
  const t = (z - lo[0]) / (hi[0] - lo[0]);
  const top = THREE.MathUtils.lerp(lo[1], hi[1], t), bottom = THREE.MathUtils.lerp(lo[2], hi[2], t);
  const angle = Math.acos(THREE.MathUtils.clamp(1 - 2 * (y - top) / (bottom - top), -1, 1));
  const radius = THREE.MathUtils.lerp(lo[3], hi[3], t);
  uv?.set(coatU(true, angle / Math.PI), coatV(true, z));
  return (radius + whiskerPad(z, y)) * Math.sin(angle);
}

function fitLidToCheek(p: THREE.Vector3, side: number, outer: number, uv?: THREE.Vector2) {
  const surface = cheekSurface(615 + p.z, 407 - p.y, uv);
  p.x = THREE.MathUtils.lerp(p.x, side * (surface - .9), outer);
}

function peltGeometry(rows: Section[], head: boolean) {
  const vertices: number[] = [],
    uv: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  const rings = rows === nape ? 14 : rows === haunch ? 22 : 32,
    sides = rows === nape || rows === haunch ? 28 : 40,
    originZ = head ? 615 : 530,
    originY = head ? 407 : 847;
  for (let j = 0; j <= rings; j++)
    for (let i = 0; i <= sides; i++) {
      const t = j / rings, s = i / sides, a = Math.PI + s * Math.PI * 2;
      const p = skinAt(rows, t, a);
      vertices.push(p.x, originY - p.y, p.z - originZ);
      uv.push(coatU(head, Math.abs(2 * s - 1)), coatV(head, p.z));
      const underside = THREE.MathUtils.smoothstep(-Math.cos(a), -.28, .88);
      const muzzle = head ? THREE.MathUtils.smoothstep(p.z, 700, 851)
        * THREE.MathUtils.smoothstep(-Math.cos(a), -.62, .28) : 0;
      const saddle = 1 - .22 * (1 - underside) * Math.sin(Math.PI * t);
      colors.push(saddle + 1.22 * underside + .79 * muzzle,
        .98 * saddle + 1.26 * underside + .86 * muzzle, .95 * saddle + 1.25 * underside + .93 * muzzle);
      if (j < rings && i < sides) {
        const a = j * (sides + 1) + i,
          b = a + sides + 1;
        indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  // Close the small end rings. They become visible when the visitor looks straight at a knee or the neck.
  for (const j of [0, rings]) {
    const offset = j * (sides + 1);
    for (let i = 1; i < sides - 1; i++) {
      if (j === 0) indices.push(offset, offset + i, offset + i + 1);
      else indices.push(offset, offset + i + 1, offset + i);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(indices);
  g.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  // The UV seam has two vertices at the same position. Share their lighting.
  const normals = g.getAttribute("normal"), first = new THREE.Vector3(), last = new THREE.Vector3();
  for (let j = 0; j <= rings; j++) {
    const start = j * (sides + 1), end = start + sides;
    first.fromBufferAttribute(normals, start).add(last.fromBufferAttribute(normals, end)).normalize();
    normals.setXYZ(start, first.x, first.y, first.z);
    normals.setXYZ(end, first.x, first.y, first.z);
  }
  return g;
}

function curved(points: THREE.Vector3[], radius: number, tip: number, segments = 18, sides = 7) {
  const path = new THREE.CatmullRomCurve3(points);
  const g = new THREE.TubeGeometry(path, segments, radius, sides, false);
  const pos = g.getAttribute("position"),
    vertex = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    const center = path.getPointAt(i / segments);
    for (let j = 0; j <= sides; j++) {
      const k = i * (sides + 1) + j;
      vertex
        .fromBufferAttribute(pos, k)
        .sub(center)
        .multiplyScalar(THREE.MathUtils.lerp(1, tip, i / segments))
        .add(center);
      pos.setXYZ(k, vertex.x, vertex.y, vertex.z);
    }
  }
  g.computeVertexNormals();
  return g;
}

function pinna(side: number, material: THREE.Material, resources: Resource[]) {
  // A pinna is a curled, thin shell. Its bowl faces partly outwards even in profile.
  const vertices: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  const ringCount = 6,
    slices = 36;
  for (let j = 0; j <= ringCount; j++)
    for (let i = 0; i <= slices; i++) {
      const r = j / ringCount,
        a = (i * Math.PI * 2) / slices,
        h = Math.cos(a) * r,
        w = Math.sin(a) * r * (1 + 0.12 * h);
      const rim = 9 * Math.exp(-((r - 0.86) ** 2) / 0.018);
      const fold = 5.8 * Math.sin(3.7 * h + side * 0.35) * (1 - r) * (1 - r);
      vertices.push(
        w * (34 + 3 * h) - side * 4 * h * h,
        h * (side > 0 ? 47 : 44),
        (r * r - 1) * 14 + rim + 5 * h * w + fold,
      );
      uv.push(((side > 0 ? 112 : 0) + 56 + 53 * w) / 512, (64 + 61 * h) / 640);
      if (j < ringCount && i < slices) {
        const k = j * (slices + 1) + i;
        indices.push(k, k + slices + 1, k + 1, k + 1, k + slices + 1, k + slices + 2);
      }
    }
  const g = new THREE.BufferGeometry();
  g.setIndex(indices);
  g.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, material);
  mesh.position.set(side * 67, 124, 2 + (side > 0 ? 14 : 0));
  mesh.rotation.set(-0.22, side * 0.76, side * -0.22);
  resources.push(g);
  return mesh;
}

function guardHairs(rows: Section[], head: boolean, resources: Resource[], cabinet: THREE.Group) {
  let random = 371;
  const next = () => {
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
    return random / 4294967296;
  };
  const positions: number[] = [],
    colors: number[] = [],
    color = new THREE.Color();
  // Tapered fans share a root and parting. Mix longer guard hairs with
  // down instead of outlining the body with equally spaced spikes.
  for (let i = 0; i < (head ? 288 : 536); i++) {
    const t = 0.03 + 0.92 * next(),
      angle = next() * Math.PI * 2,
      p = skinAt(rows, t, angle);
    if (head && (p.z > 814 || (p.z > 718 && p.y < 350))) continue;
    const back = skinAt(rows, t - .008, angle).sub(skinAt(rows, t + .008, angle));
    back.y *= -1;
    back.normalize();
    const around = skinAt(rows, t, angle + .01).sub(p);
    around.y *= -1;
    around.normalize();
    const normal = around.clone().cross(back).normalize();
    const at = V(p.x, (head ? 407 : 847) - p.y, p.z - (head ? 615 : 530)).addScaledVector(normal, 0.4);
    const tuft = next() < .29;
    const len = (head ? 9.5 : 14) * (.64 + next()) * (tuft ? 1.43 : 1);
    const tilt = .6*Math.sin(angle*3+t*17);
    const light = .77 + Math.min(1,Math.max(0,-normal.y))*.64;
    for (let h=0;h<(tuft?6:2);h++) {
      const spread = next()-.5;
      const root = at.clone().addScaledVector(around,spread*7).addScaledVector(normal,-.84);
      const tip = root.clone()
        .addScaledVector(normal,len*(.16+next()*.35))
        .addScaledVector(back,len*(.6+next()*.45))
        .addScaledVector(around,len*(tilt+spread*.4));
      const width = .44 + .81*next();
      positions.push(root.x - width * around.x, root.y - width * around.y, root.z - width * around.z,
        root.x + width * around.x, root.y + width * around.y, root.z + width * around.z, tip.x, tip.y, tip.z);
      color.set(next() < .64 ? 0x796451 : 0xb39678).multiplyScalar(light*(.52 + next()*.64));
      for (const shade of [.66,.8,1.23]) colors.push(color.r*shade,color.g*shade,color.b*shade);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false });
  lightWorkshopMaterial(m, cabinet, true);
  resources.push(g, m);
  return new THREE.Mesh(g, m);
}

function pinkCap(photo: THREE.Texture, cabinet: THREE.Group, resources: Resource[]) {
  const cap = new THREE.Group();
  cap.name = "Pink baseball cap";
  cap.position.set(0, 128, 56);
  cap.rotation.set(-0.08, -0.08, -0.05);
  const profile = [
    // Radius, height above the headband, and vertical coordinate on the photographed hat.
    [68, 0, 0.65],
    [71, 3, 0.63],
    [71, 12, 0.55],
    [69, 32, 0.40],
    [65, 46, 0.29],
    [58, 55, 0.22],
    [46, 63, 0.16],
    [29, 69, 0.12],
    [13, 72, 0.08],
    [0, 73, 0.06],
  ];
  const pos: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  const panelSteps = 8, sides = panelSteps * 6;
  const trim = new PartBuilder();
  const band: THREE.Vector3[] = [];
  // Split UVs at the seams so the front print never stretches onto the plain panels.
  for (let panel = 0; panel < 6; panel++) {
    const seam: THREE.Vector3[] = [];
    for (let row = 0; row < profile.length; row++) {
      const [radius, h, v] = profile[row];
      for (let i = 0; i <= panelSteps; i++) {
        const a = ((panel * panelSteps + i) * 2 * Math.PI) / sides;
        const x = radius * Math.sin(a), z = radius * Math.cos(a), y = h - 0.055 * z;
        const j = pos.length / 3, k = j + panelSteps + 1;
        pos.push(x, y, z);
        if (panel === 0 || panel === 5) uv.push(0.5 + 0.43 * x / 71, 1 - v);
        else uv.push(0.5 + 0.1 * x / 71, 0.93 - v * 0.23);
        if (row === 1 && i < panelSteps) band.push(V(x, y, z));
        if (i === 0) seam.push(V(x, y, z));
        if (row + 1 < profile.length && i < panelSteps) idx.push(j, j + 1, k, j + 1, k + 1, k);
      }
    }
    trim.add(curved(seam, 0.75, 1, 12, 4), 0xca7797, [0, 0, 0]);
  }
  band.push(band[0]);
  trim.add(curved(band, 1.2, 1, sides, 4), 0xca7797, [0, 0, 0]);
  trim.add(new THREE.SphereGeometry(1, 12, 6).scale(7, 4, 7), 0xec93b2, [0, 74, 0]);
  const brimStart = pos.length / 3;
  const lip: THREE.Vector3[] = [];
  // Curve the brim down at the temples and map the lower strip of the same photo.
  for (let i = 0; i <= 32; i++) {
    const a = (i / 32 - 0.5) * 2.4,
      c = Math.cos(a),
      sn = Math.sin(a);
    for (let j = 0; j < 4; j++) {
      const t = j / 3,
        x = sn * (70 + 13 * c * t),
        z = c * (70 + 57 * c * t),
        y = 5 - 3 * sn * sn - (10 + 5 * sn * sn) * t;
      pos.push(x, y, z);
      uv.push(0.5 + 0.44 * sn, 1 - (0.69 + 0.12 * t + 0.09 * sn * sn));
      if (j === 3) lip.push(V(x, y, z));
      if (i < 32 && j < 3) {
        const k = brimStart + i * 4 + j;
        idx.push(k, k + 1, k + 4, k + 1, k + 5, k + 4);
      }
    }
  }
  const crown = new THREE.BufferGeometry();
  crown.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  crown.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  crown.setIndex(idx);
  crown.computeVertexNormals();
  const cloth = new THREE.MeshStandardMaterial({ map: photo, color: 0xffbedf, roughness: 0.93, side: THREE.DoubleSide });
  lightWorkshopMaterial(cloth, cabinet, true);
  cap.add(new THREE.Mesh(crown, cloth));
  trim.add(curved(lip, 1.6, 1, 32, 5), 0xf79db6, [0, 0, 0]);
  const { geometry } = trim.finish("Cap stitching and button", 0);
  const thread = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  lightWorkshopMaterial(thread, cabinet, true);
  cap.add(new THREE.Mesh(geometry, thread));
  resources.push(crown, cloth, geometry, thread);
  return cap;
}

function buildTail(atlas: THREE.Texture, cabinet: THREE.Group, resources: Resource[]) {
  // It leaves the spine behind the haunch, then rests on the near side of the mat.
  const path = new THREE.CatmullRomCurve3([
    V(-7, 143, -176), V(-24, 100, -207), V(-58, 58, -249), V(-95, 25, -282),
    V(-131, 13, -282), V(-169, 11, -242), V(-197, 8.5, -179), V(-214, 7, -101),
    V(-204, 6, -37), V(-201, 5.5, 12), V(-214, 7, 68), V(-205, 10, 99), V(-192, 24, 107),
  ]);
  const rings = 76, sides = 12;
  const g = new THREE.TubeGeometry(path, rings, 1, sides, false);
  const pos = g.getAttribute("position"), uv = g.getAttribute("uv");
  const colors = new Float32Array(pos.count * 3), tipPose = new Float32Array(pos.count * 3);
  const radial = new THREE.Vector3(), center = new THREE.Vector3();
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    path.getPointAt(t, center);
    const radius = 1.24 + 12.4 * (1 - t) ** .77 + 4.6 * Math.exp(-t * 10);
    const loose = THREE.MathUtils.smootherstep(t, .54, 1);
    for (let j = 0; j <= sides; j++) {
      const k = i * (sides + 1) + j;
      radial.fromBufferAttribute(pos, k).sub(center).normalize();
      const belly = THREE.MathUtils.smoothstep(-radial.y, -.7, .83);
      const base = THREE.MathUtils.smoothstep(t, .02, .28);
      const ridge = .90+.10*Math.sin(i*2.82+.25*Math.cos(j*Math.PI/3));
      const shade = (.56 + .52 * base - .26 * belly)*ridge;
      colors.set([shade, shade * (.86 + .14 * belly), shade * (.83 + .17 * belly)], k * 3);
      const r = radius * (1 + .019 * Math.cos(2 * Math.PI * (37.5 * t + .1 * Math.sin(j * 6 * Math.PI / sides))));
      const x = center.x + radial.x * r, y = center.y + radial.y * r * .9, z = center.z + radial.z * r;
      pos.setXYZ(k, x, y, z);
      uv.setXY(k, (227 + 153 * t) / 512, (3 + 121 * j / sides) / 640);
      // The base and contact bend stay planted as the last few centimetres uncurl.
      tipPose.set([x + loose * 11, y + loose * loose * 3.4, z + loose * 19], k * 3);
    }
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  g.computeVertexNormals();
  g.morphAttributes.position = [new THREE.BufferAttribute(tipPose, 3)];
  const skin = new THREE.MeshStandardMaterial({ map: atlas, vertexColors:true, roughness:.48 });
  skin.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>", `#include <map_fragment>
      float growth=(vMapUv.x-.443)*321.+.11*sin(vMapUv.y*171.);
      float rings=smoothstep(.19,.46,abs(fract(growth)-.5));
      diffuseColor.rgb*=vec3(1.08,.82,.73)*(1.-.27*rings*(1.-smoothstep(.15,.68,fwidth(growth))));
    `);
  };
  lightWorkshopMaterial(skin, cabinet);
  const tail = new THREE.Mesh(g, skin);
  tail.name = "Rat tail";
  resources.push(g, skin);
  return tail;
}

export function buildWorkshopRat(
  texture: THREE.Texture,
  resources: Resource[],
  cabinet: THREE.Group,
  capPhoto: THREE.Texture,
) {
  const rat = new THREE.Group(),
    body = new THREE.Group(),
    head = new THREE.Group(),
    paws: THREE.Group[] = [],
    ears: THREE.Mesh[] = [];
  rat.name = "Rat operator";
  rat.add(body);
  body.scale.setScalar(unit);
  body.add(head);
  head.position.set(0, 440, 85);
  head.add(pinkCap(capPhoto, cabinet, resources));
  const merge = (parent: THREE.Group, material: THREE.Material, parts: THREE.BufferGeometry[]) => {
    const g = mergeGeometries(parts)!;
    parts.forEach(p => p.dispose());
    resources.push(g);
    parent.add(new THREE.Mesh(g, material));
  };
  const coat = new THREE.MeshBasicMaterial({ map: texture, vertexColors: true, toneMapped: false });
  const photo = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide, toneMapped: false });
  coat.onBeforeCompile=shader=>{
    shader.fragmentShader = `
      float furNoise(vec2 q){
        vec2 cell=floor(q), f=fract(q); f=f*f*(3.-2.*f);
        vec4 h=fract(52.982*fract(dot(cell,vec2(.06711,.00584))+vec4(0.,.06711,.00584,.07295)));
        return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y);
      }
    `+shader.fragmentShader.replace("#include <map_fragment>",`#include <map_fragment>
      vec2 q=vMapUv*vec2(730.,87.);
      q.x+=4.*sin(q.y*.51+q.x*.03)+1.5*sin(q.y*1.13);
      float fur=furNoise(q)*.6+.4*furNoise(q*vec2(1.86,1.54));
      float grain=(fur-.5)*(1.-smoothstep(.62,2.5,fwidth(q.x)));
      diffuseColor.rgb*=vec3(.95,.94,1.02)*(1.+grain*1.38);
    `);
  };
  lightWorkshopMaterial(coat, cabinet, true);
  lightWorkshopMaterial(photo, cabinet, true);
  resources.push(coat, photo);
  merge(body, coat, [peltGeometry(flank, false), peltGeometry(nape, false),
    peltGeometry(haunch, false).translate(-62, 0, 0), peltGeometry(haunch, false).translate(62, 0, 0)]);
  const face = peltGeometry(skull, true);
  head.add(new THREE.Mesh(face, coat));
  resources.push(face);
  body.add(guardHairs(flank, false, resources, cabinet));
  head.add(guardHairs(skull, true, resources, cabinet));

  const skin = new THREE.MeshStandardMaterial({ color: 0xc28070, roughness: .58 });
  const claw = new THREE.MeshStandardMaterial({ color: 0xf1d3ad, roughness: .42 });
  const whiskers = new THREE.MeshBasicMaterial({ color: 0xb7a59a, toneMapped: false });
  const crease = new THREE.MeshBasicMaterial({ color: 0x523933, toneMapped: false });
  lightWorkshopMaterial(skin, cabinet);
  lightWorkshopMaterial(claw, cabinet, true);
  resources.push(skin, claw, whiskers, crease);
  const tail = buildTail(texture, cabinet, resources);
  body.add(tail);
  const setBlink = buildRatEyes(head, texture, cabinet, resources, fitLidToCheek);

  const nose = new THREE.SphereGeometry(1, 16, 10);
  const noseVertices = nose.getAttribute("position"), noseUV = nose.getAttribute("uv");
  for (let i = 0; i < noseVertices.count; i++) {
    const x = noseVertices.getX(i), y = noseVertices.getY(i);
    noseUV.setXY(i, (403 + 14 * x) / 512, (15 + 9 * y) / 640);
    noseVertices.setXYZ(i, x * (13.8 + y * 2.5), 8.2 + y * 9.7, 259.8 + noseVertices.getZ(i) * 6.6);
  }
  nose.computeVertexNormals();
  head.add(new THREE.Mesh(nose, photo));
  resources.push(nose);
  const muzzleLines: THREE.BufferGeometry[] = [];
  const wires: THREE.BufferGeometry[] = [], footClaws: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    muzzleLines.push(new THREE.SphereGeometry(1, 8, 6).scale(2.4, 1.25, 1.2).translate(side * 5.5, 10, 264.9));
    muzzleLines.push(curved([V(0, 3, 264), V(side * 3, 1, 256), V(side * 9, 0, 250), V(side * 14, -1.5, 242)], 1, .16, 8, 5));
    const ear = pinna(side, photo, resources);
    ears.push(ear);
    head.add(ear);
    for (let i = 0; i < 7; i++) {
      const z = 234 - i * 4 + (i % 2) * 2, y = 7 + (i % 2) * 7 + i * .8;
      const x = cheekSurface(615 + z, 407 - y);
      const spread = 34 - i * 13, rise = i * 6 - 15;
      wires.push(
        curved(
          [
            V(side * (x - .7), y, z), V(side * (x + 15), y + 3 + rise * .15, z + spread * .18),
            V(side * (x + 39), y + 6 + rise * .55, z + spread * .59),
            V(side * (x + 60 + 9 * Math.sin(i * 1.9)), y + rise, z + spread),
          ],
          .77 + .12 * (i % 3),
          0.08,
          9,
          4,
        ),
      );
    }
    const arm = new THREE.Group();
    arm.position.set(side * 78, 326, 74 + (side > 0 ? 15 : 0));
    body.add(arm);
    paws.push(arm);
    const foreleg = curved(
      [V(0, 0, 0), V(side * 10, -31, 22), V(side * 9, -58, 55), V(0, -73, 96), V(side * -3, -70, 138)],
      22,
      0.4,
    );
    const mapped = foreleg.getAttribute("uv");
    for (let i = 0; i < mapped.count; i++) {
      const along = mapped.getX(i),
        across = mapped.getY(i);
      mapped.setXY(i, coatU(false, .39 + .19 * across), coatV(false, 570 - along * 83));
    }
    arm.add(new THREE.Mesh(foreleg, photo));
    resources.push(foreleg);
    if (side > 0) arm.rotation.z = 0.13;
    const paw: THREE.BufferGeometry[] = [
      curved([V(side * -3, -70, 127), V(0, -68, 156), V(0, -63, 177)], 10, .75),
      new THREE.SphereGeometry(1,12,7).scale(13,7.4,17).translate(0,-64,171),
    ];
    const feet: THREE.BufferGeometry[] = [
      curved([V(side * 83, 53, -55), V(side * 104, 19, -20), V(side * 107, 10, 50)], 15, .60),
      new THREE.SphereGeometry(1,12,7).scale(19,9,29).translate(side*107,11,44),
    ];
    const nails: THREE.BufferGeometry[] = [];
    for (let toe = 0; toe < 4; toe++) {
      const d=(toe-1.5)*6.8, l=24-4*Math.abs(toe-1.5);
      const tip = V(d*1.87,-71+Math.abs(d)*.3,177+l);
      paw.push(curved([V(d,-63,169),V(d*1.35,-59,183),V(d*1.59,-63,191),tip],3.74,.64,9,6));
      nails.push(curved([tip,tip.clone().add(V(0,-2,3)),tip.clone().add(V(0,-5,4.5))],2,.09,4,5));
    }
    for (let toe = 0; toe < 5; toe++) {
      const d=(toe-2)*7, l=43-2*Math.pow(toe-2.25,2);
      const end=V(side*(107+d*2.6),5,55+l);
      feet.push(curved([V(side*(107+d*.72),11,44),V(side*(107+d*1.38),9,64),
        V(side*(107+d*2),11,68+l*.32),end],4.6,.65,8,6));
      footClaws.push(curved([end,end.clone().add(V(side*d*.09,-.2,4)),end.clone().add(V(side*d*.2,-3,7))],2.6,.1,4,5));
    }
    merge(body, skin, feet);
    merge(arm, skin, paw);
    merge(arm, claw, nails);
  }
  merge(body, claw, footClaws);
  merge(head, crease, muzzleLines);
  merge(head, whiskers, wires);
  return { rat, head, paws, ears, setBlink, tail };
}
