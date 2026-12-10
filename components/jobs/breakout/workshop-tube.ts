import * as THREE from "three";
import { PartBuilder } from "./office-equipment";
import type { Resource } from "./weapons";

type Point = [number, number, number];
type Ring = [halfWidth: number, halfHeight: number, z: number, exponent: number];
const tubeY = .370;
const origin: Point = [0, 0, 0];
const ceramic = 0xd3c6a5, ferrite = 0x494846, copper = 0xc37743;

function wire(p: PartBuilder, points: Point[], radius: number, color: number, segments = points.length * 2) {
  const path = new THREE.CatmullRomCurve3(points.map(v => new THREE.Vector3(...v)));
  p.add(new THREE.TubeGeometry(path, segments, radius, 5, false), color, origin);
}

function roundedCoordinate(value: number, exponent: number) {
  return Math.sign(value) * Math.pow(Math.abs(value), exponent);
}

/** Consecutive rings run from the bowed faceplate towards the electron gun. */
function glassSection(p: PartBuilder, rings: Ring[], tint: number, cap?: "front" | "rear") {
  const count = 40, positions: number[] = [], indices: number[] = [];
  for (const [row, [w, h, z, exponent]] of rings.entries()) {
    for (let i = 0; i < count; i++) {
      const angle = i * Math.PI * 2 / count;
      positions.push(w * roundedCoordinate(Math.cos(angle), exponent), tubeY + h * roundedCoordinate(Math.sin(angle), exponent), z);
      if (row === 0) continue;
      const a = (row - 1) * count + i, next = (row - 1) * count + (i + 1) % count;
      indices.push(a, a + count, next + count, a, next + count, next);
    }
  }
  if (cap) {
    const row = cap === "front" ? 0 : rings.length - 1, center = positions.length / 3;
    positions.push(0, tubeY, rings[row][2]);
    for (let i = 0; i < count; i++) {
      const a = row * count + i, b = row * count + (i + 1) % count;
      if (cap === "front") indices.push(center, a, b);
      else indices.push(center, b, a);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  p.add(geometry, tint, origin);
}

function buildTube(p: PartBuilder) {
  const faceEdge: Ring = [.247, .180, -.561, .58];
  const bandEdge: Ring = [.253, .187, -.573, .57];
  glassSection(p, [[.078,.057,-.552,.69], [.183,.133,-.555,.64], faceEdge], 0x596d6a, "front");
  glassSection(p, [faceEdge, [.253,.186,-.564,.57], bandEdge], 0x738780);
  glassSection(p, [[.254,.188,-.565,.57], [.255,.189,-.567,.57], [.255,.189,-.572,.57], bandEdge], 0xaca59a);
  glassSection(p, [bandEdge, [.244,.180,-.580,.59], [.211,.155,-.593,.64],
    [.162,.122,-.608,.73], [.107,.082,-.628,.87], [.065,.055,-.640,.96], [.024,.024,-.655,1]], 0x4d5552);
  glassSection(p, [[.024,.024,-.655,1], [.017,.017,-.660,1], [.017,.017,-.680,1]], 0x86948a, "rear");

  // The anti-implosion strap has four drilled steel mounting ears.
  for (const side of [-1, 1]) for (const end of [-1, 1]) {
    const ear = new THREE.Shape();
    ear.moveTo(-.053,-.015); ear.lineTo(.021,-.015); ear.lineTo(.029,-.008);
    ear.lineTo(.029,.008); ear.lineTo(.021,.015); ear.lineTo(-.053,.015); ear.closePath();
    const hole = new THREE.Path(); hole.absarc(.014, 0, .006, 0, 2*Math.PI, true); ear.holes.push(hole);
    p.add(new THREE.ExtrudeGeometry(ear, {depth: .005, bevelEnabled: false, curveSegments: 5}), 0xa19d8b,
      [side*.247, tubeY+end*.156, -.571], [0, 0, side < 0 ? Math.PI : 0]);
  }

  // Winding banks follow the taper of the ferrite yoke, with turns running
  // from the broad front flange back around the narrow neck of the tube.
  glassSection(p, [[.105,.082,-.629,.88], [.108,.084,-.632,.88], [.094,.073,-.637,.92],
    [.036,.031,-.658,1], [.035,.030,-.661,1], [.018,.018,-.661,1]], ferrite);
  for (let bank = 0; bank < 4; bank++) {
    const winding: Point[] = [], turns = 7, steps = turns * 10;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, angle = bank * Math.PI/2 + (t-.5)*.99;
      const wrap = t * turns * Math.PI*2, reach = .5 + .5*Math.cos(wrap);
      winding.push([(.037+.069*reach) * Math.cos(angle), tubeY+(.033+.050*reach) * Math.sin(angle),
        -.657+.026*reach+.0035*Math.sin(wrap)]);
    }
    wire(p, winding, .0027, bank % 2 ? 0xaf6940 : copper, steps);
  }
  glassSection(p, [[.027,.027,-.660,1], [.027,.027,-.665,1], [.019,.019,-.666,1]], 0xaca797);
  // Keyed tube base and the small phenolic neck board with soldered pins.
  glassSection(p, [[.018,.018,-.672,1], [.025,.025,-.674,1], [.026,.026,-.680,1]], ceramic, "rear");
  // Locate the flat circuit card over the socket, leaving the neck visible along both sides.
  const baseAt: Point = [0, tubeY, -.685];
  p.plate([[-.042,-.023],[-.032,-.031],[.041,-.031],[.041,.024],[.029,.032],[-.042,.032]]
    .map(([x,y]) => [x, y+tubeY]), .004, baseAt[2], 0x796342);
  for (let i = 0; i < 9; i++) {
    const angle = i * Math.PI*2/10;
    p.add(new THREE.SphereGeometry(.0033, 6, 4), 0xc4c0aa,
      [.018*Math.cos(angle), baseAt[1]+.018*Math.sin(angle), baseAt[2]-.0006]);
  }
  p.box([.015,.013,.006], [-.027,tubeY+.002,-.684], 0x383a32);
  for (const y of [-.015,.018]) {
    p.add(new THREE.CylinderGeometry(.0028,.0028,.015,6), 0xb6a074, [.027,tubeY+y,-.686], [0,0,Math.PI/2]);
  }

  // Rubber anode cap and the insulated lead follow the back of the graphite bell.
  const cap = new THREE.LatheGeometry([[.002,0],[.025,0],[.023,.004],[.013,.007],[.007,.012],[.003,.012]]
    .map(([r,h]) => new THREE.Vector2(r,h)), 16);
  cap.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0), new THREE.Vector3(-.20,.18,-.96).normalize()));
  p.add(cap, 0x3c403b, [-.172,.442,-.603]);
  wire(p, [[-.174,.444,-.613],[-.199,.455,-.618],[-.229,.460,-.607],[-.249,.438,-.590],
    [-.262,.412,-.584],[-.267,.377,-.581],[-.259,.340,-.578]], .0043, 0xa24d3e);
}

