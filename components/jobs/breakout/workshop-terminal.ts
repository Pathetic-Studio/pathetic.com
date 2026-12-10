import * as THREE from "three";
import { lightWorkshopMaterial } from "./workshop-light";
import { buildWorkshopChassis } from "./workshop-chassis";
import { buildWorkshopCircuitBoard } from "./workshop-circuit-board";
import { buildWorkshopTube } from "./workshop-tube";
import { PartBuilder } from "./office-equipment";
import type { Resource } from "./weapons";

type Point = [number, number, number];
type Build = (part: PartBuilder) => void;
type Corner = [number, number, number, number]; // x, y and half width/height at a given depth

function taper(front: Corner, back: Corner, depth: number, radius: number) {
  const contour = ([x, y, w, h]: Corner, z: number) => {
    const ring: number[][] = [];
    for (const [a, b, start] of [
      [1, 1, 0],
      [-1, 1, 0.5],
      [-1, -1, 1],
      [1, -1, 1.5],
    ]) {
      for (let i = 0; i <= 4; i++) {
        const rad = (start + i * 0.125) * Math.PI;
        ring.push([x + a * (w - radius) + radius * Math.cos(rad), y + b * (h - radius) + radius * Math.sin(rad), z]);
      }
    }
    return ring;
  };
  const f = contour(front, 0),
    r = contour(back, -depth),
    pos: number[] = [];
  const tri = (a: number[], b: number[], c: number[]) => pos.push(...a, ...b, ...c);
  for (let i = 0; i < f.length; i++) {
    const j = (i + 1) % f.length;
    tri([front[0], front[1], 0], f[i], f[j]);
    tri([back[0], back[1], -depth], r[j], r[i]);
    tri(f[j], f[i], r[i]);
    tri(f[j], r[i], r[j]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function pipe(p: PartBuilder, points: Point[], radius: number, color: number) {
  p.add(
    new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(points.map((a) => new THREE.Vector3(...a))),
      points.length * 4,
      radius,
      7,
      false,
    ),
    color,
    [0, 0, 0],
  );
}

function roundedOutline(path: THREE.Path, x: number, y: number, width: number, height: number, r: number) {
  const right = x + width, top = y + height;
  path.moveTo(x + r, y);
  path.lineTo(right - r, y); path.quadraticCurveTo(right, y, right, y + r);
  path.lineTo(right, top - r); path.quadraticCurveTo(right, top, right - r, top);
  path.lineTo(x + r, top); path.quadraticCurveTo(x, top, x, top - r);
  path.lineTo(x, y + r); path.quadraticCurveTo(x, y, x + r, y);
  path.closePath();
}

function roundedHole(shape: THREE.Shape, x: number, y: number, width: number, height: number, radius: number) {
  const hole = new THREE.Path();
  roundedOutline(hole, x, y, width, height, radius);
  shape.holes.push(hole);
}

/** The tapered side panels have open louvres. Both the inner and outer edges of
 * the slots stay visible if the tube is pulled out of the cabinet. */
function miniCabinet(p: PartBuilder) {
  const ivory = 0xd6cbaa;
  for (const side of [-1, 1]) {
    const along = new THREE.Vector3(-side * .026, 0, -.149);
    const length = along.length();
    along.normalize();
    const up = new THREE.Vector3(0, 1, 0);
    const frame = new THREE.Matrix4().makeBasis(along, up, new THREE.Vector3().crossVectors(along, up));
    frame.setPosition(side * .111, 0, .022);
    const panel = new THREE.Shape([
      new THREE.Vector2(0, .007), new THREE.Vector2(length, .021),
      new THREE.Vector2(length, .177), new THREE.Vector2(0, .207),
    ]);
    for (let row = 0; row < 7; row++) {
      const y = .065 + row * .013;
      roundedHole(panel, .032, y, .084, .0065, .0026);
      const louvre = new THREE.BoxGeometry(.081, .0025, .007).rotateX(side * .36);
      louvre.translate(.074, y + .0062, -side * .0015).applyMatrix4(frame);
      p.add(louvre, 0xb8ae90, [0, 0, 0]);
    }
    const sheet = new THREE.ExtrudeGeometry(panel, { depth: .003, bevelEnabled: false, curveSegments: 2 });
    if (side > 0) sheet.translate(0, 0, -.003);
    p.add(sheet.applyMatrix4(frame), ivory, [0, 0, 0]);
  }
  for (const roof of [false, true]) {
    const outline = new THREE.Shape([
      new THREE.Vector2(-.111, -.022), new THREE.Vector2(.111, -.022),
      new THREE.Vector2(.085, .127), new THREE.Vector2(-.085, .127),
    ]);
    const lid = new THREE.ExtrudeGeometry(outline, { depth: .003, bevelEnabled: false }).rotateX(-Math.PI / 2);
    const pos = lid.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      const t = (.022 - pos.getZ(i)) / .149;
      pos.setY(i, pos.getY(i) + (roof ? .204 - .030 * t : .007 + .014 * t));
    }
    lid.computeVertexNormals();
    p.add(lid, roof ? 0xe4dbbd : 0xb5ac91, [0, 0, 0]);
  }
  p.box([.171, .155, .004], [0, .099, -.125], 0xc2baa1, .002);
  p.box([.042, .018, .009], [-.042, .061, -.130], 0x51524c, .002);
  p.box([.029, .010, .004], [-.042, .061, -.135], 0x393c3a);
  p.add(taper([0, 0, .115, .015], [0, 0, .096, .017], .136, .006), 0xcbbf9e, [0, -.001, .031]);
}

function workMat(p: PartBuilder) {
  const x = -.154, z = -.235;
  p.box([.448, .005, .280], [x, .003, z], 0x79452f, .002);
  for (let row = -12; row <= 12; row++) {
    p.box([.432, .002, .005], [x, .006, z + row * .010], row % 2 ? 0x985936 : 0x87452e);
  }
  for (const side of [-1, 1]) {
    p.box([.445, .0025, .007], [x, .0065, z + side * .132], 0xb88349);
    p.box([.006, .0025, .264], [x + side * .216, .0065, z], 0xb88349);
  }
  // Three ochre lozenges run the length of the bound wool mat.
  for (const dx of [-.128, 0, .128]) for (const scale of [1, .65]) {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const width = .058 * scale, depth = .093 * scale;
      p.box([Math.hypot(width, depth), .0016, .0038], [x + dx + sx * width / 2, .0072, z + sz * depth / 2],
        scale === 1 ? 0xc28f54 : 0xb77844, 0, [0, sx * sz * Math.atan2(depth, width), 0]);
    }
  }
}

