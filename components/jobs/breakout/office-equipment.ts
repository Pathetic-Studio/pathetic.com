import * as THREE from "three";
import { Box, Vec3, type Body } from "cannon-es";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { CopierPrintRun } from "./copier-print-run";
import type { OfficeDestruction } from "./destruction";
import { createStereoWaves, SPEAKER_X, SPEAKER_Y } from "./stereo-waves";
import type { Resource } from "./weapons";

type XYZ = [number, number, number];
type AtlasRect = readonly [number, number, number, number];
type PartShape = "hollow";
type Piece = {
  name: string;
  geometry: THREE.BufferGeometry;
  center: THREE.Vector3;
  half: THREE.Vector3;
  mass: number;
  volumes?: THREE.Box3[];
  children?: Piece[];
  body?: Body;
};
type Machine = {
  mesh: THREE.Mesh;
  body: Body;
  center: THREE.Vector3;
  fragments: Piece[];
  broken: boolean;
};

/** Bake the details into one draw per intact object. Loose parts enter the physics world on impact. */
export class PartBuilder {
  private surfaces: THREE.BufferGeometry[] = [];
  constructor(private readonly printed = false) {}
  add(geometry: THREE.BufferGeometry, color: number, at: XYZ, rotation: XYZ = [0, 0, 0], label?: AtlasRect) {
    geometry.rotateX(rotation[0]);
    geometry.rotateY(rotation[1]);
    geometry.rotateZ(rotation[2]);
    geometry.translate(...at);
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    if (flat !== geometry) geometry.dispose();
    if (this.printed) {
      const [x, y, w, h] = label ?? [772, 260, 248, 248];
      const uv = flat.getAttribute("uv");
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, (x + THREE.MathUtils.clamp(uv.getX(i), 0, 1) * w) / 1024,
          1 - (y + (1 - THREE.MathUtils.clamp(uv.getY(i), 0, 1)) * h) / 512);
      }
      if (label) flat.userData.decal = true;
    } else flat.deleteAttribute("uv");
    const tint = new THREE.Color(color),
      colors = new Float32Array(flat.getAttribute("position").count * 3);
    for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i);
    flat.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    this.surfaces.push(flat);
  }
  box(size: XYZ, at: XYZ, color: number, radius = 0, rotation: XYZ = [0, 0, 0]) {
    const geometry = radius
      ? new RoundedBoxGeometry(...size, 1, radius)
      : new THREE.BoxGeometry(...size);
    this.add(geometry, color, at, rotation);
  }
  disc(radius: number, depth: number, at: XYZ, color: number, rotation: XYZ = [0, 0, 0]) {
    this.add(new THREE.CylinderGeometry(radius, radius, depth, 20), color, at, rotation);
  }
  decal(label: AtlasRect, width: number, height: number, at: XYZ, rotation: XYZ = [0, 0, 0]) {
    this.add(new THREE.PlaneGeometry(width, height), 0xffffff, at, rotation, label);
  }
  plate(outline: number[][], depth: number, z: number, color: number) {
    const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
    this.add(new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }), color, [0, 0, z], [0, 0, 0]);
  }
  finish(name: string, mass: number, shape?: PartShape): Piece {
    const geometry = mergeGeometries(this.surfaces)!;
    const piece = makePiece(name, geometry, mass);
    if (shape === "hollow") {
      piece.volumes = this.surfaces.filter(surface => !surface.userData.decal).map(surface => {
        surface.computeBoundingBox();
        return surface.boundingBox!;
      });
    }
    for (const surface of this.surfaces) surface.dispose();
    return piece;
  }
}
function makePiece(name: string, geometry: THREE.BufferGeometry, mass: number): Piece {
  geometry.computeBoundingBox();
  const center = geometry.boundingBox!.getCenter(new THREE.Vector3());
  const half = geometry.boundingBox!.getSize(new THREE.Vector3()).multiplyScalar(.5)
    .max(new THREE.Vector3(.01, .007, .01));
  return { name, mass, geometry, center, half };
}
function assembly(name: string, children: Piece[]): Piece {
  const geometry = mergeGeometries(children.map(p => p.geometry))!;
  const piece = makePiece(name, geometry, children.reduce((mass, p) => mass + p.mass, 0));
  piece.children = children;
  // Keep empty space inside an assembly. A solid cabinet collider would eject
  // every drawer and circuit inside it on the first simulation step.
  piece.volumes = children.flatMap(p => p.volumes ?? [
    new THREE.Box3().setFromCenterAndSize(p.center, p.half.clone().multiplyScalar(2)),
  ]);
  return piece;
}
function part(name: string, mass: number, draw: (p: PartBuilder) => void, shape?: PartShape) {
  const p = new PartBuilder();
  draw(p);
  return p.finish(name, mass, shape);
}
const front: XYZ = [Math.PI / 2, 0, 0];

const copierMarks = {
  console: [8, 8, 680, 272], vents: [704, 8, 306, 166], tray1: [8, 304, 140, 58],
  tray2: [160, 304, 140, 58], badge: [318, 304, 246, 58], originals: [574, 298, 166, 88],
} as const satisfies Record<string, AtlasRect>;

function moldedProfile(shape: THREE.Shape, depth: number, edge: number) {
  return new THREE.ExtrudeGeometry(shape, { depth: depth - edge * 2, curveSegments: 5,
    bevelEnabled: true, bevelThickness: edge, bevelSize: edge, bevelSegments: 2 });
}