function transformer(p: PartBuilder, x: number, z: number) {
  const frame = new THREE.Shape([[-.075,-.036],[.075,-.036],[.075,.036],[-.075,.036]].map(([u,v]) => new THREE.Vector2(u,v)));
  for (const side of [-1, 1]) {
    const left = side*.038-.021, right=left+.042;
    frame.holes.push(new THREE.Path([[left,-.023],[left,.023],[right,.023],[right,-.023]].map(([u,v]) => new THREE.Vector2(u,v))));
  }
  p.add(new THREE.ExtrudeGeometry(frame, {depth:.065, bevelEnabled:false}), ferrite, [x,-.081,z-.0325]);
  for (let i=0; i<7; i++) p.box([.151,.003,.002], [x,-.117,z-.028+i*.009], 0x77766b);
  for (const y of [-.103,-.059]) p.box([.083,.005,.104], [x,y,z], 0xab804e, .002);
  p.box([.066,.043,.092], [x,-.081,z], 0xa25d39, .003);
  const turns: Point[] = [];
  for (let i=0; i<=8*16; i++) {
    const t=i/(8*16), angle=t*8*Math.PI*2;
    turns.push([x+.036*roundedCoordinate(Math.cos(angle),.55), -.101+.040*t,
      z+.048*roundedCoordinate(Math.sin(angle),.55)]);
  }
  wire(p,turns,.0021,copper,turns.length-1);
  for (const side of [-1,1]) {
    p.box([.022,.008,.108], [x+side*.079,-.049,z], 0x94978b);
    for (const end of [-1,1]) p.add(new THREE.CylinderGeometry(.007,.007,.006,6), 0xb9b8a8, [x+side*.079,-.055,z+end*.044]);
  }
}

function filterCap(p: PartBuilder, x: number, z: number, r: number, height: number) {
  const tip = -.045-height;
  p.add(new THREE.CylinderGeometry(r*1.04,r*1.04,.006,14), 0x252b29, [x,-.044,z]);
  p.add(new THREE.CylinderGeometry(r,r,height,16), 0x34515b, [x,-.045-height/2,z]);
  p.add(new THREE.CylinderGeometry(r+.0004,r+.0004,height-.006,4,1,true,.4,.74), 0xb8b9a9, [x,-.045-height/2,z]);
  p.add(new THREE.CylinderGeometry(r*.91,r*.91,.0028,16), 0xbac1ba, [x,tip,z]);
  for (let i=0; i<3; i++) {
    const a=i*Math.PI*2/3;
    p.box([r*.76,.0009,.0016], [x+Math.cos(a)*r*.34,tip-.0015,z-Math.sin(a)*r*.34], 0x646c67, 0, [0,a,0]);
  }
}

