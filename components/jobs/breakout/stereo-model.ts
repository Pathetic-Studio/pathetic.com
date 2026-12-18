import * as THREE from "three";
import { Box, Cylinder, Vec3 } from "cannon-es";
import type { OfficeDestruction, PropShard } from "./destruction";
import type { Resource } from "./weapons";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { PartBuilder, front, type Piece, type PartShape } from "./equipment-parts";
import { SPEAKER_X, SPEAKER_Y } from "./stereo-waves";

const graphite = 0x303235, silver = 0xc9c7bd, rubber = 0x101115;
const marks = {
  dial: [8, 8, 720, 114], cassette: [8, 132, 380, 118], logo: [402, 132, 328, 79],
  grille: [8, 264, 270, 242], model: [304, 231, 239, 59], ventilation: [302, 305, 330, 131],
  knurl: [741, 5, 275, 96], vu: [741, 123, 276, 116],
} as const;

function component(name: string, mass: number, draw: (p: PartBuilder) => void, shape?: PartShape) {
  const p = new PartBuilder(true);
  draw(p);
  return p.finish("Radio " + name, mass, shape);
}

// Revolve the section of the driver, including the rolled rubber surround.
// Project the fine grille straight through the cone so its pitch stays even.
function speaker(side: number) {
  const x = side * SPEAKER_X;
  return component(side < 0 ? "speaker left" : "speaker right", .235, p => {
    function ring(profile: number[][], tint: number, screened = false) {
      const lathe = new THREE.LatheGeometry(profile.map(([r,z]) => new THREE.Vector2(r,z)), 32);
      if (screened) {
        const { position, uv } = lathe.attributes;
        for (let i = 0; i < position.count; i++)
          uv.setXY(i, .5 + position.getX(i) / .18, .5 - position.getZ(i) / .18);
      }
      p.add(lathe, tint, [x,SPEAKER_Y,0], front, screened ? marks.grille : undefined);
    }
    p.disc(.1, .011, [x,SPEAKER_Y,.084], rubber, front);
    ring([[.1,.088],[.1,.1],[.097,.105],[.093,.105],[.091,.1],[.091,.092]], silver);
    ring([[.091,.092],[.091,.108],[.086,.112],[.082,.112],[.078,.106],[.078,.098]], 0x25262a);
    ring([[.078,.098],[.075,.109],[.069,.115],[.065,.112],[.062,.105],[.058,.104],[.027,.095]], 0x626367, true);
    ring([[.028,.095],[.026,.101],[.022,.107],[.015,.112],[.006,.114],[0,.114]], 0xb5b5ae);
    p.disc(.043,.015,[x,SPEAKER_Y,.073],0x545458,front);
    for (const sign of [-1, 1]) {
      p.box([.024,.048,.004], [x + sign*.04,SPEAKER_Y,.078], 0x825e37);
      p.disc(.006, .009, [x + sign*.04,SPEAKER_Y,.072], graphite, front);
    }
  });
}

