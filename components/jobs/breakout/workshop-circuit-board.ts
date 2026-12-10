import * as THREE from "three";
import { PartBuilder } from "./office-equipment";
import { lightWorkshopMaterial } from "./workshop-light";
import type { Resource } from "./weapons";

type Point = [number, number, number];
type Path = [number, number][];
const towardsGlass: Point = [Math.PI / 2, 0, 0];
const solder = 0xb3b2a3;
const mask = 0x44634b;
const solderSide = -.0121;

// Etched tracks and silkscreen sit on the laminate. Build them as one flat
// strip batch per ink, so adding the little legends doesn't add draw calls.
function strokes(board: PartBuilder, paths: Path[], width: number, colour: number, z: number) {
  const vertices: number[] = [];
  for (const path of paths) for (let i = 1; i < path.length; i++) {
    const [ax, ay] = path[i-1], [bx, by] = path[i];
    const dx = bx - ax, dy = by - ay, length = Math.hypot(dx, dy);
    if (length < 1e-7) continue;
    const k = (z < 0 ? -.5 : .5) * width / length;
    const nx = -dy * k, ny = dx * k;
    vertices.push(ax-nx,ay-ny,z, bx-nx,by-ny,z, bx+nx,by+ny,z,
      ax-nx,ay-ny,z, bx+nx,by+ny,z, ax+nx,ay+ny,z);
  }
  const trace = new THREE.BufferGeometry();
  trace.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  trace.computeVertexNormals();
  board.add(trace, colour, [0, 0, 0]);
}

function boardArtwork(board: PartBuilder) {
  const tracks: Path[] = [];
  for (let i = 0; i < 5; i++) {
    const d = i * .006;
    tracks.push(
      [[-.264,.082+d],[-.254,.082+d],[-.231+d,.105],[-.231+d,.149],[-.190+d,.190],[-.075+d,.190],[-.065+d,.180],[-.065+d,.166]],
      [[-.100,.130-d],[-.082,.130-d],[-.054,.102-d],[-.047,.102-d],[-.031,.086-d],[.010,.086-d],[.023,.073-d],[.023,.025]],
      [[.022+d,.160],[.032+d,.170],[.095+d,.170],[.105+d,.160],[.202+d,.160],[.222+d,.140],[.222+d,.058],[.207+d,.043]],
      [[.054,-.039+d],[.084,-.039+d],[.102,-.021+d],[.102,.029+d],[.119,.046+d],[.158,.046+d]],
      [[.176+d,-.120],[.176+d,-.126-d],[.154,-.148-d],[.095,-.148-d],[.065,-.118-d],[.065,-.091]],
      [[-.145,-.100+d],[-.123,-.100+d],[-.103,-.080+d],[-.103,-.044+d],[-.092,-.033+d],[-.076,-.033+d]],
    );
  }
  for (let i = 0; i < 7; i++) {
    const x = -.044 + i * .012;
    tracks.push([[x,-.055],[x,-.07-i*.002],[x-.045,-.115-i*.002],[x-.045,-.169]]);
  }
  strokes(board, tracks, .00215, 0x647b59, .00036);
  for (const [i, path] of tracks.entries()) {
    if (i % 3 !== 0 && i < 30) continue;
    const [x,y] = path[path.length-1];
    board.add(new THREE.CircleGeometry(.0030, 7), 0xb39865, [x,y,.00064]);
    board.add(new THREE.CircleGeometry(.0014, 7), 0x374733, [x,y,.00082]);
  }
  // Reference designators on older analogue boards use a single-stroke alphabet.
  const letters: Record<string, Path[]> = {
    C: [[[3,5],[.8,5],[0,4],[0,1],[.8,0],[3,0]]],
    R: [[[0,0],[0,5],[2.2,5],[3,4.3],[3,3.2],[2.2,2.5],[0,2.5]], [[1.4,2.5],[3,0]]],
    T: [[[0,5],[3,5]], [[1.5,5],[1.5,0]]],
    U: [[[0,5],[0,1],[.8,0],[2.2,0],[3,1],[3,5]]],
    "1": [[[.4,4],[1.7,5],[1.7,0]], [[.3,0],[3,0]]],
    "2": [[[0,4],[.7,5],[2.1,5],[3,4.2],[3,3.5],[0,0],[3,0]]],
    "3": [[[0,5],[2.2,5],[3,4.2],[3,3.5],[2,2.5],[3,1.6],[3,.8],[2.2,0],[0,0]]],
    "4": [[[2.3,0],[2.3,5],[0,1.8],[3,1.8]]],
    "-": [[[0,2.5],[2.8,2.5]]],
  };
  const ink: Path[] = [];
  const print = (text: string, x: number, y: number, scale: number) => {
    for (const character of text) {
      for (const line of letters[character]) ink.push(line.map(([u,v]) => [x+u*scale,y+v*scale]));
      x += scale*4.3;
    }
  };
  print("CRT-24", .054, .180, .00265);
  print("T1", -.175, .055, .0017);
  print("C4", -.027, .171, .0017);
  print("R3", .157, .026, .0017);
  print("U2", -.072, -.014, .0017);
  ink.push([[.048,.176],[.133,.176],[.133,.198],[.048,.198],[.048,.176]]);
  strokes(board, ink, .00105, 0xc1bc8c, .0011);
}