/** All four assemblies use their own local geometry so the exact visible parts can tumble out. */
export function buildWorkshopSet(
  root: THREE.Group,
  resources: Resource[],
  pantsPrint: THREE.Texture,
) {
  const enamel = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.67 });
  const steel = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .58, metalness: .21 });
  const wool = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .97 });
  const glow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  for (const material of [enamel, steel, wool]) lightWorkshopMaterial(material, root);
  resources.push(enamel, steel, wool, glow);
  const batch = (
    parent: THREE.Group,
    name: string,
    build: Build,
    material: THREE.Material = enamel,
  ) => {
    const p = new PartBuilder();
    build(p);
    const { geometry } = p.finish(name, 0);
    const m = new THREE.Mesh(geometry, material);
    m.name = name;
    m.raycast = () => {};
    parent.add(m);
    resources.push(geometry);
    return m;
  };
  const group = (parent: THREE.Group, name: string) => {
    const out = new THREE.Group();
    out.name = name;
    parent.add(out);
    return out;
  };
  buildWorkshopChassis(root, resources);
  buildWorkshopCircuitBoard(root, resources);
  buildWorkshopTube(root, resources);
  batch(root, "Woven work mat", workMat, wool);
  const lamp = group(root, "Workshop task lamp");
  batch(lamp, "Articulated task lamp", (p) => {
    p.box([0.07, 0.085, 0.038], [0.322, 0.385, -0.459], 0x63594a, 0.006);
    p.box([0.059, 0.059, 0.092], [0.321, 0.393, -0.475], 0x6b644e, 0.007);
    pipe(
      p,
      [
        [0.325, 0.41, -0.422],
        [0.305, 0.46, -0.393],
        [0.29, 0.47, -0.384],
        [0.242, 0.492, -0.354],
        [0.153, 0.536, -0.303],
        [0.112, 0.552, -0.275],
      ],
      0.004,
      0x28282a,
    );
    for (const y of [0.423, 0.44])
      pipe(
        p,
        [
          [0.321, y, -0.44],
          [0.302, y + 0.064, -0.41],
          [0.158, y + 0.119, -0.32],
          [0.115, y + 0.135, -0.275],
        ],
        0.006,
        0xa28e66,
      );
    for (const a of [
      [0.317, 0.437, -0.432],
      [0.304, 0.506, -0.41],
      [0.115, 0.563, -0.275],
    ] as Point[]) {
      p.add(new THREE.CylinderGeometry(0.015, 0.015, 0.019, 14), 0x6c6457, a, [Math.PI / 2, 0, 0]);
    }
    const profile = [
      [0.007, 0.028],
      [0.014, 0.028],
      [0.021, 0.019],
      [0.034, 0.009],
      [0.058, -0.012],
      [0.067, -0.025],
      [0.067, -0.032],
      [0.063, -0.032],
      [0.058, -0.021],
      [0.033, 0],
      [0.014, 0.015],
    ];
    p.add(
      new THREE.LatheGeometry(
        profile.map(([x, y]) => new THREE.Vector2(x, y)),
        32,
      ),
      0x514c40,
      [0.112, 0.54, -0.273],
      [-0.15, 0, -0.2],
    );
  });
  batch(
    lamp,
    "Warm lamp reflector",
    (p) => {
      p.add(
        new THREE.SphereGeometry(1, 18, 10).scale(0.058, 0.01, 0.054),
        0xf9c778,
        [0.107, 0.509, -0.268],
        [-0.13, 0, -0.2],
      );
      p.add(new THREE.SphereGeometry(0.013, 12, 8), 0xffefc4, [0.104, 0.504, -0.266]);
    },
    glow,
  );

  const haloMap = new Uint8Array(32 * 32 * 4);
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 32; x++) {
      const r = Math.hypot(x - 15.5, y - 15.5) / 15.5;
      haloMap.set([255, 255, 255, Math.round(255 * Math.max(0, 1 - r) ** 3)], 4 * (32 * y + x));
    }
  const haloTex = new THREE.DataTexture(haloMap, 32, 32);
  haloTex.magFilter = THREE.LinearFilter;
  haloTex.needsUpdate = true;
  const haloMaterial = new THREE.SpriteMaterial({
    map: haloTex,
    color: 0xffc47e,
    blending: THREE.AdditiveBlending,
    opacity: 0.27,
    depthWrite: false,
    toneMapped: false,
  });
  const halo = new THREE.Sprite(haloMaterial);
  halo.name = "Tungsten bulb glow";
  halo.position.set(0.105, 0.501, -0.25);
  halo.scale.set(0.18, 0.12, 1);
  root.add(halo);
  resources.push(haloTex, haloMaterial);
  const station = group(root, "Terminal assembly");
  // The bench runs straight across the cabinet. Its display faces the operator
  // to the left and its right-hand side faces the broken outer screen.
  station.position.set(0.18, 0, -0.245);
  station.rotation.y = -Math.PI / 2;
  const desk = group(station, "Steel work desk"),
    casing = group(station, "Monitor casing");
  const glass = group(station, "Phosphor tube"),
    keys = group(station, "Miniature keyboard");
  batch(
    desk,
    "Folded steel slab and drawer pedestal",
    (p) => {
      p.box([0.408, 0.017, 0.284], [0, 0.18, 0.014], 0xb9bdab, 0.005);
      p.box([0.4, 0.01, 0.28], [0, 0.169, 0.014], 0x879086, 0.003);
      p.box([0.296, 0.023, 0.011], [-0.025, 0.155, 0.127], 0xa6ada0, 0.002);
      p.box([0.102, 0.158, 0.212], [0.116, 0.088, 0.011], 0x75827a, 0.004);
      for (const z of [-0.087, 0.119]) {
        p.box([0.023, 0.169, 0.022], [-0.172, 0.084, z], 0xb9bdb3, 0.003);
        p.box([0.021, 0.009, 0.021], [-0.172, 0.006, z], 0x555d55, 0.003);
      }
      p.box([0.019, 0.024, 0.213], [-0.172, 0.044, 0.015], 0xa2a89d, 0.002);
      p.box([0.32, 0.035, 0.018], [0, 0.146, -0.09], 0x928b78);
    },
    steel,
  );
  batch(desk, "Drawer faces, catches and paper stack", (p) => {
    for (let i = 0; i < 2; i++) {
      const y = 0.112 - i * 0.067;
      p.box([0.089, 0.058, 0.01], [0.116, y, 0.124], 0x888f86, 0.002);
      p.box([0.032, 0.014, 0.003], [0.119, y - 0.012, 0.131], 0x524f47, 0.001);
      p.box([0.027, 0.009, 0.003], [0.119, y - 0.012, 0.133], 0xc4b9a1, 0.001);
      pipe(
        p,
        [
          [0.09, y + 0.008, 0.129],
          [0.091, y + 0.003, 0.139],
          [0.134, y + 0.003, 0.139],
          [0.138, y + 0.008, 0.128],
        ],
        0.0028,
        0xbbb39a,
      );
    }
    for (let j = 0; j < 4; j++)
      p.box([0.066, 0.0017, 0.045], [0.135, 0.19 + j * 0.002, 0.04], j % 2 ? 0xcaac78 : 0xe6d6b8, 0, [
        0,
        j * 0.074,
        0,
      ]);
  });

  // A stapled field notebook sits behind the keyboard, its blue cover slightly ajar.
  batch(desk, "Spiral service notebook", (p) => {
    p.box([0.097, 0.011, 0.072], [0.14, 0.197, -0.023], 0xc8bca1, 0.002, [0, -0.1, 0]);
    p.box([0.099, 0.003, 0.075], [0.14, 0.204, -0.023], 0x425c60, 0.002, [0, -0.1, 0]);
    p.box([0.042, 0.001, 0.018], [0.147, 0.206, -0.018], 0xdcd4bc, 0, [0, -0.1, 0]);
    for (let i = 0; i < 5; i++) {
      p.add(
        new THREE.TorusGeometry(0.004, 0.0013, 5, 9),
        0x8f928b,
        [0.094, 0.202, -0.049 + i * 0.012],
        [0, Math.PI / 2, 0],
      );
    }
  });
  casing.position.set(0.005, 0.195, -0.03);
  glass.position.copy(casing.position);
  batch(casing, "Tapered ABS cabinet", miniCabinet);
  batch(casing, "Screen fascia", (p) => {
    const face = new THREE.Shape();
    roundedOutline(face, -.111, .004, .222, .203, .009);
    roundedHole(face, -.088, .045, .176, .142, .012);
    roundedHole(face, .065, .015, .023, .012, .003);
    for (let j = 0; j < 5; j++) roundedHole(face, -.088 + j * .009, .014, .004, .015, .0015);
    const bezel = new THREE.ExtrudeGeometry(face, {
      depth: .008, curveSegments: 3, bevelEnabled: true, bevelSize: .0007, bevelThickness: .0012, bevelSegments: 1,
    });
    p.add(bezel, 0xe3d7b6, [0, 0, .022]);
  });
  batch(casing, "Bezel, ventilation slots and controls", (p) => {
    const gasket = new THREE.Shape();
    roundedOutline(gasket, -.089, .044, .178, .144, .011);
    roundedHole(gasket, -.081, .053, .162, .126, .010);
    p.add(new THREE.ExtrudeGeometry(gasket, { depth: .006, bevelEnabled: false, curveSegments: 3 }), 0x6d6855, [0, 0, .026]);
    p.box([.019, .008, .011], [.0765, .021, .030], 0xa99e80, .002, [-.12, 0, 0]);
    for (const x of [-.021, -.002]) {
      p.add(new THREE.CylinderGeometry(.006, .006, .005, 12), 0x817863, [x, .021, .033], [Math.PI / 2, 0, 0]);
      p.box([.0015, .004, .001], [x, .023, .0356], 0xd4ceb0, 0, [0, 0, -.3]);
    }
  });
  // The envelope narrows behind the glass and is visible through the vents.
  batch(glass, "Miniature tube funnel and neck", (p) => {
    p.add(taper([0, .116, .08, .059], [0, .115, .013, .012], .085, .007), 0x4a5150, [0, 0, .016]);
    p.add(new THREE.CylinderGeometry(.012, .012, .031, 12), 0x626b64, [0, .115, -.083], [Math.PI/2, 0, 0]);
    p.add(new THREE.CylinderGeometry(.016, .013, .013, 12), 0x956847, [0, .115, -.072], [Math.PI/2, 0, 0]);
  });
  batch(
    glass,
    "Glass envelope and indicator",
    (p) => {
      p.add(taper([0, 0, 0.085, 0.067], [0, 0, 0.079, 0.058], 0.021, 0.012), 0x192319, [0, 0.116, 0.035]);
      p.add(new THREE.SphereGeometry(0.003, 8, 5), 0x9ce76b, [0.05, 0.021, 0.032]);
    },
    glow,
  );
  // The phosphor itself follows the convex glass. Fine lines merge naturally at room distance.
  const glassFace = new THREE.PlaneGeometry(0.163, 0.125, 16, 12);
  const surface = glassFace.getAttribute("position"),
    coords = glassFace.getAttribute("uv");
  for (let i = 0; i < surface.count; i++) {
    const u = coords.getX(i) * 2 - 1,
      v = coords.getY(i) * 2 - 1;
    surface.setXYZ(
      i,
      surface.getX(i) * (1 - 0.05 * v ** 6),
      surface.getY(i) * (1 - 0.055 * u ** 6),
      0.009 * (1 - u * u) * (1 - v * v),
    );
  }
  const display = new THREE.MeshBasicMaterial({ map: pantsPrint, toneMapped: false });
  display.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      `
      vec2 q=vMapUv;
      float scan=1.-.15*cos(q.y*452.)*(1.-smoothstep(.003,.010,fwidth(q.y)));
      float falloff=1.-.23*dot(2.*q-1.,2.*q-1.);
      float sheen=.035*exp(-30.*abs(q.x+.28*q.y-.35))*q.y;
      diffuseColor.rgb=texture2D(map,q).rgb*(1.18*scan*falloff)+vec3(.23,.47,.40)*sheen;
    `,
    );
  };
  const face = new THREE.Mesh(glassFace, display);
  face.name = "Bowed phosphor display";
  face.position.set(0, 0.116, 0.038);
  face.raycast = () => {};
  glass.add(face);
  resources.push(glassFace, display);
  keys.position.set(0, 0.198, 0.113);
  keys.rotation.x = 0.115;
  batch(
    keys,
    "Keyboard wedge",
    (p) => p.add(taper([0, 0, 0.106, 0.01], [0, 0.005, 0.099, 0.009], 0.08, 0.005), 0xc5b38f, [0, 0, 0.035]),
  );
  batch(keys, "Sculpted keycaps", (p) => {
    for (let row = 0; row < 4; row++)
      for (let col = 0; col < 11; col++) {
        if (row === 3 && col >= 3 && col <= 8) continue;
        p.box(
          [0.013, 0.009, 0.012],
          [(col - 5) * 0.017 + (row % 2) * 0.002, 0.015, -0.033 + row * 0.017],
          col === 0 ? 0xa28c6b : 0xc6b596,
          0.002,
        );
      }
    p.box([0.094, 0.009, 0.012], [0.009, 0.015, 0.018], 0xe4cda4, 0.002);
  });
  batch(keys, "Wired mouse and keyboard lead", (p) => {
    // Positions are relative to the keyboard, including the thin desk pad.
    p.box([0.066, 0.0018, 0.083], [0.168, -0.001, -0.004], 0x64695c, 0.003);
    p.add(taper([0, 0, 0.02, 0.005], [0, 0, 0.015, 0.004], 0.05, 0.003), 0x625e50, [0.166, 0.005, 0.018]);
    p.add(taper([0, 0, 0.019, 0.006], [0, 0, 0.014, 0.004], 0.046, 0.004), 0xc8bba1, [0.166, 0.01, 0.017]);
    for (const dx of [-0.0077, 0.0077])
      p.box([0.014, 0.003, 0.022], [0.166 + dx, 0.0147, -0.015], 0xe0d6bb, 0.0018, [-0.08, 0, 0]);
    p.box([0.005, 0.004, 0.01], [0.166, 0.005, -0.034], 0x706c5f, 0.0015);
    pipe(
      p,
      [
        [0.165, 0.005, -0.033],
        [0.169, 0.004, -0.06],
        [0.15, 0.009, -0.084],
        [0.126, 0.007, -0.094],
        [0.111, 0.008, -0.141],
      ],
      0.0023,
      0x625e51,
    );
    pipe(
      p,
      [
        [-0.078, 0.005, -0.04],
        [-0.091, 0.008, -0.068],
        [-0.083, 0.007, -0.099],
        [-0.058, 0.007, -0.114],
      ],
      0.003,
      0x777061,
    );
  });
  // Baked contact shadows keep the small feet, desk and cabinet grounded without shadow maps.
  const footprint = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    vertexShader:
      "varying vec2 screenUv;void main(){screenUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader:
      "varying vec2 screenUv;void main(){float r=length(2.*screenUv-1.);gl_FragColor=vec4(.075,.046,.020,.54*(1.-smoothstep(.22,1.,r)));}",
  });
  const patch = new THREE.PlaneGeometry(1, 1);
  for (const [x, y, z, w, d] of [
    [-0.17, 0.012, -0.245, 0.39, 0.25],
    [station.position.x, 0.011, station.position.z, 0.305, 0.415],
  ]) {
    const m = new THREE.Mesh(patch, footprint);
    m.position.set(x, y, z);
    m.rotation.x = -Math.PI / 2;
    m.scale.set(w, d, 1);
    if (x < 0) m.name = "Rat contact shadow";
    m.raycast = () => {};
    root.add(m);
  }
  resources.push(footprint, patch);
}
