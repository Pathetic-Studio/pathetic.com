import * as THREE from "three";
import { HingeConstraint, Vec3, type Body, type ContactEquation } from "cannon-es";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { PartBuilder, assembly, front, makePiece, part, type AtlasRect, type PartShape, type Piece, type XYZ } from "./equipment-parts";
import { radio, spinStereo, stereoShards } from "./stereo-model";
import { CopierPrintRun } from "./copier-print-run";
import type { OfficeDestruction } from "./destruction";
import { createStereoWaves } from "./stereo-waves";
import type { Resource } from "./weapons";

type Machine = {
  mesh: THREE.Mesh;
  body: Body;
  center: THREE.Vector3;
  fragments: Piece[];
  broken: boolean;
};

export { PartBuilder };

const copierMarks = {
  console: [8, 8, 680, 272], vents: [704, 8, 306, 166], tray1: [8, 304, 140, 58],
  tray2: [160, 304, 140, 58], badge: [318, 304, 246, 58], originals: [574, 298, 166, 88],
} as const satisfies Record<string, AtlasRect>;

function moldedProfile(shape: THREE.Shape, depth: number, edge: number) {
  return new THREE.ExtrudeGeometry(shape, { depth: depth - edge * 2, curveSegments: 5,
    bevelEnabled: true, bevelThickness: edge, bevelSize: edge, bevelSegments: 2 });
}