function lead(board: PartBuilder, points: Point[], radius: number, colour: number, segments = points.length * 3) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
  board.add(new THREE.TubeGeometry(curve, segments, radius, 5, false), colour, [0, 0, 0]);
}

function solderJoint(board: PartBuilder, x: number, y: number, radius = .0037) {
  const rear: Point = [-Math.PI/2, 0, 0];
  board.add(new THREE.CircleGeometry(radius*1.42, 8), 0xbc965f, [x,y,solderSide-.00065], [Math.PI,0,0]);
  const fillet = new THREE.LatheGeometry([
    new THREE.Vector2(radius,0), new THREE.Vector2(radius*.77,.0013), new THREE.Vector2(radius*.34,.0028),
  ], 7);
  board.add(fillet, solder, [x,y,solderSide-.0007], rear);
  board.add(new THREE.CylinderGeometry(radius*.33,radius*.33,.0026,5), 0xced1c4, [x,y,solderSide-.00455], rear);
}

function reverseCopper(board: PartBuilder) {
  const signal: Path[] = [];
  // Parallel signal runs leave opposing DIPs in pin-pitch order.
  for (let i=0; i<5; i++) {
    const start = -.203+i*.012, end = -.062+i*.012;
    signal.push([[start,-.070],[start,-.060-i*.003],[start+.029,-.031-i*.003],
      [end-.018,-.031-i*.003],[end,-.049-i*.003],[end,-.055]]);
  }
  for (let i=0; i<4; i++) {
    const start = -.014+i*.012, end=.116+i*.012;
    signal.push([[start,-.055],[start,-.084-i*.006],[start+.019,-.103-i*.006],
      [end-.025,-.103-i*.006],[end,-.128-i*.006],[end,-.119]]);
  }
  // The small upper IC connects back to its resistor bank.
  for (let i=0; i<4; i++) {
    const x=-.068+i*.012, y=.042-i*.022;
    signal.push([[-.208,y],[-.177+i*.005,y],[-.157+i*.005,y+.020],
      [x-.014,y+.020],[x,y+.034],[x,.061]]);
  }
  strokes(board,signal,.0032,0x889a6d,solderSide-.00036);
  // Wider power traces link the harness, filter caps and the leads of the toroid.
  strokes(board,[
    [[-.218,-.013],[-.218,-.139],[-.191,-.166],[.197,-.166],[.242,-.121],[.242,.083],[.210,.115]],
    [[-.198,-.013],[-.198,.061],[-.181,.078],[-.125,.078],[-.110,.093],[-.110,.126]],
    [[-.200,.126],[-.236,.126],[-.253,.143],[-.253,.163],[-.237,.179],[-.065,.179],[-.045,.159],[-.045,.136]],
    [[-.025,.136],[-.025,.106],[-.008,.089],[.010,.089],[.019,.098],[.019,.135]],
    [[.035,.135],[.035,.160],[.053,.178],[.212,.178],[.234,.156],[.234,.139],[.210,.115]],
    [[.060,.077],[.060,.100],[.077,.117],[.129,.117]],
    [[.070,.077],[.105,.077],[.121,.061],[.121,.039],[.146,.014]],
    [[-.178,-.013],[-.178,-.043],[-.169,-.052],[-.157,-.052],[-.145,-.040],[-.145,.006],[-.130,.021],[-.089,.021],[-.068,.000],[-.068,.013]],
  ],.007,0x9d9b6b,solderSide-.00038);
}

