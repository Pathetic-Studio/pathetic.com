import * as THREE from "three";
import { lightWorkshopMaterial } from "./workshop-light";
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

function swatch(geometry: THREE.BufferGeometry, tile: number) {
  const pos = geometry.getAttribute("position"),
    normal = geometry.getAttribute("normal"),
    box = geometry.boundingBox!;
  const size = box.getSize(new THREE.Vector3()),
    uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = (pos.getX(i) - box.min.x) / (size.x || 1),
      y = (pos.getY(i) - box.min.y) / (size.y || 1),
      z = (pos.getZ(i) - box.min.z) / (size.z || 1);
    const side = Math.abs(normal.getX(i)) > 0.72,
      top = Math.abs(normal.getY(i)) > 0.72;
    uv[i * 2] = ((tile % 4) + 0.008 + 0.984 * (side ? 1 - z : x)) / 4;
    uv[i * 2 + 1] = (1 - Math.floor(tile / 4) + 0.008 + 0.984 * (top ? 1 - z : y)) / 2;
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

/** All four assemblies use their own local geometry so the exact visible parts can tumble out. */
export function buildWorkshopSet(
  root: THREE.Group,
  atlas: THREE.Texture,
  resources: Resource[],
  interior: THREE.Texture,
  pantsPrint: THREE.Texture,
) {
  const enamel = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.67 });
  const worn = new THREE.MeshStandardMaterial({ map: atlas, vertexColors: true, roughness: 0.84 });
  const glow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  lightWorkshopMaterial(enamel, root);
  lightWorkshopMaterial(worn, root);
  resources.push(enamel, worn, glow);
  const batch = (
    parent: THREE.Group,
    name: string,
    build: Build,
    tile?: number,
    material: THREE.Material = tile === undefined ? enamel : worn,
  ) => {
    const p = new PartBuilder();
    build(p);
    const { geometry } = p.finish(name, 0);
    if (tile !== undefined) swatch(geometry, tile);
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
  // Inside the screen the liner follows the tapered CRT walls. Each plane uses
  // its own region of the same photographed chamber; the soldered parts have depth.
  buildCabinetLiner(root, interior, resources);
  batch(root, "Woven work mat", (p) => p.box([0.448, 0.006, 0.28], [-0.154, 0.003, -0.235], 0xd8c6a4, 0.002), 1);
  batch(root, "Articulated task lamp", (p) => {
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
    root,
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
    undefined,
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
      p.box([0.408, 0.017, 0.284], [0, 0.18, 0.014], 0xe5e3cf, 0.005);
      p.box([0.4, 0.01, 0.28], [0, 0.169, 0.014], 0x879086, 0.003);
      p.box([0.296, 0.023, 0.011], [-0.025, 0.155, 0.127], 0xa6ada0, 0.002);
      p.box([0.102, 0.158, 0.212], [0.116, 0.088, 0.011], 0xcfc8b8, 0.004);
      for (const z of [-0.087, 0.119]) {
        p.box([0.023, 0.169, 0.022], [-0.172, 0.084, z], 0xb9bdb3, 0.003);
        p.box([0.021, 0.009, 0.021], [-0.172, 0.006, z], 0x555d55, 0.003);
      }
      p.box([0.019, 0.024, 0.213], [-0.172, 0.044, 0.015], 0xa2a89d, 0.002);
      p.box([0.32, 0.035, 0.018], [0, 0.146, -0.09], 0x928b78);
    },
    2,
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
  batch(
    casing,
    "Tapered ABS cabinet",
    (p) => {
      p.add(taper([0, 0.107, 0.111, 0.1], [0, 0.099, 0.085, 0.078], 0.149, 0.012), 0xfff0d0, [0, 0, 0.022]);
      p.add(taper([0, 0, 0.115, 0.015], [0, 0, 0.096, 0.017], 0.136, 0.006), 0xe8d6b1, [0, -0.001, 0.031]);
      p.box([0.198, 0.175, 0.011], [0, 0.11, 0.025], 0xb3a582, 0.011);
    },
    3,
  );
  // Photograph the age marks and silkscreen of the front fascia independently of
  // the sides; the bowed glass and the switches project out of this surface.
  batch(casing, "Screen fascia", (p) => p.add(new THREE.PlaneGeometry(0.208, 0.178), 0xfaf4e5, [0, 0.112, 0.031]), 4);
  batch(casing, "Bezel, ventilation slots and controls", (p) => {
    p.add(taper([0, 0, 0.091, 0.075], [0, 0, 0.094, 0.078], 0.006, 0.012), 0x514d36, [0, 0.116, 0.032]);
    p.box([0.05, 0.007, 0.003], [-0.053, 0.014, 0.025], 0x5d574e, 0.001);
    p.box([0.014, 0.01, 0.005], [0.078, 0.014, 0.03], 0xafa78a, 0.002);
    for (let j = 0; j < 7; j++) {
      p.box([0.007, 0.006, 0.003], [-0.087 + j * 0.01, 0.015, 0.032], 0x817862, 0.001);
    }
    for (let j = 0; j < 5; j++) {
      p.box([0.002, 0.006, 0.058], [0.103 - j * 0.0003, 0.102 - j * 0.012, -0.024], 0x463e30, 0.001, [0, 0.16, 0]);
      p.box([0.003, 0.002, 0.059], [0.104 - j * 0.0003, 0.098 - j * 0.012, -0.024], 0xc9b997, 0.001, [0, 0.16, 0]);
    }
  });
  batch(
    glass,
    "Glass envelope and indicator",
    (p) => {
      p.add(taper([0, 0, 0.085, 0.067], [0, 0, 0.079, 0.058], 0.021, 0.012), 0x192319, [0, 0.116, 0.035]);
      p.add(new THREE.SphereGeometry(0.0036, 8, 5), 0x9ce76b, [0.05, 0.014, 0.03]);
    },
    undefined,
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
    3,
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

/** A single draw for the rear PCB, both cheeks, the ceiling and the metal floor.
 * The relief is indexed in the image's coordinates so ICs and standoffs keep
 * their silhouettes and reveal their sides as the monitor moves. */
function buildCabinetLiner(root: THREE.Group, texture: THREE.Texture, resources: Resource[]) {
  const positions: number[] = [],
    uvs: number[] = [],
    indices: number[] = [];
  type CornerUV = [x: number, y: number, z: number, u: number, v: number];
  const front: CornerUV[] = [
    [-0.491, -0.014, -0.012, 0, 1],
    [0.491, -0.014, -0.012, 1, 1],
    [0.491, 0.768, -0.012, 1, 0],
    [-0.491, 0.768, -0.012, 0, 0],
  ];
  const rear: CornerUV[] = [
    [-0.34, -0.011, -0.532, 0.129, 0.76],
    [0.34, -0.011, -0.532, 0.873, 0.76],
    [0.34, 0.625, -0.532, 0.873, 0.106],
    [-0.34, 0.625, -0.532, 0.129, 0.106],
  ];
  const chips = [
    [296, 117, 405, 157],
    [230, 217, 345, 244],
    [274, 275, 370, 308],
    [414, 285, 498, 311],
  ];
  const ramp = THREE.MathUtils.smoothstep;
  const relief = (u: number, v: number) => {
    const x = 700 * u,
      y = 525 * v;
    const board = ramp(Math.min(x - 122, 593 - x, y - 79, 367 - y), -2, 3);
    let bump = board * 0.018;
    for (const [x0, y0, x1, y1] of chips) bump += 0.021 * ramp(Math.min(x - x0, x1 - x, y - y0, y1 - y), -1, 3);
    for (const [cx, cy, radius] of [
      [232, 158, 22],
      [476, 208, 23],
      [138, 102, 10],
      [578, 102, 10],
      [579, 348, 10],
      [135, 347, 11],
    ]) {
      const r = Math.hypot(x - cx, y - cy) / radius;
      bump += 0.026 * (1 - ramp(r, 0.77, 1.07));
    }
    const winding = Math.hypot(x - 180, y - 244);
    return bump + 0.034 * Math.exp(-((winding - 28) ** 2) / 95);
  };
  const plane = (q: CornerUV[], nx: number, ny: number, isBack = false) => {
    const first = positions.length / 3;
    for (let j = 0; j <= ny; j++)
      for (let i = 0; i <= nx; i++) {
        const t = i / nx,
          s = j / ny;
        const coord = (k: number) =>
          (1 - s) * ((1 - t) * q[0][k] + t * q[1][k]) + s * ((1 - t) * q[3][k] + t * q[2][k]);
        const u = coord(3),
          v = coord(4);
        positions.push(coord(0), coord(1), coord(2) + (isBack ? relief(u, v) : 0));
        uvs.push(u, 1 - v);
        if (i < nx && j < ny) {
          const a = first + j * (nx + 1) + i,
            b = a + nx + 1;
          indices.push(a, a + 1, b, a + 1, b + 1, b);
        }
      }
  };
  plane(rear, 88, 64, true);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    plane([front[i], front[j], rear[j], rear[i]], 4, 10);
  }
  const geo = new THREE.BufferGeometry();
  geo.setIndex(indices);
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    toneMapped: false,
    side: THREE.DoubleSide,
    color: 0xe2dcd5,
  });
  const liner = new THREE.Mesh(geo, material);
  liner.name = "Recessed steel chassis and populated circuit board";
  root.add(liner);
  resources.push(geo, material);
}