function copier() {
  const resin = 0xbcb7a9, light = 0xdedbd0, edge = 0x908e84, graphite = 0x373c3b, rubber = 0x1a1c1e;
  const molded = (name: string, mass: number, draw: (p: PartBuilder) => void, shape?: PartShape) => {
    const p = new PartBuilder(true);
    draw(p);
    const piece = p.finish(name, mass, shape);
    // Bake cavity shading at the roller throat and the kick plate. Keeps
    // the compact render's contact depth without another shadow pass.
    const {position,color} = piece.geometry.attributes;
    for (let i=0; i<position.count; i++) {
      const y = position.getY(i), z = position.getZ(i);
      const throat = THREE.MathUtils.smoothstep(y,.68,.81) * (1-THREE.MathUtils.smoothstep(y,.969,1.027));
      const shade = (.73+.27*THREE.MathUtils.smoothstep(y,.085,.38)) *
        (1-.62*throat*(1-THREE.MathUtils.smoothstep(z,-.15,.358)));
      color.setXYZ(i,color.getX(i)*shade,color.getY(i)*shade,color.getZ(i)*shade);
    }
    return piece;
  };
  const drawer = (upper: boolean) => {
    const bottom = upper ? .441 : .179, top = upper ? .698 : .433;
    const loaded = molded(upper ? "Upper paper drawer" : "Lower paper drawer", upper ? 1.2 : 1.6, p => {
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
      p.box([.332,.057,.02], [0,top-.027,.343], rubber,.005);
      p.box([.308,.01,.034], [0,top-.01,.368], graphite);
      p.box([.802,.008,.056], [0,bottom-.003,.365], 0x58574e);
      p.box([.236,.032,.009],[0,top-.023,.401],0x464440,.004);
      p.box([.258,.016,.036],[0,top-.006,.404],light,.004);
      p.box([.235,.004,.027],[0,top-.015,.406],edge);
      p.box([.113,.057,.004], [-.31,bottom+.066,.406], edge,.002);
      p.box([.105,.048,.003], [-.31,bottom+.066,.409], 0xf2efe1);
      // The paper and guides are fitted to their drawer and leave together.
      const height = upper ? .065 : .106;
      p.box([.533,height,.372],[-.018,bottom+.042+height/2,.085],0xf3efe6);
      for(let i=1;i<6;i++)
        p.box([.534,.0016,.373],[-.018,bottom+.042+height*i/6,.085],0xbcb8ac);
      for(const side of [-1,1])
        p.box([.025,.085,.107],[-.018+side*.282,bottom+.073,.097],0x567884);
      // Paper level gauge and a recessed pull with a shadow under its lip.
      p.box([.024,.116,.006],[.325,bottom+.114,.406],0x878882,.003);
      p.box([.014,.106,.003],[.325,bottom+.114,.410],rubber);
      p.box([.01,height*.84,.002],[.325,bottom+.062+height*.42,.412],0x99bcad);
      p.box([.292, .012, .038], [0, top - .002, .374], edge, .004);
      p.decal(upper ? copierMarks.tray1 : copierMarks.tray2, .099, .041, [-.31, bottom + .066, .411]);
    });
    // Simple tray and fascia contacts avoid solving a contact per paper edge.
    loaded.volumes = [
      new THREE.Box3(new THREE.Vector3(-.378,bottom+.015,-.19),new THREE.Vector3(.378,bottom+.094,.316)),
      new THREE.Box3(new THREE.Vector3(-.40,bottom,.34),new THREE.Vector3(.40,top,.405)),
      new THREE.Box3(new THREE.Vector3(-.283,bottom+.094,-.106),new THREE.Vector3(.25,bottom+(upper ? .11 : .146),.27)),
    ];
    return loaded;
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
          if (upper) {
            const outside = side < 0 ? -.451 : .445;
            p.decal(copierMarks.vents, .338, .141, [outside,.595,-.062], [0,side*Math.PI/2,0]);
            p.box([.061,.223,.218],[side*.402,.884,-.03],edge,.009);
            p.box([.064,.226,.033],[side*.397,.884,.079],graphite);
            p.box([.067,.019,.46],[side*.406,.983,.092],0x6c6c63);
            p.box([.042,.21,.032],[side*.42,.87,.245],resin,.006);
            p.box([.044,.014,.434],[side*.42,.776,.151],edge);
          }
          p.box([.04,upper ? .378 : .132,.033],[side*.43,upper ? .518 : .234,.373],edge,.005);
          p.box([.031,upper ? .377 : .132,.019],[side*.43,upper ? .518 : .234,.396],resin);
        })));
      }),
      molded("Copier rear panel", 1.4, p => {
        p.box([.81, .856, .054], [0, .598, -.314], edge, .011);
        p.box([.77, .209, .076], [0, .892, -.233], graphite, .01);
        p.box([.75, .11, .032], [0, .752, -.176], rubber, .007);
        p.decal(copierMarks.vents,.57,.169,[0,.671,-.342],[0,Math.PI,0]);
        for(const x of [-.328,.328]) {
          p.box([.04,.687,.029],[x,.55,-.25],0x777973);
          p.box([.054,.32,.07],[x,.449,-.232],0x343634);
        }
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
        p.box([.956,.009,.719],[-.008,1.036,.011],0x7e7c73);
        p.box([.417,.014,.018],[-.233,1.026,.351],0x595952);
        p.box([.578,.026,.044],[0,1.113,-.312],rubber);
        p.box([.197,.045,.004],[-.317,1.072,.37],graphite);
        p.box([.058,.011,.006],[-.13,1.07,.371],graphite);
        p.box([.034,.007,.007],[-.132,1.07,.373],0x8cd676);
        for(let i=0;i<22;i++) p.box([.019,.0015,.006],[.392,1.118,-.245+i*.021],graphite);
        p.decal(copierMarks.vents,.312,.049,[-.493,1.075,.006],[0,-Math.PI/2,0]);
        p.decal(copierMarks.badge, .15, .035, [-.317, 1.072, .3725]);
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
        const at = (x: number, y: number, depth: number): XYZ => [
          .209 + x, 1.076 + depth * normalY + y * normalZ, .383 + depth * normalZ - y * normalY,
        ];
        const angle: XYZ = [tilt,0,0];
        p.box([.436,.169,.014], at(0,0,.026),graphite,.006,angle);
        p.decal(copierMarks.console,.418,.158,at(0,0,.034),angle);
        p.box([.19,.103,.012],at(-.103,.013,.035),0x383c39,.005,angle);
        p.decal([45,51,283,143],.175,.084,at(-.103,.013,.0415),angle);
        for(let col=0;col<3;col++) for(let row=0;row<4;row++){
          const x=.021+col*.033, y=.058-row*.033;
          p.box([.027,.024,.011],at(x,y,.038),0xe6e3d9,.002,angle);
          p.decal([360+col*53,32+row*52,41,36],.025,.022,at(x,y,.044),angle);
        }
        p.disc(.027,.01,at(.158,-.018,.039),0x365a50,[tilt+Math.PI/2,0,0]);
        p.add(new THREE.CircleGeometry(.026,24),0xffffff,at(.158,-.018,.0445),angle,[569,137,70,70]);
      }),
    ]),
    assembly("Copier document feeder", [
      molded("Scanner lid", 1.05, p => {
        p.box([.853, .027, .592], [-.042, 1.144, -.045], 0x787a73, .012);
        p.box([.879, .055, .614], [-.037, 1.173, -.048], light, .018);
        for (const x of [-.31,.245]) {
          p.box([.105,.067,.081],[x,1.147,-.326],graphite,.01);
          p.disc(.02,.123,[x,1.145,-.318],0xaaa99c,[0,0,Math.PI/2]);
        }
        p.box([.863,.009,.609],[-.037,1.153,-.043],edge);
        p.box([.252,.019,.026],[-.029,1.165,.255],graphite,.006);
        p.box([.243,.016,.038],[-.029,1.177,.264],light,.006);
        p.box([.743,.006,.461],[-.043,1.129,-.04],0xece6d6);
        p.box([.413,.004,.374],[.098,1.202,-.076],0xa29e91,.002);
        p.decal(copierMarks.originals,.094,.05,[.289,1.202,.191],[-Math.PI/2,0,0]);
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
        p.decal(copierMarks.vents,.133,.079,[-.457,1.286,-.145],[0,-Math.PI/2,0]);
        p.box([.138,.005,.402],[-.337,1.412,-.085],edge,.002);
        p.decal(copierMarks.vents,.121,.207,[-.336,1.415,-.138],[-Math.PI/2,0,0]);
        p.box([.107, .027, .014], [-.334, 1.275, .151], graphite, .006);
        p.box([.05,.018,.013],[-.214,1.262,.155],rubber);
        for (const x of [-.411,-.395,-.379,-.363,-.347,-.331]) {
          p.box([.006,.038,.006],[x,1.334,.15],0x595953);
        }
        p.box([.03,.009,.014],[-.215,1.263,.156],0xa6c871);
        p.box([.084, .013, .017], [-.334, 1.282, .156], edge, .004);
        p.disc(.032, .314, [-.12, 1.228, -.074], rubber, [Math.PI / 2, 0, 0]);
        p.box([.229, .019, .354], [-.055, 1.206, -.078], graphite, .007);
      }),
      molded("Feeder paper guide", .24, p => {
        const slope = .226;
        p.box([.513, .026, .396], [.091, 1.281, -.078], edge, .009, [0, 0, slope]);
        for (let i=0;i<4;i++)
          p.box([.475,.003,.264],[.113-i*.004,1.296+i*.004,-.076],i===3 ? 0xf5f5ed : 0xcfcec6,0,[0,0,slope]);
        for (let i=0;i<7;i++) {
          const x=.06+i*.028;
          p.box([i===0 ? .017 : .005,.001,i===0 ? .119 : .185], [x,1.312+(x-.101)*Math.tan(slope),-.076],i===0 ? 0x56574e : 0x888a84,0,[0,0,slope]);
        }
        for (const z of [-.222, .066]) p.box([.144, .043, .012], [.037, 1.299, z], resin, .006, [0, 0, slope]);
        p.decal(copierMarks.originals, .082, .042, [.249, 1.333, .096], [-Math.PI / 2, 0, slope]);
      }),
    ]),
    molded("Copier output tray", .65, p => {
      p.box([.858, .054, .647], [-.002, .736, .034], resin, .014);
      p.box([.707, .026, .439], [-.014, .777, .086], graphite, .009, [-.08, 0, 0]);
      p.box([.55, .013, .105], [-.031, .794, .348], 0x565c57, .005, [-.08, 0, 0]);
      for(const side of [-1,1]) {
        for (let i=0; i<3; i++)
          p.box([.009,.008,.382],[side*(.242+i*.024),.791,.091],0x5b5e59,0,[-.08,0,0]);
      }
      p.box([.816,.012,.009],[0,.716,.362],0x606057);
    }),
  ];
  return pieces;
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