export function radio(): Piece[] {
  const seam = [[-.018,.025],[.023,.105],[-.028,.163],[.018,.219],[-.012,.329]];
  return [
    ...[-1,1].map(side => component(side < 0 ? "left fascia" : "right fascia", .21, p => {
      const edge = [[.312,.025],[.324,.037],[.324,.317],[.312,.329]].map(([x,y]) => [side*x,y]);
      p.plate([...edge,...seam.slice().reverse()], .023, .055, graphite);
      p.box([.006,.275,.008],[side*.319,.178,.079],0x777776);
      p.box([.296,.006,.008],[side*.161,.036,.079],0x838381);
      // Mounting ribs and screw bosses on the back of the detached face.
      for (const x of [.075,.143,.297]) p.box([.006,.271,.012],[side*x,.179,.05],0x181a1b);
      for (const y of [.061,.241]) {
        p.box([.247,.005,.012],[side*.178,y,.05],0x181a1b);
        p.disc(.009,.021,[side*.273,y,.045],0x181a1b,front);
      }
      for (const sign of [-1,1]) {
        p.disc(.005,.004,[side*SPEAKER_X + sign*.082,.065,.08],0x757670,front);
        p.box([.006,.0015,.002],[side*SPEAKER_X + sign*.082,.065,.082],rubber);
      }
      // A small analogue level meter over each woofer.
      p.box([.1,.044,.009],[side*.248,.285,.082],rubber,.004);
      p.decal(marks.vu,.096,.041,[side*.248,.285,.087]);
      p.box([.002,.032,.002],[side*.248,.283,.088],0x962e16, 0, [0,0,side*.46]);
    })),
    component("rear casing", .66, p => {
      p.box([.648,.304,.022],[0,.177,-.071],graphite,.01);
      for (const x of [-.312,.312]) p.box([.024,.286,.125],[x,.169,-.006],0x242628,.008);
      p.box([.625,.025,.129],[0,.038,-.005],graphite,.009);
      for (const x of [-.227,.227]) p.box([.08,.021,.102],[x,.014,0],rubber,.004);
      p.decal(marks.ventilation,.465,.134,[0,.231,-.0825],[0,Math.PI,0]);
      for (const s of [-1,1]) p.decal(marks.ventilation,.103,.11,[.3245*s,.202,-.004],[0,s*Math.PI/2,0]);
    }, "hollow"),
    component("push-button rail", .15, p => {
      p.box([.629,.021,.139],[0,.318,0],graphite,.008);
      p.box([.241,.005,.061],[0,.329,.027],rubber);
      for (let i=0;i<6;i++) {
        const x = (i-2.5)*.037;
        p.box([.033,.016,.05],[x,.339,.028],i===5 ? 0xd63c1b : silver);
        p.box([.012,.001,.006],[x,.3475,.04],rubber);
      }
      for (const x of [-.17,.17]) {
        p.disc(.022,.018,[x,.337,.023],rubber);
        p.disc(.018,.002,[x,.347,.023],silver);
        p.box([.002,.001,.011],[x,.348,.035],rubber);
      }
    }),
    component("cassette", .072, p => {
      p.box([.169,.105,.015],[0,.144,.09],0x16181b,.004);
      p.decal(marks.cassette,.158,.052,[0,.16,.098]);
      p.box([.125,.033,.003],[0,.149,.1],0x413930,.002);
      for (const x of [-.042,.042]) {
        p.disc(.014,.004,[x,.149,.102],0xe1d9bf,front);
        p.disc(.008,.005,[x,.149,.103],rubber,front);
      }
      p.box([.054,.016,.002],[0,.149,.102],0x131211);
      p.box([.093,.01,.003],[0,.105,.099],0xaaa796);
    }),
    component("tape door", .061, p => {
      for (const s of [-1,1]) p.box([.009,.109,.013],[s*.09,.149,.105],0x17191b);
      p.box([.19,.037,.015],[0,.079,.104],0x202225,.004);
      p.box([.19,.032,.015],[0,.218,.104],0x202225,.004);
      p.decal(marks.model,.119,.026,[0,.079,.112]);
      p.decal(marks.logo,.119,.029,[0,.218,.112]);
      for(const y of [.059,.235]) p.box([.184,.002,.003],[0,y,.11],silver);
    }, "hollow"),
    component("tuning dial", .095, p => {
      p.box([.368,.066,.016],[0,.28,.086],0x111317,.005);
      p.decal(marks.dial,.34,.054,[0,.28,.0945]);
      p.box([.003,.053,.003],[.042,.28,.096],0xff4c20);
      for(const y of [.25,.31]) p.box([.352,.002,.005],[0,y,.095],silver);
      p.disc(.0038,.003,[-.177,.28,.096],0xf8411c,front);
    }),
    ...[-1,1].map(s => component(s < 0 ? "volume knob" : "tuning knob", .034, p => {
      const x = s*.117, y = .226;
      p.disc(.024,.007,[x,y,.082],rubber,front);
      p.add(new THREE.CylinderGeometry(.019,.019,.016,20,1,true),silver,[x,y,.093],front,marks.knurl);
      p.disc(.017,.003,[x,y,.101],0xe2ded3,front);
      p.box([.002,.011,.002],[x,y+.011,.103],rubber);
    })),
    component("circuit board", .09, p => {
      p.box([.48,.157,.009],[0,.198,.014],0x266651,.004);
      for (let i=0;i<7;i++) {
        p.box([.215-i*.018,.002,.002],[.03,.16+i*.014,.019],0xccaa61);
        p.box([.023,.028,.016],[-.196+i*.061,.21,.028],0x191a1c);
        p.disc(.008,.021,[-.19+i*.061,.142,.031],i%2 ? silver : 0x4d4b91,front);
      }
    }),
    component("battery cover", .052, p => p.box([.21,.068,.012],[0,.083,-.088],0x494b4a,.005)),
    ...[-1,1].map(s => component(s < 0 ? "battery A" : "battery B", .047, p => {
      const x=s*.048, along: [number,number,number] = [0,0,Math.PI/2];
      p.disc(.018,.082,[x,.081,-.036],rubber,along);
      p.disc(.0184,.022,[x+.029,.081,-.036],0xd4894b,along);
      p.disc(.007,.004,[x+.042,.081,-.036],silver,along);
    })),
    speaker(-1), speaker(1),
    component("carry handle", .138, p => {
      for (const x of [-.228,.228]) p.box([.02,.111,.021],[x,.371,-.023],silver,.004);
      p.box([.477,.028,.031],[0,.43,-.023],0x25272a,.007);
      p.box([.432,.004,.002],[0,.435,-.007],0x989990);
    }, "hollow"),
    component("aerial", .033, p => {
      p.disc(.004,.33,[-.2,.467,-.064],silver,[0,0,.42]);
      p.disc(.006,.012,[-.265,.613,-.064],rubber,[0,0,.42]);
    }),
  ];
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
  const uv = tape.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, .89, .18);
  const copper = new THREE.Color(0x64472e);
  const colors = new Float32Array(tape.getAttribute("position").count * 3);
  for (let i = 0; i < colors.length; i += 3) copper.toArray(colors, i);
  tape.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  // One draw and one body for the tape and its cassette.
  const geometry = mergeGeometries([cassette, tape])!;
  tape.dispose();
  return geometry;
}