function copier() {
  const resin = 0xc3c1b8, light = 0xd9d7cd, edge = 0xa8a9a0, graphite = 0x3d4240, rubber = 0x272c2b;
  const molded = (name: string, mass: number, draw: (p: PartBuilder) => void, shape?: PartShape) => {
    const p = new PartBuilder(true);
    draw(p);
    return p.finish(name, mass, shape);
  };
  const drawer = (upper: boolean) => {
    const bottom = upper ? .441 : .179, top = upper ? .698 : .433;
    return molded(upper ? "Upper paper drawer" : "Lower paper drawer", upper ? 1.2 : 1.6, p => {
      p.box([.755, .026, .51], [0, bottom + .028, .063], edge);
      for (const side of [-1, 1]) {
        p.box([.018, .086, .49], [side * .366, bottom + .067, .063], graphite);
        p.box([.022, .012, .47], [side * .38, bottom + .048, .063], 0xb2b4ad);
      }
      // The shallow U is cut into the face: a finger can actually reach under the overhanging lip.
      const face = new THREE.Shape();
      face.moveTo(-.4, bottom); face.lineTo(.4, bottom); face.lineTo(.4, top); face.lineTo(.158, top);
      face.bezierCurveTo(.135, top, .133, top - .043, .096, top - .047);
      face.lineTo(-.096, top - .047); face.bezierCurveTo(-.133, top - .043, -.135, top, -.158, top);
      face.lineTo(-.4, top); face.closePath();
      p.add(moldedProfile(face, .062, .006), upper ? light : resin, [0, 0, .348]);
      p.box([.332, .059, .026], [0, top - .021, .345], 0x5f645d, .008);
      p.box([.292, .012, .038], [0, top - .002, .374], edge, .004);
      p.decal(upper ? copierMarks.tray1 : copierMarks.tray2, .087, .036, [-.31, bottom + .058, .4061]);
    }, "hollow");
  };
  const pieces = [
    assembly("Copier cabinet", [
      molded("Copier wheelbase", 6, p => {
        p.box([.812, .094, .654], [0, .125, .006], graphite, .018);
        for (const x of [-.33, .33]) for (const z of [-.256, .25]) {
          p.disc(.061, .062, [x, .061, z], rubber, [0, 0, Math.PI / 2]);
          p.box([.067, .046, .083], [x, .092, z - .015], 0x575c56, .007);
        }
      }),
      ...[-1, 1].map(side => {
        const name = side < 0 ? "Copier left panel" : "Copier vented panel";
        // Both castings share this tear. It exposes a stepped plastic fracture
        // and the retention tabs on their backs when a side takes a direct hit.
        const seam = [[-.328,.46],[-.19,.432],[-.151,.457],[-.104,.398],[-.07,.409],[.073,.349],[.104,.368],[.214,.315],[.357,.30]];
        return assembly(name, [false, true].map(upper => molded(name + (upper ? " upper shell" : " lower shell"), upper ? .79 : .51, p => {
          const cheek = new THREE.Shape();
          cheek.moveTo(...seam[0] as [number, number]);
          for (const [z,y] of seam.slice(1)) cheek.lineTo(z,y);
          if (upper) {
            cheek.lineTo(.357,.728); cheek.quadraticCurveTo(.357,.758,.287,.766);
            cheek.bezierCurveTo(.15,.778,-.071,.789,-.093,.875);
            cheek.lineTo(-.112,1.035); cheek.lineTo(-.328,1.035);
          } else {
            cheek.lineTo(.357,.168); cheek.lineTo(-.328,.168);
          }
          cheek.closePath();
          p.add(moldedProfile(cheek, .046, .002), resin, [side * .424 + .018, 0, 0], [0,-Math.PI/2,0]);
          const inside = side*.390;
          for (const z of [-.235,.22]) {
            p.box([.020,.035,.052], [inside, upper ? .57 : .25, z], edge, .003);
            p.box([.012,.064,.012], [inside, upper ? .61 : .28, z], light);
          }
          if (upper) p.decal(copierMarks.vents, .34, .168, [side < 0 ? -.450 : .445,.594,-.062], [0,side*Math.PI/2,0]);
        })));
      }),
      molded("Copier rear panel", 1.4, p => {
        p.box([.81, .856, .054], [0, .598, -.314], edge, .011);
        p.box([.77, .209, .076], [0, .892, -.233], graphite, .01);
        p.box([.75, .11, .032], [0, .752, -.176], rubber, .007);
      }),
    ]),
    drawer(false), drawer(true),
    molded("Paper feed shaft", .19, p => {
      p.disc(.012, .72, [0, .862, -.151], 0xa8a49a, [0, 0, Math.PI / 2]);
      for (const x of [-.24, -.10, .10, .24]) {
        p.disc(.033, .052, [x,.862,-.151], rubber, [0,0,Math.PI/2]);
        p.disc(.025, .044, [x,.807,-.151], graphite, [0,0,Math.PI/2]);
      }
      p.disc(.042, .025, [.341,.862,-.151], 0xd5cbb8, [0,0,Math.PI/2]);
    }),
    molded("Fuser heater and drive", .71, p => {
      p.box([.50,.066,.103], [-.027,.947,-.178], graphite,.008);
      p.disc(.027,.45, [-.041,.934,-.113], 0xb8794d, [0,0,Math.PI/2]);
      p.box([.082,.089,.104], [.265,.944,-.175], edge,.009);
      for (const [x,y,r] of [[.244,.948,.026],[.276,.928,.018],[.286,.966,.014]]) {
        p.disc(r,.014,[x,y,-.113],0xd7c99e,front);
        p.disc(r*.33,.015,[x,y,-.112],0x747677,front);
      }
    }),
    molded("Toner cartridge", .54, p => {
      p.box([.62, .077, .119], [0, .731, -.108], graphite, .015);
      p.disc(.039, .55, [0, .745, -.035], 0x637e73, [0, 0, Math.PI / 2]);
      for (const x of [-.287, .287]) p.disc(.049, .023, [x, .745, -.035], rubber, [0, 0, Math.PI / 2]);
    }),
    assembly("Scanner deck and controls", [
      molded("Scanner bed", 2.1, p => {
        p.box([.906, .035, .67], [-.008, 1.014, -.004], graphite, .013);
        p.box([.969, .093, .733], [-.008, 1.071, .003], light, .025);
        p.box([.791, .008, .55], [-.038, 1.119, -.035], graphite, .008);
        p.decal(copierMarks.badge, .15, .035, [-.319, 1.068, .3703]);
      }),
      assembly("Scanner glass", [
        [[-.415,-.298],[-.11,-.298],[-.05,-.08],[-.16,.08],[-.415,.228]],
        [[-.11,-.298],[.338,-.298],[.338,-.12],[-.05,-.08]],
        [[-.05,-.08],[.338,-.12],[.338,.228],[.08,.228],[-.16,.08]],
        [[-.415,.228],[-.16,.08],[.08,.228]],
      ].map((corners, i) => molded("Platen glass shard " + (i + 1), .15, p => {
        const shape = new THREE.Shape(corners.map(([x, z]) => new THREE.Vector2(x, -z)));
        p.add(new THREE.ExtrudeGeometry(shape, { depth: .006, bevelEnabled: false }), 0x698c88, [0, 1.122, 0], [-Math.PI / 2, 0, 0]);
      }))),
      molded("Copier keypad", .37, p => {
        const tilt = -.99, normalY = -Math.sin(tilt), normalZ = Math.cos(tilt);
        p.box([.445, .178, .059], [.209, 1.076, .383], edge, .018, [tilt, 0, 0]);
        p.decal(copierMarks.console, .418, .158, [.209, 1.076 + .031 * normalY, .383 + .031 * normalZ], [tilt, 0, 0]);
      }),
    ]),
    assembly("Copier document feeder", [
      molded("Scanner lid", 1.05, p => {
        p.box([.853, .027, .592], [-.042, 1.144, -.045], 0x787a73, .012);
        p.box([.879, .055, .614], [-.037, 1.173, -.048], light, .018);
        for (const x of [-.31, .245]) p.box([.105, .067, .081], [x, 1.147, -.326], graphite, .01);
      }),
      molded("Feeder cover", .68, p => {
        // Rounded belt housing at one end, with an open throat beneath the sloping input tray.
        const hood = new THREE.Shape();
        hood.moveTo(-.454, 1.202); hood.lineTo(-.454, 1.296);
        hood.bezierCurveTo(-.454, 1.367, -.423, 1.399, -.343, 1.401);
        hood.lineTo(-.28, 1.401); hood.bezierCurveTo(-.203, 1.401, -.186, 1.363, -.157, 1.318);
        hood.bezierCurveTo(-.123, 1.28, -.084, 1.272, -.048, 1.266);
        hood.lineTo(-.05, 1.237); hood.lineTo(-.147, 1.231); hood.lineTo(-.173, 1.202); hood.closePath();
        p.add(moldedProfile(hood, .461, .012), resin, [0, 0, -.307]);
        const cap = moldedProfile(hood, .009, .002);
        cap.translate(.255, -1.301, 0).scale(.94, .92, 1).translate(-.255, 1.301, 0);
        p.add(cap, 0xb6b7af, [0, 0, .146]);
        p.box([.107, .027, .014], [-.334, 1.275, .151], graphite, .006);
        p.box([.084, .013, .017], [-.334, 1.282, .156], edge, .004);
        p.disc(.032, .314, [-.12, 1.228, -.074], rubber, [Math.PI / 2, 0, 0]);
        p.box([.229, .019, .354], [-.055, 1.206, -.078], graphite, .007);
      }),
      molded("Feeder paper guide", .24, p => {
        const slope = .226;
        p.box([.513, .026, .396], [.091, 1.281, -.078], edge, .009, [0, 0, slope]);
        p.box([.458, .010, .271], [.10, 1.302, -.076], 0xe4e3da, .004, [0, 0, slope]);
        for (const z of [-.222, .066]) p.box([.144, .043, .012], [.037, 1.299, z], resin, .006, [0, 0, slope]);
        p.decal(copierMarks.originals, .082, .042, [.249, 1.333, .096], [-Math.PI / 2, 0, slope]);
      }),
    ]),
    molded("Copier output tray", .65, p => {
      p.box([.858, .054, .647], [-.002, .736, .034], resin, .014);
      p.box([.707, .026, .439], [-.014, .777, .086], graphite, .009, [-.08, 0, 0]);
      p.box([.55, .013, .105], [-.031, .794, .348], 0x565c57, .005, [-.08, 0, 0]);
    }),
  ];
  return pieces;
}