function printedMaterial(file: string, roughness: number, resources: Resource[]) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness });
  resources.push(material);
  if (typeof document !== "undefined") {
    const map = new THREE.TextureLoader().load("/images/jobs-breakout/" + file, texture => {
      material.map = texture;
      material.needsUpdate = true;
    });
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    resources.push(map);
  }
  return material;
}

// Keep the temporary collision masks distinct from the printout and CRT groups.
const CASE_PARTS = 16, FEEDER_PARTS = 32, STEREO_PARTS = 64;

export class OfficeEquipment {
  private printer: Machine;
  private printRun: CopierPrintRun;
  private releasingParts = new Map<Body, number>();
  private lidHinge?: HingeConstraint;
  private hingeTime = 0;
  private landing?: { mesh: THREE.Mesh; point: THREE.Vector3; normal: THREE.Vector3; power: number };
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
    const plastic = printedMaterial("copier-markings.webp", .48, resources);
    const radioFinish = printedMaterial("stereo-markings.svg", .38, resources);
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
    this.stereo = this.install("Desk radio", pieces, [1.71, tableY + .005, -2.41], -.23, false, contact.volumes, radioFinish);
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
    const shards = stereoShards(physics, pieces, center, radioFinish, resources);
    physics.onPropImpact(body, (point, direction, power) => {
      this.stereo.broken = true; this.waves.visible = false;
      const outlet = mesh.localToWorld(new THREE.Vector3(0, .08, .26));
      const eject = new THREE.Vector3(-.48, .35, 1.25).applyQuaternion(mesh.quaternion);
      eject.x += body.velocity.x; eject.y += body.velocity.y + .85; eject.z += body.velocity.z;
      const force = THREE.MathUtils.clamp(.72 + power*.31, .87, 1.95);
      const spin = new THREE.Vector3(body.angularVelocity.x, body.angularVelocity.y, body.angularVelocity.z);
      const localHit = mesh.worldToLocal(point.clone());
      const localAim = direction.clone().applyQuaternion(mesh.quaternion.clone().invert());
      physics.shatterProp(body, shards, point, direction, force);
      spinStereo(shards,localHit,localAim,mesh.quaternion,spin,force);
      for (const shard of shards) this.clearMatingSurfaces(shard.body, STEREO_PARTS, .084);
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
      const lid = detached.find(p => p.name === "Scanner lid" || p.name === "Copier document feeder");
      const deck = detached.find(p => p.name === "Scanner bed" || p.name === "Scanner deck and controls");
      if (lid?.body && deck?.body) {
        const pivot = (p: Piece) => new Vec3(-.033-p.center.x,1.145-p.center.y,-.318-p.center.z);
        this.lidHinge = new HingeConstraint(deck.body, lid.body, {
          pivotA: pivot(deck), pivotB: pivot(lid), axisA: new Vec3(1,0,0), axisB: new Vec3(1,0,0),
          maxForce: 135, collideConnected: false,
        });
        this.physics.world.addConstraint(this.lidHinge);
        this.hingeTime = THREE.MathUtils.clamp(.32-.029*power,.14,.29);
      }
    });
    return machine;
  }
  private clearMatingSurfaces(body: Body, group: number, seconds: number) {
    // The desk, floor and unrelated props remain solid during the release.
    body.collisionFilterGroup = group;
    body.collisionFilterMask = ~group;
    this.releasingParts.set(body,seconds);
  }
  private unhinge() {
    if (!this.lidHinge) return;
    this.physics.world.removeConstraint(this.lidHinge);
    this.lidHinge = undefined;
  }
  private watchScanner(mesh: THREE.Mesh, body: Body) {
    body.addEventListener("collide", ({body: other, contact}: {body: Body; contact: ContactEquation}) => {
      if (this.landing || this.releasingParts.has(body) || (other.mass > 0 && other.mass < .65)) return;
      const speed = contact.getImpactVelocityAlongNormal();
      if (speed < 2.6) return;
      const first = contact.bi === body;
      const offset = first ? contact.ri : contact.rj;
      this.landing = {
        mesh, power: Math.min(2.1, speed * .4),
        point: new THREE.Vector3(body.position.x+offset.x,body.position.y+offset.y,body.position.z+offset.z),
        normal: new THREE.Vector3(contact.ni.x,contact.ni.y,contact.ni.z).multiplyScalar(first ? -1 : 1),
      };
    });
  }
  updatePrinter(dt: number, feed = true) {
    if (this.printer.broken) this.printRun.drift(dt);
    else if (feed) this.printRun.update(dt);
    // Let the solver finish the contact before replacing the deck with its children.
    if (this.landing) {
      const { mesh,point,normal,power } = this.landing;
      this.landing = undefined;
      if (mesh.visible) this.physics.hit(mesh,point,normal,power,0);
    }
    if (this.lidHinge) {
      this.hingeTime -= dt;
      if (this.hingeTime <= 0) this.unhinge();
    }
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
    if (this.lidHinge?.bodyA === body || this.lidHinge?.bodyB === body) this.unhinge();
    const { position, quaternion, velocity, angularVelocity } = body;
    const origin = new THREE.Vector3(position.x, position.y, position.z);
    const rotation = new THREE.Quaternion(quaternion.x, quaternion.y, quaternion.z, quaternion.w);
    const inherited = new THREE.Vector3(velocity.x, velocity.y, velocity.z);
    const angular = new THREE.Vector3(angularVelocity.x, angularVelocity.y, angularVelocity.z);

    const force = THREE.MathUtils.clamp(power, .65, 3.8);
    const inverse = rotation.clone().invert();
    const localStrike = hit.clone().sub(origin).applyQuaternion(inverse);
    const bias = THREE.MathUtils.clamp(localStrike.x / .38,-1,1);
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
          if (p.name === "Scanner deck and controls" || p.name === "Scanner glass") this.watchScanner(piece, parent);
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
        const pry = (1 + side*bias*.39)*kick;
        localImpulse.set(side*(.29 + .58*pry), .16*pry, -.43*kick);
        spin.set(.24,-side*.53,-side*(1.6+pry));
      } else if (drawer || p.name === "Toner cartridge") {
        const upper = p.name === "Upper paper drawer";
        localImpulse.set(drawer ? -.12*bias : -.32, .09*kick, (upper ? 1.29 : .45) + (drawer ? .54 : .95)*kick);
        spin.set(drawer ? (upper ? .62 : .14) : 2.8, drawer ? -.44*bias : .48, .1);
      } else if (feeder || deck) {
        // The lid opens around its rear pin while the deck rolls toward the struck corner.
        const roll = -(bias || -.3)*kick;
        localImpulse.set(.44*roll, (feeder ? 1.62 : .18)*kick, feeder ? -.36 : -.08);
        spin.set(feeder ? -4.6*kick : 1.28*kick, roll*.5, roll*1.64);
      } else if (p.name === "Feeder cover" || p.name === "Feeder paper guide" || p.name === "Copier keypad") {
        const cover = p.name === "Feeder cover";
        localImpulse.set(cover ? -1.08 : .41, (cover ? 1.28 : .68)*kick, cover ? 1.29 : 1.15);
        spin.set(cover ? 1.62 : 2.23, -.63, cover ? 2.75 : -2.80);
      } else {
        drift.addScaledVector(direction, .55*kick);
        drift.addScaledVector(world.clone().sub(hit).normalize(), .74*kick);
        localImpulse.set(0,.15*kick,p.name === "Copier output tray" ? .46 : 0);
        spin.set(Math.cos(index)*1.5,Math.sin(index*1.7),Math.cos(index*2.1)).multiplyScalar(kick);
      }
      // An off-centre impulse turns a panel around its mass centre. The
      // wheelbase and drawer runners constrain this until they are clear.
      if (!wheelbase && !drawer) {
        const lever = hit.clone().sub(world).clampLength(0,p.half.length());
        const torque = lever.cross(direction).multiplyScalar(kick*1.25/(.07+p.half.lengthSq()));
        spin.add(torque.applyQuaternion(inverse));
        drift.addScaledVector(direction,.24*kick);
      }
      drift.add(localImpulse.applyQuaternion(rotation));
      this.physics.releaseProp(p.body, world, rotation, 1, drift);
      // The loose feeder rests on the lid as it swings open. Keep that
      // contact from the first substep so the lid cannot cut through it.
      const top = p.name === "Feeder cover" || p.name === "Feeder paper guide";
      this.clearMatingSurfaces(p.body, top ? FEEDER_PARTS : CASE_PARTS, top ? .1 : .165);
      spin.applyQuaternion(rotation).add(angular);
      p.body.angularVelocity.set(spin.x, spin.y, spin.z);
    }
  }
  reset() {
    this.unhinge();
    this.landing = undefined;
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