function buildPowerSupply(p: PartBuilder) {
  // The edge and castellated corners of the board are visible from below.
  const outline = [[-.258,.171],[-.248,.153],[.209,.153],[.209,.177],[.257,.177],
    [.257,.460],[.234,.482],[-.244,.482],[-.258,.467]];
  const laminate = new THREE.Shape(outline.map(([x,z]) => new THREE.Vector2(x,z)));
  for (const x of [-.235,.232]) for (const z of [.194,.450]) {
    const hole = new THREE.Path(); hole.absarc(x,z,.007,0,2*Math.PI,true); laminate.holes.push(hole);
    p.add(new THREE.CylinderGeometry(.010,.010,.014,6),0xb19862,[x,-.026,-z]);
  }
  p.add(new THREE.ExtrudeGeometry(laminate,{depth:.006,bevelEnabled:false,curveSegments:4}), 0x8e7148, [0,-.041,0], [-Math.PI/2,0,0]);
  transformer(p,-.126,-.347);
  filterCap(p,.017,-.412,.027,.071);
  filterCap(p,.079,-.409,.022,.055);
  filterCap(p,.031,-.335,.016,.051);

  // An aluminum extrusion carries the rectifiers along the right edge.
  p.box([.098,.009,.116], [.171,-.049,-.345], 0x777b70);
  for (let i=0;i<6;i++) p.box([.005,.049,.116], [.126+i*.017,-.074,-.345], 0xb4b7ab);
  for (const z of [-.307,-.377]) {
    p.box([.017,.023,.020], [.115,-.064,z], 0x363831);
    p.add(new THREE.CylinderGeometry(.005,.005,.008,8), 0xb3b7ad, [.108,-.067,z], [0,0,Math.PI/2]);
  }
  p.box([.101,.022,.038], [-.140,-.054,-.207], ceramic, .002);
  const leads: Point[] = [[-.178,-.062,-.197],[-.189,-.080,-.178],[-.152,-.092,-.166],[-.095,-.086,-.184],[-.073,-.071,-.221]];
  for (let i=0; i<3; i++) {
    const points: Point[] = leads.map(([x,y,z]) => [x+i*.021,y+i*.002,z+i*.008]);
    wire(p, points, .0034, [0x854538,0xc3a357,0x51594f][i]);
    p.add(new THREE.CylinderGeometry(.006,.006,.004,8), 0x93988d, [-.177+i*.030,-.067,-.212]);
  }
  p.box([.064,.016,.029],[-.050,-.068,-.215],0xb9ad90,.002);
  // A cartridge fuse bridges two spring clips. The rectifier diodes sit
  // just behind it with their axial leads folded back into the board.
  const across: Point = [0,0,Math.PI/2];
  p.add(new THREE.CylinderGeometry(.009,.009,.077,12), ceramic, [.122,-.060,-.210], across);
  for (const x of [.079,.165]) {
    p.add(new THREE.CylinderGeometry(.010,.010,.012,12), 0xabae9e, [x,-.060,-.210], across);
    p.box([.010,.019,.004],[x,-.051,-.200],0x8a8f84);
  }
  for (let i=0; i<4; i++) {
    const x=.102+i*.032, z=-.254;
    p.add(new THREE.CylinderGeometry(.004,.004,.022,8), 0x454743, [x,-.051,z], [Math.PI/2,0,0]);
    p.add(new THREE.CylinderGeometry(.0042,.0042,.003,8), 0xafad9e, [x,-.051,z+.006], [Math.PI/2,0,0]);
    wire(p, [[x,-.041,z-.020],[x,-.050,z-.018],[x,-.051,z-.006],[x,-.051,z+.010],
      [x,-.050,z+.018],[x,-.041,z+.020]], .0014, 0x999d91, 8);
  }
  // Solder pads and bare copper tracks return around the opposite face.
  for (let i=0; i<5; i++) {
    const x=-.145+i*.024, z=-.296+i*.014;
    p.box([.003,.0016,Math.abs(z+.411)],[x,-.0345,(z-.411)/2],0xb18b57);
    p.box([.121,.0016,.003],[x+.059,-.0345,z],0xb18b57);
    for (const [px,pz] of [[x,-.411],[x+.119,z]])
      p.add(new THREE.CylinderGeometry(.006,.0065,.0025,8), 0xbab9a4, [px,-.0335,pz]);
  }
}

export function buildWorkshopTube(root: THREE.Group, resources: Resource[]) {
  const material = new THREE.MeshStandardMaterial({vertexColors:true, roughness:.43, metalness:.22});
  for (const [name, build] of [["CRT tube and deflection yoke",buildTube],["CRT power supply",buildPowerSupply]] as const) {
    const p = new PartBuilder();
    build(p);
    const { geometry } = p.finish(name,0);
    const mesh = new THREE.Mesh(geometry,material);
    mesh.name = name;
    mesh.raycast = () => {};
    root.add(mesh);
    resources.push(geometry);
  }
  resources.push(material);
}