function radio() {
  const black = 0x393b3c,
    silver = 0xa8a9a3;
  const seam = [[-.018,.025],[.023,.105],[-.028,.163],[.018,.219],[-.012,.329]];
  const pieces = [
    part("Radio left fascia", .22, p => p.plate([[-.312,.025], ...seam, [-.312,.329],[-.324,.317],[-.324,.037]], .024, .055, black)),
    part("Radio right fascia", .23, p => p.plate([...seam].reverse().concat([[.312,.025],[.324,.037],[.324,.317],[.312,.329]]), .024, .055, black)),
    part("Radio rear casing", .53, p => {
      p.box([.648, .304, .022], [0, .177, -.071], black, .01);
      for (const x of [-.312, .312]) p.box([.024, .27, .137], [x, .177, 0], black, .01);
      p.box([.625, .025, .145], [0, .038, 0], black, .01);
      for (const x of [-.227, .227]) p.box([.08, .017, .102], [x, .014, 0], 0x272a29, .004);
    }, "hollow"),
    part("Radio push-button rail", .13, p => {
      p.box([.625, .025, .145], [0, .316, 0], black, .01);
      for (let k = 0; k < 6; k++)
        p.box([.028, .017, .042], [-.092 + k * .034, .337, .039], k === 5 ? 0xad594b : silver, .003);
    }),
    part("Radio cassette", .09, p => {
      p.box([.188,.122,.02], [0,.135,.088], 0x535653, .006);
      p.box([.159,.067,.007], [0,.148,.101], 0xc4bc9d, .004);
      p.box([.052,.028,.008], [0,.146,.106], 0x38332f);
      for (const x of [-.05,.05]) {
        p.disc(.021,.006,[x,.146,.108],0x292a28,front);
        p.disc(.010,.006,[x,.146,.112],0xddd6be,front);
      }
    }),
    part("Radio tuning dial", .09, p => {
      p.box([0.312, 0.04, 0.016], [0, 0.267, 0.086], 0x263730, 0.005);
      for (let k = 0; k < 20; k++)
        p.box(
          [0.003, k % 4 === 0 ? 0.018 : 0.009, 0.001],
          [-0.139 + k * 0.014, 0.267, 0.095],
          0xc7caae,
        );
      p.box([0.004, 0.025, 0.003], [0.042, 0.267, 0.097], 0xee8660);
    }),
    part("Radio circuit board", .08, p => {
      p.box([.29, .145, .009], [0, .19, .016], 0x395c49, .004);
      p.box([.064, .032, .012], [-.045, .21, .026], 0x292c2a);
      for (let i = 0; i < 5; i++)
        p.box([.11 - i * .012, .002, .002], [.051, .16 + i * .013, .022], 0xc4a373);
    }),
    part("Radio battery cover", .055, p => p.box([.21, .068, .012], [0, .083, -.084], 0x4b4c49, .005)),
    ...[-1, 1].map((side) => part(side < 0 ? "Radio battery A" : "Radio battery B", .044, p => {
      const x = side * .048;
      p.disc(.019, .084, [x, .081, -.040], 0x6f684c, [0, 0, Math.PI / 2]);
      p.disc(.019, .019, [x + .032, .081, -.040], 0xbbb6a2, [0, 0, Math.PI / 2]);
    })),
    ...[-1, 1].map((side) =>
      part("Radio speaker " + (side < 0 ? "left" : "right"), 0.17, (p) => {
        const x = side * SPEAKER_X;
        p.disc(0.087, 0.018, [x, SPEAKER_Y, 0.09], silver, front);
        p.disc(0.079, 0.021, [x, SPEAKER_Y, 0.101], 0x222625, front);
        for (let i = -4; i <= 4; i++)
          p.box(
            [2 * Math.sqrt(0.074 ** 2 - (i * 0.015) ** 2), 0.004, 0.004],
            [x, SPEAKER_Y + i * 0.015, 0.113],
            0x565955,
          );
        p.disc(0.021, 0.005, [x, 0.255, 0.087], 0x7d817b, front);
      }),
    ),
    part("Radio carry handle", 0.14, (p) => {
      for (const x of [-0.228, 0.228]) p.box([0.02, 0.111, 0.021], [x, 0.371, -0.023], silver, 0.004);
      p.box([0.477, 0.028, 0.031], [0, 0.43, -0.023], 0x50524f, 0.007);
    }, "hollow"),
    part("Radio aerial", .033, p => p.disc(.005, .33, [-.2, .467, -.064], silver, [0, 0, .42])),
  ];
  return pieces;
}