export function stereoShards(physics: OfficeDestruction, pieces: Piece[], center: THREE.Vector3, material: THREE.Material, resources: Resource[]) {
  return pieces.map(p => {
    const cassette = p.name === "Radio cassette";
    const speaker = p.name.startsWith("Radio speaker"), knob = p.name.endsWith(" knob");
    const battery = p.name === "Radio battery A" || p.name === "Radio battery B";
    const aerial = p.name === "Radio aerial";
    const geometry = cassette ? cassetteWithLooseTape(p.geometry) : p.geometry;
    if (cassette) resources.push(geometry);
    const part = new THREE.Mesh(geometry, material);
    part.name = p.name;
    part.receiveShadow = true;
    part.castShadow = p.mass > .12;
    const local = p.center.clone().negate();
    const radius = speaker ? .098 : knob ? .023 : .018;
    const collider = battery || speaker || knob
      ? new Cylinder(radius, radius, 2 * (battery ? p.half.x : p.half.z), speaker ? 16 : 10)
      : aerial ? new Box(new Vec3(.005,.164,.005))
      : p.volumes?.map(box => box.clone().translate(local)) ?? new Box(new Vec3(p.half.x,p.half.y,p.half.z));
    // Local ejection directions follow the enclosure even after it has been thrown.
    const eject = new THREE.Vector3(p.center.x * 3.4, .44, p.center.z * 14);
    if (cassette) eject.set(.44,.6,2.2);
    if (p.name === "Radio tape door") eject.set(.85,.06,2.3);
    if (p.name === "Radio carry handle") eject.set(-.44,1.2,-.54);
    if (p.name === "Radio rear casing") eject.set(0,.24,-.77);
    if (battery) eject.set(Math.sign(p.center.x)*.79,.65,-1.46);
    if (speaker) eject.set(Math.sign(p.center.x)*.91,.77,1.46);
    const shard = physics.preparePropShard(part, p.center.clone().sub(center), collider, p.mass, eject,
      battery || aerial || speaker ? "metal" : "plastic");
    p.body = shard.body;
    if (battery || speaker || knob || aerial) {
      // Cylinder axes are Y by default. The cells sit across the case and the drivers face forward.
      p.body.shapeOrientations[0].setFromEuler(speaker || knob ? Math.PI/2 : 0, 0, battery ? Math.PI/2 : aerial ? .42 : 0);
      p.body.aabbNeedsUpdate = true;
      p.body.updateMassProperties();
    }
    return shard;
  });
}

// Calculate torque from the lever arm of the strike, then add the motion
// of the clips, springs and hinges that held each component in place.
export function spinStereo(shards: PropShard[], contact: THREE.Vector3, aim: THREE.Vector3, rotation: THREE.Quaternion, inherited: THREE.Vector3, force: number) {
  const spin = new THREE.Vector3(), lever = new THREE.Vector3();
  for (const { body, center, mesh } of shards) {
    const name = mesh.name;
    const side = Math.sign(center.x) || 1;
    lever.set(contact.x-center.x, contact.y-center.y, contact.z-center.z);
    const strength = force / (1 + 3 * lever.length());
    spin.crossVectors(lever,aim).multiplyScalar(22*strength);
    if (name.endsWith("fascia")) spin.add(new THREE.Vector3(4,-side*5,side*1.5));
    else if (name.startsWith("Radio speaker")) spin.set(3*side,-side*5,side*8).multiplyScalar(strength);
    else if (name==="Radio rear casing") spin.x -= 4;
    else if (name==="Radio cassette") spin.set(-2,3.6,-4);
    else if (name==="Radio carry handle" || name==="Radio tape door") spin.x += 7;
    else if (name.startsWith("Radio battery ")) spin.x -= 10;
    else spin.z += 6*side;
    spin.clampLength(0,14).applyQuaternion(rotation).add(inherited);
    body.angularVelocity.set(spin.x,spin.y,spin.z);
  }
}
