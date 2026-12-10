import * as THREE from "three";
import { PartBuilder } from "./office-equipment";
import { lightWorkshopMaterial } from "./workshop-light";
import type { Resource } from "./weapons";

type Point = [number, number, number];

const frontZ = -.012, rearZ = -.538;
const frontHalf = .491, rearHalf = .34;
const frontTop = .768, rearTop = .635;
const zinc = 0x827e76, folded = 0x655e54, bright = 0x9c9789, unlit = 0x313330;

function drawWire(p: PartBuilder, points: Point[], radius: number, color: number) {
  const curve = new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point)));
  p.add(new THREE.TubeGeometry(curve, (points.length - 1) * 4, radius, 7, false), color, [0, 0, 0]);
}

function tray(roof: boolean) {
  const perimeter = new THREE.Shape();
  perimeter.moveTo(-frontHalf, -frontZ);
  perimeter.lineTo(frontHalf, -frontZ);
  perimeter.lineTo(rearHalf, -rearZ);
  perimeter.lineTo(-rearHalf, -rearZ);
  perimeter.closePath();
  const geo = new THREE.ExtrudeGeometry(perimeter, { depth: .009, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  if (roof) {
    const pos = geo.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      const t = (pos.getZ(i) - frontZ) / (rearZ - frontZ);
      pos.setY(i, pos.getY(i) + THREE.MathUtils.lerp(frontTop, rearTop, t));
    }
    geo.computeVertexNormals();
  } else geo.translate(0, -.011, 0);
  return geo;
}

function cheek(p: PartBuilder, side: number) {
  const along = new THREE.Vector3(side * (rearHalf - frontHalf), 0, rearZ - frontZ);
  const length = along.length();
  along.normalize();
  const up = new THREE.Vector3(0, 1, 0);
  const normal = new THREE.Vector3().crossVectors(along, up);
  const frame = new THREE.Matrix4().makeBasis(along, up, normal).setPosition(side * frontHalf, 0, frontZ);
  // Work in folded sheet coordinates. Positive inset points into the workshop on either cheek.
  function stamp(geo: THREE.BufferGeometry, depth: number, height: number, inset: number, color: number) {
    geo.translate(depth, height, -side * inset).applyMatrix4(frame);
    p.add(geo, color, [0, 0, 0]);
  }

  const profile = new THREE.Shape();
  profile.moveTo(0, -.012);
  profile.lineTo(length, -.012);
  profile.lineTo(length, rearTop);
  profile.lineTo(0, frontTop);
  profile.closePath();
  // Punched slots reveal a recessed dark plenum. A folded return on each slit
  // gives the vents their bright lip and a different silhouette from either side.
  const slotCenter = length * .54, halfLength = .128, radius = .009;
  for (let i = 0; i < 8; i++) {
    const y = .227 + i * .032;
    const left = slotCenter - halfLength, right = slotCenter + halfLength;
    const hole = new THREE.Path();
    hole.moveTo(left, y - radius);
    hole.lineTo(right, y - radius);
    hole.absarc(right, y, radius, -Math.PI / 2, Math.PI / 2, false);
    hole.lineTo(left, y + radius);
    hole.absarc(left, y, radius, Math.PI / 2, Math.PI * 1.5, false);
    profile.holes.push(hole);
    const louver = new THREE.BoxGeometry(halfLength * 2, .006, .018).rotateX(side * .48);
    stamp(louver, slotCenter, y + radius, .004, bright);
  }
  stamp(new THREE.ExtrudeGeometry(profile, { depth: .006, bevelEnabled: false, curveSegments: 2 }), 0, 0, -.003, zinc);
  stamp(new THREE.BoxGeometry(.31, .278, .010), slotCenter, .339, -.025, unlit);

  // Two stiffening ribs and the bent floor/ceiling flanges are integral to each panel.
  for (const height of [.107, .551]) {
    stamp(new THREE.BoxGeometry(length * .93, .013, .021).rotateX(.4*side), length * .50, height, .009, bright);
    stamp(new THREE.BoxGeometry(length * .93, .012, .010), length * .50, height - .008, .018, folded);
  }
  stamp(new THREE.BoxGeometry(length, .024, .038), length / 2, .008, .012, folded);
  stamp(new THREE.BoxGeometry(.016, .63, .034), length - .008, .31, .012, folded);
  stamp(new THREE.BoxGeometry(.015, .744, .027), .016, .372, .008, bright);

  // Screw sockets are hollow sleeves, with their mouths facing the removed glass.
  const bossProfile = [[.010,-.034],[.028,-.034],[.025,.015],[.022,.019],[.013,.019],[.010,.014],[.010,-.034]];
  for (const y of [.17, .51]) {
    const x = side * .44, z = -.103;
    p.box([.027,.035,.049], [side * .466, y, z-.033], 0x767365);
    const boss = new THREE.LatheGeometry(bossProfile.map(([r, h]) => new THREE.Vector2(r,h)), 12);
    p.add(boss, 0x958c74, [x,y,z], [Math.PI/2,0,0]);
    p.add(new THREE.CylinderGeometry(.012,.012,.004,12), unlit, [x,y,z-.033], [Math.PI/2,0,0]);
  }
}

function floorFastener(p: PartBuilder, x: number, z: number, rotation: number) {
  p.add(new THREE.CylinderGeometry(.013, .016, .004, 12), folded, [x,.0008,z]);
  p.add(new THREE.CylinderGeometry(.010, .012, .003, 12), bright, [x,.003,z]);
  p.box([.015,.0012,.0026], [x,.0047,z], unlit, 0, [0,rotation,0]);
}

/** Folded sheets, perforations and fasteners share one opaque draw and acquire
 * real parallax and lamp highlights as the whole monitor moves. */
export function buildWorkshopChassis(root: THREE.Group, resources: Resource[]) {
  const p = new PartBuilder();
  p.add(tray(false), 0x787970, [0,0,0]);
  p.add(tray(true), 0x68675e, [0,0,0]);
  p.box([2*rearHalf, rearTop + .016, .012], [0, rearTop/2 - .004, rearZ - .006], 0x67675e);
  p.box([.975, .015, .017], [0, -.002, -.017], bright);
  p.box([.672, .025, .029], [0, .01, rearZ + .013], folded);
  for (const side of [-1, 1]) cheek(p,side);
  for (const side of [-1, 1]) {
    floorFastener(p, side*.416, -.077, side*.23);
    floorFastener(p, side*.330, -.417, side*.92);
  }
  // The small access cover sits below the circuit carrier, proud of the dark
  // seam on the rear bulkhead. Its two folds are visible behind the workbench.
  p.plate([[-.226,.048],[-.211,.032],[.216,.032],[.229,.046],[.229,.154],[-.226,.154]], .006, rearZ+.001, unlit);
  p.plate([[-.223,.050],[-.209,.036],[.213,.036],[.225,.048],[.225,.151],[-.223,.151]], .006, rearZ+.005, 0x7e7d73);
  for (const x of [-.21,.211]) {
    p.add(new THREE.CylinderGeometry(.006,.008,.005,8), bright, [x,.138,rearZ+.012], [Math.PI/2,0,0]);
  }
  p.box([.166,.008,.009], [.071,.064,rearZ+.014], folded, 0, [.45,0,0]);
  p.box([.166,.007,.008], [.071,.088,rearZ+.014], bright, 0, [.45,0,0]);

  // Shallow hat channels stiffen the top. A rolled hem is visible at the entry.
  const roofSlope = Math.atan((frontTop-rearTop)/(frontZ-rearZ));
  for (const x of [-.262, -.087, .087, .262]) {
    p.box([.026,.013,.526], [x,.694,-.277], 0x8d8878, 0, [-roofSlope,0,0]);
    p.box([.042,.005,.526], [x,.691,-.277], 0xaaa18b, 0, [-roofSlope,0,0]);
  }
  p.box([.968,.015,.019], [0,.758,-.026], folded);

  // A paired insulated harness passes under real saddle clips, then dives into
  // the rear board. Keep it above the rodent's outline and behind the lamp.
  const loom: Point[] = [
    [-.466,.625,-.078],[-.43,.624,-.19],[-.374,.605,-.38],[-.319,.591,-.463],
    [-.272,.592,-.485],[-.253,.577,-.488],[-.267,.52,-.487],[-.279,.447,-.489],
  ];
  for (const [offset, color] of [[0, 0x833d30],[.012,0x333633]]) {
    const path = loom.map(([x,y,z]): Point => [x + .15*offset, y + offset, z + .2*offset]);
    drawWire(p, path, .006, color);
  }
  for (const [x,y,z] of [loom[1],loom[2]]) {
    p.box([.043,.007,.018], [x-.005,y+.021,z], bright);
    p.box([.006,.024,.018], [x+.013,y+.012,z], folded);
  }

  const { geometry } = p.finish("Pressed steel CRT chassis",0);
  const material = new THREE.MeshStandardMaterial({vertexColors:true, roughness:.56, metalness:.23});
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        float zincHash(vec2 p) {
          vec3 q=fract(p.xyx*.1031); q+=dot(q,q.yzx+33.33);
          return fract((q.x+q.y)*q.z);
        }
        float zincNoise(vec2 p) {
          vec2 cell=floor(p), f=fract(p); f=f*f*(3.-2.*f);
          return mix(mix(zincHash(cell),zincHash(cell+vec2(1,0)),f.x),
                     mix(zincHash(cell+vec2(0,1)),zincHash(cell+vec2(1,1)),f.x),f.y);
        }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        vec2 st=vBenchP.xy+vec2(.81,.64)*vBenchP.z;
        float patina=zincNoise(st*25.);
        vec2 fine=st*410.;
        float tooth=(zincHash(floor(fine))-.5)*(1.-smoothstep(.35,1.4,length(fwidth(fine))));
        float depth=clamp((vBenchP.z+.012)/-.526,0.,1.);
        float sideGap=mix(.491,.34,depth)-abs(vBenchP.x);
        float topGap=mix(.768,.635,depth)-vBenchP.y;
        vec3 gaps=vec3(sideGap,min(vBenchP.y+.002,topGap),vBenchP.z+.538);
        vec3 nearSheet=1.-smoothstep(vec3(0.),vec3(.088,.072,.080),gaps);
        float crease=max(nearSheet.x*nearSheet.y,max(nearSheet.x*nearSheet.z,nearSheet.y*nearSheet.z));
        diffuseColor.rgb*=(.79+.30*patina+.15*tooth)*(1.-.57*crease);
        diffuseColor.gb*=1.-.10*smoothstep(.58,.90,patina);
      `);
  };
  material.customProgramCacheKey = () => "crt-stamped-steel";
  lightWorkshopMaterial(material, root);
  const chassis = new THREE.Mesh(geometry, material);
  chassis.name = "Pressed steel CRT chassis";
  chassis.raycast = () => {};
  root.add(chassis);
  resources.push(geometry, material);
}