function cassetteWithLooseTape(cassette: THREE.BufferGeometry) {
  const strip = new THREE.Shape([
    new THREE.Vector2(-.005, -.0007), new THREE.Vector2(.005, -.0007),
    new THREE.Vector2(.005, .0007), new THREE.Vector2(-.005, .0007),
  ]);
  const path = new THREE.CatmullRomCurve3([
    [-.061,-.052,0], [-.115,-.068,.015], [-.15,.018,.027], [-.20,.036,-.011],
    [-.217,-.027,-.028], [-.152,-.099,-.012], [-.022,-.053,0],
  ].map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const tape = new THREE.ExtrudeGeometry(strip, { steps: 22, extrudePath: path, bevelEnabled: false });
  tape.deleteAttribute("uv");
  const copper = new THREE.Color(0x64472e);
  const colors = new Float32Array(tape.getAttribute("position").count * 3);
  for (let i = 0; i < colors.length; i += 3) copper.toArray(colors, i);
  tape.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  // One draw and one body for the tape and its cassette.
  const geometry = mergeGeometries([cassette, tape])!;
  tape.dispose();
  return geometry;
}

/** Rounded upholstery with raised side bolsters, a waterfall seat edge and a curved lumbar back. */
function chairCushion(width: number, height: number, thickness: number, back: boolean) {
  const profile = [[0, .5], [.36, .51], [.72, .48], [.90, .40], [.98, .23], [1, -.03], [.97, -.35], [.84, -.49], [0, -.49]];
  const positions: number[] = [], indices: number[] = [];
  const segments = 32;
  for (const [radius, depth] of profile) {
    for (let i = 0; i < segments; i++) {
      const angle = i * 2 * Math.PI / segments, c = Math.cos(angle), s = Math.sin(angle);
      const u = radius * Math.sign(c) * Math.abs(c) ** .56, v = radius * Math.sign(s) * Math.abs(s) ** .56;
      const taper = back ? .96 + .06 * v - .055 * Math.exp(-((v + .46) ** 2) / .09) : .97 - .035 * v;
      const contour = back ? .045 * u * u + .018 * Math.exp(-((v + .26) ** 2) / .21)
        : .022 * u * u - .014 * (1 - v * v) - .032 * Math.max(0, -v) ** 3;
      positions.push(width * .5 * u * taper, height * .5 * v, depth * thickness + contour);
    }
  }
  for (let ring = 0; ring < profile.length - 1; ring++) for (let i = 0; i < segments; i++) {
    const a = ring * segments + i, b = ring * segments + (i + 1) % segments;
    if (ring < profile.length - 2) indices.push(a, a + segments, b + segments);
    if (ring > 0) indices.push(a, b + segments, b);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices); geometry.computeVertexNormals();
  return geometry;
}

function swivelChair(tableY: number) {
  const fabric = 0x455d6b, shell = 0x344148, trim = 0x313637, metal = 0xa2a6a1;
  const spoke = new THREE.Shape();
  spoke.moveTo(.015, .15); spoke.quadraticCurveTo(.15, .15, .286, .081);
  spoke.lineTo(.296, .060); spoke.quadraticCurveTo(.17, .089, .022, .094); spoke.closePath();
  const pieces = [
    ...Array.from({ length: 5 }, (_, i) => part("Chair caster and spoke " + (i + 1), .72, p => {
      const a = (i + .15) * Math.PI * 2 / 5, dx = Math.cos(a), dz = Math.sin(a);
      const casterX = dx * .286, casterZ = dz * .286;
      const leg = new THREE.ExtrudeGeometry(spoke, { depth: .032, bevelThickness: .005, bevelSize: .005, bevelSegments: 1, curveSegments: 6 });
      p.add(leg.translate(0, 0, -.016), trim, [0, 0, 0], [0, -a, 0]);
      p.disc(.017, .036, [casterX, .055, casterZ], metal);
      for (const offset of [-.014, .014]) {
        const wheel: XYZ = [casterX - offset * dz, .030, casterZ + offset * dx];
        p.add(new THREE.CylinderGeometry(.030, .030, .019, 14), 0x262a2b, wheel, [Math.PI / 2, -a, 0]);
        const cap: XYZ = [wheel[0] - Math.sign(offset) * .010 * dz, wheel[1], wheel[2] + Math.sign(offset) * .010 * dx];
        p.add(new THREE.CylinderGeometry(.014, .014, .003, 12), 0x525758, cap, [Math.PI / 2, -a, 0]);
      }
    })),
    part("Chair gas lift", 3, p => {
      p.disc(.067, .084, [0, .112, 0], trim);
      p.disc(.038, .207, [0, .236, 0], 0x252b2d);
      p.disc(.030, .084, [0, .357, 0], metal);
      p.box([.22, .044, .24], [0, .395, -.011], trim, .015);
      p.box([.119, .011, .014], [.138, .377, .016], metal, 0, [0, -.29, -.10]);
      p.box([.063, .020, .035], [.210, .368, .040], trim, .008, [0, -.29, -.10]);
    }),
    part("Chair seat", 2.8, p => {
      p.add(chairCushion(.487, .463, .037, false), shell, [0, .426, 0], [-Math.PI / 2, 0, 0]);
      p.add(chairCushion(.493, .469, .068, false), fabric, [0, .454, .003], [-Math.PI / 2, 0, 0]);
    }),
    part("Chair backrest", 2, p => {
      p.box([.073, .224, .033], [0, .494, -.202], 0x333a3d, .008, [-.21, 0, 0]);
      p.add(chairCushion(.463, .424, .044, true), shell, [0, .756, -.227], [-.14, 0, 0]);
      p.add(chairCushion(.444, .408, .064, true), fabric, [0, .756, -.202], [-.14, 0, 0]);
      // Shallow moulded ribs on the back of the plastic shell follow its curve.
      for (let i = 0; i < 3; i++) {
        const y = -.067 + i * .024;
        const rib = new THREE.CatmullRomCurve3([-.14, -.07, 0, .07, .14].map(x =>
          new THREE.Vector3(x, y, -.025 + .018 * Math.exp(-((y / .212 + .26) ** 2) / .21) + .045 * (x / .22) ** 2)));
        p.add(new THREE.TubeGeometry(rib, 10, .0026, 5, false), 0x465056, [0, .756, -.227], [-.14, 0, 0]);
      }
    }),
    ...[-1, 1].map(side => part("Chair arm " + (side < 0 ? "left" : "right"), .59, p => {
      const rail = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * .175, .413, -.043), new THREE.Vector3(side * .251, .426, -.054),
        new THREE.Vector3(side * .268, .465, -.049), new THREE.Vector3(side * .267, .614, -.024),
      ]);
      p.add(new THREE.TubeGeometry(rail, 10, .015, 7, false), trim, [0, 0, 0]);
      p.box([.057, .031, .220], [side * .267, .621, -.014], 0x3d4445, .014, [-.025, side * .04, 0]);
    })),
  ];
  // Model dimensions are in metres. The occupied desk supplies the room scale.
  const scale = tableY / .75;
  return pieces.map(p => makePiece(p.name, p.geometry.scale(scale, scale, scale), p.mass));
}

