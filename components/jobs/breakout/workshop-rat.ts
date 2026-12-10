import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Resource } from "./weapons";
import { lightWorkshopMaterial } from "./workshop-light";
import { PartBuilder } from "./office-equipment";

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
  [785, 307, 437, 65],
  [816, 332, 430, 52],
  [845, 353, 420, 37],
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
const clamp = THREE.MathUtils.clamp;

const unit = 1 / 1150;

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
  const cheek = rows === skull ? 7.5 * Math.exp(-(((along - 822) / 48) ** 2) - ((y - 395) / 23) ** 2) : 0;
  return V(Math.sin(a) * (sample(3) + cheek), y, along);
}

// The two photographic projections meet on the cheeks; both are anchored to the pelt.
function peltGeometry(rows: Section[], head: boolean) {
  const vertices: number[] = [],
    uv: number[] = [],
    frontal: number[] = [],
    indices: number[] = [];
  const rings = 36,
    sides = 44,
    originZ = head ? 615 : 530,
    originY = head ? 407 : 847;
  for (let j = 0; j <= rings; j++)
    for (let i = 0; i <= sides; i++) {
      const p = skinAt(rows, j / rings, (i * Math.PI * 2) / sides);
      vertices.push(p.x, originY - p.y, p.z - originZ);
      uv.push(0.5 * clamp((p.z - 240) / 704, 0.003, 0.997), clamp(1 - (p.y - 177) / 704, 0.003, 0.997));
      const fy =
        p.y < 322
          ? THREE.MathUtils.mapLinear(p.y, 260, 322, 0.156, 0.396)
          : p.y < 400
            ? THREE.MathUtils.mapLinear(p.y, 322, 400, 0.396, 0.67)
            : THREE.MathUtils.mapLinear(p.y, 400, 484, 0.67, 0.85);
      frontal.push(
        0.5 + 0.5 * clamp(0.5 + p.x / (head ? 422 : 630), 0.017, 0.983),
        1 - clamp(head ? fy : 0.742 + ((p.y - 292) / 550) * 0.248, 0.015, 0.985),
      );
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
  g.setAttribute("portraitUv", new THREE.Float32BufferAttribute(frontal, 2));
  g.computeVertexNormals();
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

function pinna(side: number, coat: THREE.Texture, resources: Resource[], cabinet: THREE.Group) {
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
      uv.push(0.5 + (0.5 * ((side > 0 ? 323 : 75) + w * 43)) / 400, 1 - (77 - h * 60) / 400);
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
  const material = new THREE.MeshBasicMaterial({ map: coat, side: THREE.DoubleSide, toneMapped: false });
  lightWorkshopMaterial(material, cabinet, true);
  const mesh = new THREE.Mesh(g, material);
  mesh.position.set(side * 67, 124, 2 + (side > 0 ? 14 : 0));
  mesh.rotation.set(-0.22, side * 0.76, side * -0.22);
  resources.push(g, material);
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
  for (let i = 0; i < (head ? 620 : 1180); i++) {
    const t = 0.03 + 0.92 * next(),
      angle = next() * Math.PI * 2,
      p = skinAt(rows, t, angle);
    const normal = V(Math.sin(angle), Math.cos(angle), head ? 0.24 : 0.1).normalize();
    const at = V(p.x, (head ? 407 : 847) - p.y, p.z - (head ? 615 : 530)).addScaledVector(normal, 0.4);
    const len = (head ? 3.7 : 5.5) * (1 + next() * 1.45);
    const tip = at
      .clone()
      .addScaledVector(normal, len * 0.42)
      .add(V(0, -len * 0.35, -len * 0.84));
    const width = 0.32 + 0.48 * next(),
      dx = width * Math.cos(angle),
      dy = -width * Math.sin(angle);
    positions.push(at.x - dx, at.y - dy, at.z, at.x + dx, at.y + dy, at.z + 0.18, tip.x, tip.y, tip.z);
    color.set(next() < 0.76 ? 0x756253 : 0xad9382).multiplyScalar(0.55 + next() * 0.51);
    for (let j = 0; j < 3; j++) colors.push(color.r, color.g, color.b);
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

// Tailored after the site's blue courier cap. The wool uses its original cloth and stitch photography.
function courierCap(photo: THREE.Texture, cabinet: THREE.Group, resources: Resource[]) {
  const cap = new THREE.Group();
  cap.name = "Blue courier cap";
  cap.position.set(0, 128, 56);
  cap.rotation.set(-0.08, -0.08, -0.05);
  const profile = [
    // Radius, height above the headband, and vertical coordinate on the photographed hat.
    [60, 0, 0.72],
    [64, 2, 0.71],
    [65, 13, 0.56],
    [64, 16, 0.535],
    [72, 16, 0.515],
    [80, 23, 0.47],
    [84, 34, 0.397],
    [79, 42, 0.3],
    [66, 51, 0.17],
    [47, 56, 0.109],
    [24, 60, 0.068],
    [0.2, 62, 0.039],
  ];
  const pos: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  const sides = 56;
  for (let row = 0; row < profile.length; row++)
    for (let i = 0; i <= sides; i++) {
      const [radius, h, v] = profile[row],
        a = (i * 2 * Math.PI) / sides,
        x = radius * Math.sin(a),
        z = radius * Math.cos(a);
      pos.push(x, h - 0.055 * z, z * 0.93);
      uv.push(0.5 + (0.395 * x) / 84, 1 - v);
      if (row + 1 < profile.length && i < sides) {
        const j = row * (sides + 1) + i,
          k = j + sides + 1;
        idx.push(j, j + 1, k, j + 1, k + 1, k);
      }
    }
  const wool = new THREE.BufferGeometry();
  wool.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  wool.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  wool.setIndex(idx);
  wool.computeVertexNormals();
  const cloth = new THREE.MeshStandardMaterial({ map: photo, roughness: 0.93, side: THREE.DoubleSide });
  lightWorkshopMaterial(cloth, cabinet, true);
  cap.add(new THREE.Mesh(wool, cloth));
  resources.push(wool, cloth);
  const trim = new PartBuilder(),
    peakPos: number[] = [],
    peakIndices: number[] = [];
  const lip: THREE.Vector3[] = [];
  // The curved peak projects forward and drops slightly over the brow.
  for (let i = 0; i <= 32; i++) {
    const a = (i / 32 - 0.5) * 2.86,
      c = Math.cos(a),
      sn = Math.sin(a);
    for (let j = 0; j < 4; j++) {
      const t = j / 3,
        x = sn * (59 + 15 * c * t),
        z = c * (55 + 44 * c * t),
        y = 2 - 8 * c * t + 1.7 * (1 - sn * sn);
      peakPos.push(x, y, z);
      if (j === 3) lip.push(V(x, y, z));
      if (i < 32 && j < 3) {
        const k = i * 4 + j;
        peakIndices.push(k, k + 1, k + 4, k + 1, k + 5, k + 4);
      }
    }
  }
  const visor = new THREE.BufferGeometry();
  visor.setIndex(peakIndices);
  visor.setAttribute("position", new THREE.Float32BufferAttribute(peakPos, 3));
  visor.computeVertexNormals();
  trim.add(visor, 0x212225, [0, 0, 0]);
  trim.add(curved(lip, 1.4, 0.8, 32, 5), 0x38383a, [0, 0, 0]);
  for (const side of [-1, 1]) {
    trim.add(new THREE.SphereGeometry(1, 12, 8).scale(2.3, 5.9, 5.4), 0xb6a98c, [side * 63, 7, 7]);
  }
  const { geometry } = trim.finish("Leather peak and buttons", 0);
  const leather = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.38 });
  lightWorkshopMaterial(leather, cabinet);
  cap.add(new THREE.Mesh(geometry, leather));
  resources.push(geometry, leather);
  return cap;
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
  head.add(courierCap(capPhoto, cabinet, resources));
  const coat = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
  const portrait = coat.clone(),
    trunk = coat.clone();
  for (const [material, headProjection] of [
    [portrait, true],
    [trunk, false],
  ] as const) {
    material.customProgramCacheKey = () => (headProjection ? "rat-skull" : "rat-flank");
    material.onBeforeCompile = (shader) => {
      const surfaceVars =
        "varying vec2 vPortraitUv; varying float vPortraitMix; varying vec3 vCoatP; varying vec3 vCoatN;\n";
      shader.vertexShader = "attribute vec2 portraitUv; " + surfaceVars + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        "#include <project_vertex>",
        `#include <project_vertex>
      vPortraitUv=portraitUv; vCoatP=position; vCoatN=normal;
      vPortraitMix=` +
          (headProjection
            ? "max(smoothstep(.04,.56,normal.z), smoothstep(.1,.56,-normal.y))*smoothstep(32.,138.,position.z);"
            : "smoothstep(.13,.68,abs(normal.z));"),
      );
      shader.fragmentShader =
        surfaceVars +
        `
        vec2 furTile(vec2 p) {
          vec2 mirrored=abs(fract(p/360.)*2.-1.);
          return vec2(.003,.704)+mirrored*vec2(.144,.29);
        }
      ` +
        shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <map_fragment>",
        `vec4 portrait=mix(texture2D(map,vMapUv),texture2D(map,vPortraitUv),vPortraitMix);
         vec3 n=normalize(vCoatN);
         vec2 tileCoord=abs(n.x)>abs(n.z) ? vec2(vCoatP.z,vCoatP.y) : vec2(vCoatP.x,vCoatP.y);
         if(abs(n.y)>max(abs(n.x),abs(n.z))) tileCoord=vec2(vCoatP.x,vCoatP.z);
         vec4 fibre=texture2D(map,furTile(tileCoord+vec2(.36*vCoatP.y,0.)));
         ` +
          (headProjection
            ? "float edge=.85*smoothstep(.03,.52,-n.y);"
            : "float edge=max(smoothstep(.13,.65,1.-abs(n.x)), 1.-smoothstep(-100.,-40.,vCoatP.z));") +
          "diffuseColor*=mix(portrait,fibre,edge);",
      );
    };
  }
  lightWorkshopMaterial(coat, cabinet, true);
  lightWorkshopMaterial(portrait, cabinet, true);
  lightWorkshopMaterial(trunk, cabinet, true);
  for (const [part, rows, isHead, mat] of [
    [body, flank, false, trunk],
    [body, nape, false, trunk],
    [head, skull, true, portrait],
  ] as const) {
    const g = peltGeometry(rows, isHead);
    part.add(new THREE.Mesh(g, mat));
    if (rows !== nape) part.add(guardHairs(rows, isHead, resources, cabinet));
    resources.push(g);
  }
  resources.push(coat, portrait, trunk);
  for (const side of [-1, 1]) {
    const leg = peltGeometry(haunch, false);
    const hip = new THREE.Mesh(leg, trunk);
    hip.position.x = side * 62;
    body.add(hip);
    resources.push(leg);
  }
  const skin = new THREE.MeshStandardMaterial({ color: 0xa17062, roughness: 0.86 }),
    claw = new THREE.MeshStandardMaterial({ color: 0xd6b99a, roughness: 0.65 });

  const whiskers = new THREE.MeshBasicMaterial({ color: 0x9a867a, toneMapped: false });
  lightWorkshopMaterial(skin, cabinet, true);
  lightWorkshopMaterial(claw, cabinet, true);
  resources.push(skin, claw, whiskers);
  const merge = (parent: THREE.Group, material: THREE.Material, parts: THREE.BufferGeometry[]) => {
    const g = mergeGeometries(parts)!;
    parts.forEach((p) => p.dispose());
    resources.push(g);
    parent.add(new THREE.Mesh(g, material));
  };
  const tailPath = [
    V(8, 74, -170),
    V(43, 37, -217),
    V(89, 16, -222),
    V(135, 7, -193),
    V(159, 5, -127),
    V(153, 5, -49),
    V(145, 6, 29),
    V(167, 6, 81),
  ];
  const tail = curved(tailPath, 11.2, 0.07, 84, 10);
  const v = tail.getAttribute("position"),
    colors = new Float32Array(v.count * 3),
    tint = new THREE.Color();
  for (let i = 0; i < v.count; i++) {
    const ring = Math.floor(i / 11);
    tint.set(i % 11 < 5 ? 0xaf8177 : 0x9d776c).multiplyScalar(0.91 + 0.075 * Math.cos(ring * 2.2));
    tint.toArray(colors, i * 3);
  }
  const tailMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.81 });
  lightWorkshopMaterial(tailMat, cabinet, true);
  tail.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  body.add(new THREE.Mesh(tail, tailMat));
  resources.push(tail, tailMat);
  const eye = new THREE.MeshStandardMaterial({ color: 0x191612, roughness: 0.15 });
  const catchlight = new THREE.MeshBasicMaterial({ color: 0xf5d7a7 });
  const eyeShells: THREE.BufferGeometry[] = [],
    reflections: THREE.BufferGeometry[] = [];
  const nose = new THREE.SphereGeometry(1, 18, 12).scale(10.8, 6.8, 5.8).translate(0, 8, 259);
  const muzzle: THREE.BufferGeometry[] = [nose];
  resources.push(eye, catchlight);
  for (const side of [-1, 1]) {
    eyeShells.push(new THREE.SphereGeometry(1, 18, 12).scale(7.8, 9.0, 10.8).translate(side * 65.6, 82, 131));
    muzzle.push(
      curved(
        [V(side * 67.4, 84, 120), V(side * 69.5, 90, 125), V(side * 68, 90.5, 133), V(side * 64.5, 85, 141)],
        1.5,
        0.32,
        10,
        5,
      ),
    );
    eyeShells.push(new THREE.SphereGeometry(1, 8, 6).scale(2.3, 1.7, 1.7).translate(side * 5.5, 9, 264));
    eyeShells.push(
      curved([V(0, 3, 262), V(side * 3, 1, 256), V(side * 9, 0, 250), V(side * 14, -1.5, 242)], 1.35, 0.16, 8, 5),
    );
    reflections.push(new THREE.SphereGeometry(1.48, 8, 6).translate(side * 71.2, 86.3, 136));
    const ear = pinna(side, texture, resources, cabinet);
    ears.push(ear);
    head.add(ear);
    const wires: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 7; i++) {
      const start = V(side * (23 + i * 1.5), 10 + i * 1.4, 230 - i * 2.4);
      wires.push(
        curved(
          [
            start,
            V(side * (41 + i * 2), 12 + i * 3, 241 - i * 3),
            V(side * (70 + i * 3), 9 + i * 5, 246 - i * 6),
            V(side * (88 + 12 * Math.sin(i * 1.9) + i * 3), -8 + i * 7, 239 - i * 11),
          ],
          0.58,
          0.08,
          9,
          4,
        ),
      );
    }
    merge(head, whiskers, wires);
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
      mapped.setXY(i, 0.73 + 0.072 * Math.cos(across * Math.PI * 2), 0.24 - along * 0.17);
    }
    arm.add(new THREE.Mesh(foreleg, coat));
    resources.push(foreleg);
    if (side > 0) arm.rotation.z = 0.13;
    const paw: THREE.BufferGeometry[] = [curved([V(side * -3, -70, 127), V(0, -68, 156), V(0, -63, 177)], 10, 0.64)];
    const feet: THREE.BufferGeometry[] = [
      curved([V(side * 83, 53, -55), V(side * 96, 16, -22), V(side * 105, 10, 49)], 14, 0.51),
    ];
    const nails: THREE.BufferGeometry[] = [];
    for (let toe = 0; toe < 4; toe++) {
      const d = (toe - 1.5) * 5.2,
        l = 23 - 2.8 * Math.abs(toe - 1.45);
      paw.push(curved([V(d, -63, 169), V(d * 1.4, -61, 180), V(d * 1.8, -68, 177 + l)], 2.8, 0.29, 7, 5));
      feet.push(
        curved(
          [V(side * 105 + d, 10, 36), V(side * 105 + d * 1.4, 7, 56), V(side * 105 + d * 2.2, 6, 56 + l)],
          3.2,
          0.35,
          8,
          5,
        ),
      );
      nails.push(curved([V(d * 1.8, -68, 177 + l), V(d * 1.8, -70, 180 + l)], 1.45, 0.1, 3, 4));
    }
    merge(body, skin, feet);
    merge(arm, skin, paw);
    merge(arm, claw, nails);
  }
  merge(head, eye, eyeShells);
  merge(head, skin, muzzle);
  merge(head, catchlight, reflections);
  return { rat, head, paws, ears };
}