function chip(board: PartBuilder, x: number, y: number, pinsPerSide: number) {
  const pitch = .012, width = pinsPerSide * pitch + .008;
  board.box([width, .045, .005], [x, y, .003], 0x273931);
  board.box([width - .003, .033, .013], [x, y, .012], 0x353a36);
  for (let i = 0; i < pinsPerSide; i++) {
    const pinX = x + (i - (pinsPerSide - 1) / 2) * pitch;
    for (const side of [-1, 1]) {
      board.box([.0035, .011, .004], [pinX, y + side * .020, .006], solder);
      board.box([.006, .0065, .002], [pinX, y + side * .024, .0015], 0xb79b69);
      solderJoint(board, pinX, y + side * .024, .0031);
    }
  }
  // Pin 1 mould mark and the manufacturer's two silkscreen strokes.
  board.add(new THREE.CircleGeometry(.0028, 8), 0x1f2724, [x - width / 2 + .007, y + .009, .0186]);
  for (const dy of [.003, -.004])
    board.add(new THREE.PlaneGeometry(width * (dy > 0 ? .31 : .2), .0019), 0x929081, [x, y + dy, .0186]);
}

function capacitor(board: PartBuilder, x: number, y: number, radius: number, height: number) {
  for (const side of [-1, 1]) solderJoint(board, x + side * radius * .43, y, .0043);
  const at: Point = [x, y, .004 + height / 2];
  board.add(new THREE.CylinderGeometry(radius * 1.08, radius * 1.08, .004, 14), 0x262f2c, [x, y, .002], towardsGlass);
  board.add(new THREE.CylinderGeometry(radius, radius, height, 16), 0x374853, at, towardsGlass);
  board.add(new THREE.CylinderGeometry(radius + .0002, radius + .0002, height - .003, 3, 1, true, .32, .76), 0xb6b8a4, at, towardsGlass);
  board.add(new THREE.CylinderGeometry(radius * .88, radius * .88, .002, 16), 0xb5b8b0, [x, y, height + .004], towardsGlass);
  for (let i = 0; i < 3; i++) {
    const angle = i * Math.PI * 2 / 3 + .2;
    board.add(new THREE.PlaneGeometry(radius * .61, .0014), 0x727972,
      [x + Math.cos(angle) * radius * .30, y + Math.sin(angle) * radius * .30, height + .0053], [0, 0, angle]);
  }
}

function resistor(board: PartBuilder, x: number, y: number, vertical: boolean) {
  const rotation: Point = [0, 0, vertical ? 0 : Math.PI / 2];
  const at = (offset: number, z: number): Point => [x + (vertical ? 0 : offset), y + (vertical ? offset : 0), z];
  for (const sign of [-1, 1]) {
    const [px,py] = at(sign * .024, 0);
    solderJoint(board, px, py);
    board.add(new THREE.CylinderGeometry(.003, .0038, .002, 7), solder, at(sign * .024, .0016), towardsGlass);
    lead(board, [at(sign * .024, .0019), at(sign * .022, .008), at(sign * .012, .009)], .00125, solder, 4);
  }
  board.add(new THREE.CylinderGeometry(.005, .005, .029, 8), 0xc8ad85, at(0, .009), rotation);
  for (const [i, colour] of [0x784b34, 0x353730, 0xaa6a3d, 0xb79a61].entries())
    board.add(new THREE.CylinderGeometry(.00515, .00515, .0022, 8, 1, true), colour, at((i - 1.5) * .006, .009), rotation);
}

/** A through-hole analogue board. All offsets are relative to the component face;
 * the laminate, parts, solder and short wiring harness leave the case as one board. */