export class OfficeEquipment {
  private printer: Machine;
  private printRun: CopierPrintRun;
  private releasingParts = new Map<Body, number>();
  private stereo: Machine;
  private waves: ReturnType<typeof createStereoWaves>;
  private chair: Machine;
  private material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.66 });
  constructor(
    private scene: THREE.Scene,
    private physics: OfficeDestruction,
    private resources: Resource[],
    tableY: number,
    private onRadioBreak: (position: THREE.Vector3, rotation: THREE.Quaternion, velocity: THREE.Vector3) => void,
    private onPizzaReveal?: (position: THREE.Vector3, rotation: THREE.Quaternion, velocity: THREE.Vector3) => void,
  ) {
    resources.push(this.material);
    const plastic = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .48 });
    if (typeof document !== "undefined") {
      const markings = new THREE.TextureLoader().load("/images/jobs-breakout/copier-markings.webp", texture => {
        plastic.map = texture;
        plastic.needsUpdate = true;
      });
      markings.colorSpace = THREE.SRGBColorSpace; markings.anisotropy = 4;
      resources.push(markings);
    }
    resources.push(plastic);
    this.printer = this.install("Office copier", copier(), [1.09, 0, -1.04], .095, true, undefined, plastic);
    this.printRun = new CopierPrintRun(this.printer.mesh, this.printer.center, scene, physics, resources);
    const pieces = radio();
    const contact = part("Stereo contact", 1, p => {
      p.box([.649,.317,.20], [0,.167,.013], 0);
      for (const x of [-.228,.228]) p.box([.021,.10,.022], [x,.373,-.023], 0);
      p.box([.477,.029,.032], [0,.43,-.023], 0);
      p.disc(.006,.33,[-.2,.467,-.064],0,[0,0,.42]);
    }, "hollow");
    // Keep the front panel visible beside the desk tool at the entry camera angle.
    this.stereo = this.install("Desk radio", pieces, [1.71, tableY + .005, -2.41], -.23, false, contact.volumes);
    const { mesh, center, body } = this.stereo;
    mesh.userData.tabletopMelee = true;
    this.waves = createStereoWaves(center, resources);
    scene.add(this.waves);
    contact.geometry.translate(-center.x, -center.y, -center.z); resources.push(contact.geometry);
    const proxy = new THREE.Mesh(contact.geometry, this.material);
    mesh.raycast = (ray, hits) => {
      // Clearance sweeps only need the case, grip and aerial, not every grille slat.
      proxy.matrixWorld.copy(mesh.matrixWorld);
      const start = hits.length;
      proxy.raycast(ray, hits);
      for (let i = start; i < hits.length; i++) hits[i].object = mesh;
    };
    const shards = pieces.map(p => {
      const cassette = p.name === "Radio cassette";
      const geometry = cassette ? cassetteWithLooseTape(p.geometry) : p.geometry;
      if (cassette) resources.push(geometry);
      const part = new THREE.Mesh(geometry, this.material);
      part.name = p.name; part.receiveShadow = true;
      part.castShadow = p.mass > .12;
      const local = p.center.clone().negate();
      const collider = p.volumes?.map(box => box.clone().translate(local)) ?? new Box(new Vec3(p.half.x, p.half.y, p.half.z));
      // The cones and cassette come out of the front, the batteries and cover
      // out of the back, even when the stereo is turned or lying on its side.
      const eject = new THREE.Vector3(p.center.x * 3.2, .39, p.center.z * 12);
      if (cassette) eject.set(-.18, .95, 2.05);
      const metal = p.name === "Radio aerial" || p.name.startsWith("Radio battery ");
      const shard = physics.preparePropShard(part, p.center.clone().sub(center), collider, p.mass, eject, metal ? "metal" : "plastic");
      p.body = shard.body;
      return shard;
    });
    physics.onPropImpact(body, (point, direction, power) => {
      this.stereo.broken = true; this.waves.visible = false;
      const outlet = mesh.localToWorld(new THREE.Vector3(0, .08, .26));
      const eject = new THREE.Vector3(-.48, .35, 1.25).applyQuaternion(mesh.quaternion);
      eject.x += body.velocity.x; eject.y += body.velocity.y + .85; eject.z += body.velocity.z;
      physics.shatterProp(body, shards, point, direction, power);
      this.onRadioBreak(outlet, mesh.quaternion, eject);
    });
    this.chair = this.install("Office swivel chair", swivelChair(tableY), [-.08, .002, -.99], -2.18, false);
  }
  private install(name: string, pieces: Piece[], base: XYZ, yaw: number, breakable: boolean, contactBoxes?: THREE.Box3[], material = this.material): Machine {
    const geometry = mergeGeometries(pieces.map(part => part.geometry))!;
    geometry.computeBoundingBox();
    const bounds = geometry.boundingBox!,
      center = bounds.getCenter(new THREE.Vector3()),
      half = bounds.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    geometry.translate(-center.x, -center.y, -center.z);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.rotation.y = yaw;
    mesh.position
      .copy(center)
      .applyQuaternion(mesh.quaternion)
      .add(new THREE.Vector3(...base));
    const boxes = contactBoxes?.map(box => box.clone().translate(center.clone().negate())) ?? pieces.map(p => new THREE.Box3().setFromCenterAndSize(
      p.center.clone().sub(center), p.half.clone().multiplyScalar(2),
    ));
    const fragments = [...pieces];
    for (const p of fragments) {
      if (p.children) fragments.push(...p.children);
      p.geometry.translate(-p.center.x, -p.center.y, -p.center.z);
    }
    this.scene.add(mesh);
    this.resources.push(geometry, ...fragments.map(p => p.geometry));
    const body = this.physics.addProp(
      mesh,
      half,
      pieces.reduce((n, p) => n + p.mass, 0),
      boxes,
    );
    const machine = { mesh, body, center, fragments, broken: false };
    if (breakable) this.physics.onPropImpact(body, (point, direction, power) => {
      machine.broken = true;
      const rotation = mesh.quaternion.clone();
      const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(rotation);
      const inherited = new THREE.Vector3(body.velocity.x, body.velocity.y, body.velocity.z);
      this.printRun.release(forward, inherited);
      // It slides out of the open service side, into the strip of free carpet
      // next to the copier. The drawer fronts and print tray fall forward.
      const delivery = mesh.localToWorld(new THREE.Vector3(.565, .625, .275).sub(center));
      const slide = new THREE.Vector3(.79, .06, -.20).applyQuaternion(rotation).add(inherited);
      this.onPizzaReveal?.(delivery, rotation, slide);
      const localHit = mesh.worldToLocal(point.clone()).add(center);
      let struck: string | undefined;
      if (power >= 2) {
        if (localHit.y > 1.15) struck = "Copier document feeder";
        else if (localHit.y >= 1) struck = "Scanner deck and controls";
        else if (Math.abs(localHit.x) > .385 || localHit.z < -.28 || localHit.z > .20) struck = "Copier cabinet";
      }
      const directSide = Math.abs(localHit.x) > .32 ? (localHit.x < 0 ? "Copier left panel" : "Copier vented panel") : undefined;
      const detached = pieces.flatMap(p => {
        // The uprights carry the scanner. Once an outside strike has pried
        // a major assembly free they unclip as well; an empty cabinet shell
        // mustn't keep the unsupported lid hovering at its original height.
        const losesSupports = struck && (p.name === "Copier cabinet" || p.name === "Copier document feeder");
        if ((!losesSupports && p.name !== struck) || !p.children) return [p];
        return p.children.flatMap(child => child.name === directSide && child.children ? child.children : [child]);
      });
      this.releasePieces(body, center, detached, point, direction, power, material);
    });
    return machine;
  }
  updatePrinter(dt: number) {
    if (!this.printer.broken) this.printRun.update(dt);
    for (const [body, left] of this.releasingParts) {
      if (left > dt) this.releasingParts.set(body, left - dt);
      else {
        body.collisionFilterGroup = 1;
        body.collisionFilterMask = -1;
        this.releasingParts.delete(body);
      }
    }
  }
  get ambientMotion() {
    return this.waves.visible || (!this.printer.broken && this.printRun.isFeeding);
  }

  isRadio(object: THREE.Object3D) {
    return !this.stereo.broken && object === this.stereo.mesh;
  }
  get radioIntact() {
    return !this.stereo.broken;
  }
  updateRadioWaves(playing: boolean, playhead: number) {
    this.waves.visible = playing && this.radioIntact;
    if (!this.waves.visible) return;
    this.waves.material.uniforms.playhead.value = playhead;
    this.waves.position.copy(this.stereo.mesh.position);
    this.waves.quaternion.copy(this.stereo.mesh.quaternion);
  }
  private releasePieces(body: Body, center: THREE.Vector3, pieces: Piece[], hit: THREE.Vector3, direction: THREE.Vector3, power: number, material: THREE.Material) {
    // A loose cabinet can be hit again in mid-air. Its contents must inherit
    // its current world pose and motion at the instant it comes apart.
    const { position, quaternion, velocity, angularVelocity } = body;
    const origin = new THREE.Vector3(position.x, position.y, position.z);
    const rotation = new THREE.Quaternion(quaternion.x, quaternion.y, quaternion.z, quaternion.w);
    const inherited = new THREE.Vector3(velocity.x, velocity.y, velocity.z);
    const angular = new THREE.Vector3(angularVelocity.x, angularVelocity.y, angularVelocity.z);

    const force = THREE.MathUtils.clamp(power, .65, 3);
    this.physics.setPropEnabled(body, false);
    for (const [index, p] of pieces.entries()) {
      if (!p.body) {
        const piece = new THREE.Mesh(p.geometry, material);
        piece.name = p.name;
        piece.castShadow = true;
        piece.receiveShadow = true;
        this.scene.add(piece);
        const local = p.center.clone().negate();
        const boxes = p.volumes?.map(box => box.clone().translate(local));
        const glass = p.name === "Scanner glass" || p.name.startsWith("Platen glass shard");
        const sound = glass ? "glass" : p.name === "Copier wheelbase" || p.name === "Paper feed shaft" ? "metal" : "plastic";
        p.body = this.physics.addProp(piece, p.half, p.mass, boxes, sound);
        if (p.children) {
          const parent = p.body, children = p.children;
          this.physics.onPropImpact(parent, (point, strike, strength) => {
            this.releasePieces(parent, p.center, children, point, strike, strength, material);
          }, false);
        }
      }
      const offset = p.center.clone().sub(center).applyQuaternion(rotation);
      const world = origin.clone().add(offset);
      const kick = force / ((1 + world.distanceTo(hit)) * (1 + Math.sqrt(p.mass)));
      const drift = inherited.clone().add(new THREE.Vector3().crossVectors(angular, offset));
      const drawer = p.name.endsWith("paper drawer");
      const feeder = p.name === "Copier document feeder" || p.name === "Scanner lid";
      const panel = p.name.includes("left panel") || p.name.includes("vented panel");
      const deck = p.name === "Scanner deck and controls" || p.name === "Scanner bed";
      const wheelbase = p.name === "Copier wheelbase";
      const localImpulse = new THREE.Vector3(), spin = new THREE.Vector3();
      if (wheelbase) {
        // Its low centre of mass and casters keep it on the carpet.
        drift.addScaledVector(direction, .10 * kick);
      } else if (panel) {
        const side = p.name.includes("left") ? -1 : 1;
        localImpulse.set(side*(.32 + .32*kick), .14*kick, -.56*kick);
        spin.set(.24,-side*.3,-side*(1.8+kick));
      } else if (drawer || p.name === "Toner cartridge") {
        localImpulse.set(drawer ? -.17 : -.32, .06*kick, (p.name === "Upper paper drawer" ? 1.3 : .7) + .23*kick);
        spin.set(drawer ? .12 : 1.6, drawer ? -.28 : .48, .1);
      } else if (feeder || deck) {
        // Rotation about a released rear hinge carries the scanner/lid clear
        // of the cabinet before gravity brings the unsupported corner down.
        localImpulse.set(feeder ? -1.44 : -.80, .58*kick, feeder ? .69 : -.27);
        spin.set(feeder ? -2.3 : .62, .51, feeder ? 2.3 : 2.2);
      } else if (p.name === "Feeder cover" || p.name === "Feeder paper guide" || p.name === "Copier keypad") {
        const cover = p.name === "Feeder cover";
        localImpulse.set(cover ? -1.7 : .41, .58*kick, cover ? .30 : 1.15);
        spin.set(cover ? .77 : 2.23, -.63, cover ? 3.38 : -2.80);
      } else {
        drift.addScaledVector(direction, .55*kick);
        drift.addScaledVector(world.clone().sub(hit).normalize(), .74*kick);
        localImpulse.set(0,.15*kick,p.name === "Copier output tray" ? .46 : 0);
        spin.set(Math.cos(index)*1.5,Math.sin(index*1.7),Math.cos(index*2.1)).multiplyScalar(kick);
      }
      drift.add(localImpulse.applyQuaternion(rotation));
      this.physics.releaseProp(p.body, world, rotation, 1, drift);
      // The molded tabs, scanner hinges and drawer runners start interlocked.
      // Let siblings clear their mating surfaces before resolving their mutual
      // contacts. They collide with the floor, desk and player props throughout.
      p.body.collisionFilterGroup = 4;
      p.body.collisionFilterMask = ~4;
      this.releasingParts.set(p.body, .18);
      spin.applyQuaternion(rotation).add(angular);
      p.body.angularVelocity.set(spin.x, spin.y, spin.z);
    }
  }
  reset() {
    this.waves.visible = false;
    for (const body of this.releasingParts.keys()) {
      body.collisionFilterGroup = 1;
      body.collisionFilterMask = -1;
    }
    this.releasingParts.clear();
    this.printRun.reset();
    for (const machine of [this.printer, this.stereo]) {
      machine.broken = false;
      this.physics.setPropEnabled(machine.body, true);
      if (machine === this.printer) for (const p of machine.fragments) if (p.body) this.physics.setPropEnabled(p.body, false);
    }
  }
  snapshot(project: (v: THREE.Vector3) => unknown) {
    return [this.printer, this.stereo, this.chair].map((m) => ({
      name: m.mesh.name,
      ...(m === this.printer && { printedSheets: this.printRun.printedCount }),
      screen: project(m.mesh.position),
      broken: m.broken,
      ...(m === this.stereo && { waves: this.waves.visible }),
      loose: m.fragments.filter(p => p.body?.world).map(p => p.name),
    }));
  }
}