export function buildWorkshopCircuitBoard(root: THREE.Group, resources: Resource[]) {
  const board = new PartBuilder();
  const outline = [[-.300, -.176], [-.286, -.190], [.224, -.190], [.224, -.166], [.291, -.166],
    [.291, .188], [.278, .201], [-.280, .201], [-.300, .181]];
  board.plate(outline, .011, -.0115, 0x846d44);
  board.plate(outline, .0011, -.0011, mask);
  board.plate(outline, .0006, solderSide, 0x486b56);
  reverseCopper(board);
  for (const x of [-.279, .269]) for (const y of [-.148, .172]) {
    board.add(new THREE.CylinderGeometry(.010, .010, .029, 6), 0xa38959, [x, y, -.025], towardsGlass);
    board.add(new THREE.CylinderGeometry(.013, .013, .0015, 14), 0xc1a673, [x, y, .0009], towardsGlass);
    board.add(new THREE.CylinderGeometry(.0065, .008, .004, 10), solder, [x, y, .0032], towardsGlass);
    board.add(new THREE.PlaneGeometry(.009, .0018), 0x555954, [x, y, .0054], [0, 0, .5]);
  }

  boardArtwork(board);
  chip(board, -.008, -.031, 10);
  chip(board, -.185, -.094, 6);
  chip(board, .152, -.095, 7);
  chip(board, -.050, .037, 4);
  capacitor(board, -.035, .136, .024, .059);
  capacitor(board, .027, .135, .018, .044);
  capacitor(board, .065, .077, .012, .031);
  for (let i = 0; i < 4; i++) resistor(board, -.232, .042 - i * .022, false);
  for (let i = 0; i < 3; i++) resistor(board, .146 + i * .023, -.010, true);

  // Copper wire follows both the inner and outer edges of the ferrite core.
  const coil: Point = [-.155, .126, .018], radius = .035, turns = 16;
  board.add(new THREE.TorusGeometry(radius, .012, 8, 28), 0x383c33, coil);
  const winding: Point[] = [];
  for (let i = 0; i <= turns * 9; i++) {
    const angle = i * Math.PI * 2 / (turns * 9), wrap = angle * turns;
    winding.push([coil[0] + (radius + .013 * Math.cos(wrap)) * Math.cos(angle),
      coil[1] + (radius + .013 * Math.cos(wrap)) * Math.sin(angle), coil[2] + .013 * Math.sin(wrap)]);
  }
  const copperWire = 0xbf7850;
  lead(board, winding, .0023, copperWire, winding.length);
  for (const side of [-1,1]) {
    const x = coil[0] + side*.045;
    lead(board, [[coil[0]+side*.036,coil[1],.014],[x,coil[1],.008],[x,coil[1],.001]], .002, copperWire, 4);
    solderJoint(board,x,coil[1],.0048);
  }

  // Vertical fins project from a common extrusion bolted to the output stage.
  board.box([.111, .070, .010], [.170, .114, .008], 0x575e59);
  for (let i = 0; i < 7; i++)
    board.box([.004, .068, .035], [.122 + i * .016, .114, .030], 0x9b9f94);
  for (const x of [.129,.210]) solderJoint(board,x,.115,.0065);

  board.box([.067, .032, .020], [-.197, -.013, .012], 0xb7aa86);
  for (const [i, colour] of [0x9b4d39, 0x383b36, 0xb7a37a].entries()) {
    const x = -.218 + i * .020;
    solderJoint(board,x,-.013,.0046);
    board.box([.012, .013, .002], [x, -.013, .0225], 0x615c49);
    lead(board, [[x, -.013, .024], [x - .013, -.025, .033], [-.241 + i * .004, -.044, .032],
      [-.265 + i * .005, -.029, .026], [-.284 + i * .003, .069, .016]], .0026, colour);
  }

  const { geometry } = board.finish("CRT circuit board", 0);
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .63, metalness: .12 });
  lightWorkshopMaterial(material, root);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "CRT circuit board";
  mesh.position.set(0, .378, -.505);
  mesh.raycast = () => {};
  root.add(mesh);
  resources.push(geometry, material);
  return mesh;
}
