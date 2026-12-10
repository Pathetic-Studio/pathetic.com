import * as THREE from "three";
import { Box, Vec3, type Body, type ContactEquation } from "cannon-es";
import type { OfficeDestruction, PropShard } from "./destruction";
import { PartBuilder } from "./office-equipment";
import { lightWorkshopMaterial } from "./workshop-light";
import type { OfficeMaterial } from "./office-impact-audio";
import type { Resource } from "./weapons";

type Part = { mesh: THREE.Mesh; center: THREE.Vector3; half: THREE.Vector3 };

// A studio mug with three interlocking pieces of wall. The handle remains bonded
// to its piece. Matching profiles close into one continuous cup before it hits.
function makeMug(material: THREE.Material, resources: Resource[]) {
  const cup = new THREE.Group();
  const profile = [[.003, 0], [.038, 0], [.044, .008], [.052, .094], [.051, .10], [.046, .10], [.045, .093], [.037, .012], [.003, .012]];
  const seams = [0, 1.90, 4.19, Math.PI * 2];
  const seamAt = (angle: number, y: number) => angle + (y > .05 ? .31 : -.18) * Math.cos(angle);

  for (let index = 0; index < 3; index++) {
    const part = new PartBuilder(), positions: number[] = [], faces: number[] = [];
    for (let j = 0; j <= 12; j++) {
      for (const [radius, y] of profile) {
        const angle = THREE.MathUtils.lerp(seamAt(seams[index], y), seamAt(seams[index + 1], y), j / 12);
        positions.push(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
      }
    }
    for (let j = 0; j < 12; j++) for (let k = 0; k < profile.length - 1; k++) {
      const a = j * profile.length + k, b = a + profile.length;
      faces.push(a, a + 1, b, a + 1, b + 1, b);
    }
    for (const offset of [0, 12 * profile.length]) {
      const cut = [0, 1, 7, 0, 7, 8, 1, 2, 7, 2, 3, 6, 2, 6, 7, 3, 4, 5, 3, 5, 6];
      for (let k = 0; k < cut.length; k += 3) faces.push(offset + cut[k], offset + cut[k + (offset ? 1 : 2)], offset + cut[k + (offset ? 2 : 1)]);
    }
    const wall = new THREE.BufferGeometry();
    wall.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3)); wall.setIndex(faces); wall.computeVertexNormals();
    part.add(wall, 0xffe4b2, [0, 0, 0]);
    // Painted rings wrap around the actual fractured wall, so each shard carries its glaze.
    for (const height of [.030, .035]) {
      const radius = THREE.MathUtils.lerp(.044, .052, (height - .008) / .086);
      const start = seamAt(seams[index], height), end = seamAt(seams[index + 1], height);
      const stripe = new THREE.CylinderGeometry(radius+.0002, radius, .0015, 18, 1, true, Math.PI/2-end, end-start);
      part.add(stripe, 0x698378, [0,height,0]);
    }
    if (index === 0) {
      // An ochre-glazed ear curves around an opening large enough to read in silhouette.
      const handle = new THREE.CatmullRomCurve3([[.038, .081, .019], [.066, .086, .033], [.078, .062, .039], [.069, .040, .034], [.040, .029, .021]].map(p => new THREE.Vector3(...p)));
      part.add(new THREE.TubeGeometry(handle, 13, .009, 7, false), 0xb86e35, [0, 0, 0]);
    }
    const { geometry } = part.finish("Earthenware", 0);
    const mesh = new THREE.Mesh(geometry, material); mesh.name = "Mini mug ceramic piece " + (index + 1);
    cup.add(mesh); resources.push(geometry);
  }
  cup.position.set(.30, .026, -.051); cup.name = "Rat's coffee mug";
  return cup;
}

function makeFloppy(material: THREE.Material, resources: Resource[]) {
  const disk = new PartBuilder(), width = .166;
  const outline = [[-.083, -.079], [.083, -.079], [.083, .062], [.066, .079], [-.083, .079]].map(([x, y]) => new THREE.Vector2(x, y));
  disk.add(new THREE.ExtrudeGeometry(new THREE.Shape(outline), { depth: .008, bevelEnabled: false }).rotateX(-Math.PI / 2), 0x324a50, [0, 0, 0]);
  disk.box([width * .80, .001, .064], [0, .009, .032], 0xefe2b9);
  disk.box([.113, .001, .011], [0, .010, .051], 0xb45045);
  for (const row of [-.007, .009]) disk.box([.079, .001, .002], [-.012, .010, row + .022], 0x605859);
  disk.box([.086, .004, .047], [.005, .010, -.050], 0xb9c0bf, .002);
  disk.box([.016, .001, .028], [.025, .013, -.052], 0x343d3e);
  const { geometry } = disk.finish("3.5-inch floppy", 0); resources.push(geometry);
  const mesh = new THREE.Mesh(geometry, material); mesh.name = "Mini floppy disk";
  mesh.position.set(-.308, .025, -.068); mesh.rotation.y = .26;
  return mesh;
}

function makePencil(material: THREE.Material, resources: Resource[]) {
  const pencil = new PartBuilder();
  pencil.add(new THREE.CylinderGeometry(.009, .009, .14, 6), 0xdba341, [0, 0, 0], [0, 0, Math.PI / 2]);
  pencil.add(new THREE.CylinderGeometry(.009, .010, .018, 8), 0xabb0a7, [-.079, 0, 0], [0, 0, Math.PI / 2]);
  pencil.add(new THREE.CylinderGeometry(.009, .009, .012, 8), 0xc88479, [-.094, 0, 0], [0, 0, Math.PI / 2]);
  pencil.add(new THREE.ConeGeometry(.009, .030, 6), 0xdbbc88, [.085, 0, 0], [0, 0, -Math.PI / 2]);
  pencil.add(new THREE.ConeGeometry(.003, .010, 6), 0x464444, [.099, 0, 0], [0, 0, -Math.PI / 2]);
  const { geometry } = pencil.finish("Pencil", 0); resources.push(geometry);
  const mesh = new THREE.Mesh(geometry, material); mesh.name = "Mini pencil";
  mesh.position.set(.08, .029, -.020); mesh.rotation.y = -.12;
  return mesh;
}

/** Keep the same geometry and materials as the attached piece, expressed about
 * its centre of mass in the rigid body's axes. Child meshes can have their own pivots. */
function rigidPart(source: THREE.Object3D, toLocal: THREE.Matrix4, empty: THREE.BufferGeometry, material: THREE.Material): Part {
  const mesh = new THREE.Mesh(empty, material), bounds = new THREE.Box3();
  source.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    const copy = new THREE.Mesh(child.geometry, child.material);
    copy.matrixAutoUpdate = false; copy.matrix.multiplyMatrices(toLocal, child.matrixWorld);
    copy.castShadow = copy.receiveShadow = true;
    child.geometry.computeBoundingBox();
    bounds.union(child.geometry.boundingBox!.clone().applyMatrix4(copy.matrix));
    mesh.add(copy);
  });
  const center = bounds.getCenter(new THREE.Vector3());
  const shift = new THREE.Matrix4().makeTranslation(-center.x, -center.y, -center.z);
  for (const child of mesh.children) child.matrix.premultiply(shift);
  const half = bounds.getSize(new THREE.Vector3()).multiplyScalar(.5).max(new THREE.Vector3(.006, .005, .006));
  mesh.name = source.name;
  return { mesh, center, half };
}

export class CrtContents {
  private loose: PropShard[] = [];
  private mountedParts: PropShard[] = [];
  private cup: Part;
  private cupBody?: Body;
  private ceramic: PropShard[];
  private releaseTime = 0;
  private pendingBreak = false;
  private exiting = new Set<Body>();
  private contact = new THREE.Vector3();
  private normal = new THREE.Vector3();
  private ledge = new THREE.Group();
  private delayedSpill?: { point: THREE.Vector3; direction: THREE.Vector3; power: number; remaining: number };

  constructor(private mount: THREE.Group, workshop: THREE.Group, private physics: OfficeDestruction,
    private cabinet: Body, private glass: PropShard[], resources: Resource[]) {
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .62, side: THREE.DoubleSide });
    lightWorkshopMaterial(material, workshop);
    const empty = new THREE.BufferGeometry();
    resources.push(material, empty);
    // Sheets use bit 2. Give the monitor its own contact bit so internal parts
    // can leave the tapered bezel without the solver catapulting the entire CRT.
    cabinet.collisionFilterGroup = 4;
    for (const { body } of glass) {
      body.collisionFilterGroup = 8;
      body.collisionFilterMask &= ~8;
    }
    mount.updateWorldMatrix(true, true);
    const toLocal = mount.matrixWorld.clone().invert();
    const cup = makeMug(material, resources), disk = makeFloppy(material, resources), pencil = makePencil(material, resources);
    this.ledge.add(cup, disk, pencil);
    workshop.add(this.ledge);
    this.ledge.updateWorldMatrix(true, true);
    const makePart = (source: THREE.Object3D) => rigidPart(source, toLocal, empty, material);
    const shard = (p: Part, mass: number, sound: OfficeMaterial, eject: THREE.Vector3) => physics.preparePropShard(p.mesh, p.center,
      new Box(new Vec3(p.half.x, p.half.y, p.half.z)), mass, eject, sound);
    this.cup = makePart(cup);
    this.ceramic = cup.children.map(child => {
      const p = makePart(child); p.center.sub(this.cup.center);
      return shard(p, .016, "glass", p.center.clone().multiplyScalar(4));
    });
    this.loose = [
      shard(makePart(disk), .035, "plastic", new THREE.Vector3(-.28, .90, 2.8)),
      shard(makePart(pencil), .016, "wood", new THREE.Vector3(.32, .87, 2.6)),
    ];
    const assembly = workshop.getObjectByName("Terminal assembly");
    for (const part of assembly?.children ?? []) {
      const p = makePart(part), tube = part.name === "Phosphor tube", steel = part.name === "Steel work desk";
      this.mountedParts.push(shard(p, steel ? .48 : tube ? .16 : .10, steel ? "metal" : tube ? "glass" : "plastic",
        new THREE.Vector3(p.center.x * .6, steel ? .15 : .55, steel ? .5 : 1.25)));
    }
    const board = workshop.getObjectByName("CRT circuit board");
    if (board) {
      this.mountedParts.push(shard(makePart(board), .24, "plastic", new THREE.Vector3(0, .24, .72)));
    }
  }

  /** The loose objects on the sill go first. Its little terminal stays usable until the cabinet gives way. */
  openScreen(point: THREE.Vector3, direction: THREE.Vector3, power: number) {
    for (const { body } of this.glass) this.ignoreCabinet(body);
    // Give the outgoing glass a head start so it cannot jam the contents against the bezel.
    this.delayedSpill = { point: point.clone(), direction: direction.clone(), power, remaining: .20 };
  }

  private spill(point: THREE.Vector3, direction: THREE.Vector3, power: number) {
    const source = this.cabinet;
    this.ledge.visible = false;
    this.delayedSpill = undefined;
    this.physics.shatterProp(source, this.loose, point, direction, Math.min(1.3, power), { keepSource: true });
    for (const { body } of this.loose) this.ignoreCabinet(body);
    const { mesh, center, half } = this.cup;
    if (!this.cupBody) {
      let scene: THREE.Object3D = this.mount;
      while (scene.parent) scene = scene.parent;
      scene.add(mesh);
      this.cupBody = this.physics.addProp(mesh, half, .048, undefined, "glass");
      this.cupBody.addEventListener("collide", this.touch);
      this.physics.onPropImpact(this.cupBody, (hit, aim, strength) => this.breakCup(hit, aim, strength), false);
    }
    const rotation = new THREE.Quaternion(source.quaternion.x, source.quaternion.y, source.quaternion.z, source.quaternion.w);
    const radius = center.clone().applyQuaternion(rotation);
    const position = radius.clone().add(new THREE.Vector3(source.position.x, source.position.y, source.position.z));
    const velocity = new THREE.Vector3(source.angularVelocity.x, source.angularVelocity.y, source.angularVelocity.z).cross(radius);
    velocity.add(new THREE.Vector3(source.velocity.x, source.velocity.y, source.velocity.z)).add(new THREE.Vector3(.23, 1.20, 2.6).applyQuaternion(rotation));
    this.pendingBreak = false; this.releaseTime = this.physics.world.time;
    this.physics.releaseProp(this.cupBody, position, rotation, 1, velocity);
    this.ignoreCabinet(this.cupBody);
    this.cupBody.angularVelocity.set(source.angularVelocity.x + 3, source.angularVelocity.y, source.angularVelocity.z - .9);
  }

  releaseMountedParts(point: THREE.Vector3, direction: THREE.Vector3, power: number) {
    if (this.ledge.visible) this.spill(point, direction, power);
    this.physics.shatterProp(this.cabinet, this.mountedParts, point, direction, Math.min(power, 1.5), { keepSource: true });
  }

  // Defer the actual split until Cannon has finished solving the contact.
  private touch = ({ body, contact }: { body: Body; contact: ContactEquation }) => {
    const mug = this.cupBody;
    if (!mug || this.pendingBreak || this.physics.world.time - this.releaseTime < .14 || (body.mass > 0 && body.mass < .5)) return;
    if (Math.abs(contact.getImpactVelocityAlongNormal()) < 1.7) return;
    const offset = contact.bi === mug ? contact.ri : contact.rj;
    this.contact.set(mug.position.x + offset.x, mug.position.y + offset.y, mug.position.z + offset.z);
    this.normal.set(contact.ni.x, contact.ni.y, contact.ni.z).multiplyScalar(contact.bi === mug ? -1 : 1);
    this.pendingBreak = true;
  };

  private breakCup(point: THREE.Vector3, direction: THREE.Vector3, power: number) {
    this.pendingBreak = false;
    if (this.cupBody?.world) this.physics.shatterProp(this.cupBody, this.ceramic, point, direction, Math.min(power, .8));
  }

  private ignoreCabinet(body: Body) {
    body.collisionFilterMask &= ~this.cabinet.collisionFilterGroup;
    this.exiting.add(body);
  }

  update(dt: number) {
    const pending = this.delayedSpill;
    if (pending) {
      pending.remaining -= dt;
      if (pending.remaining <= 0) this.spill(pending.point, pending.direction, pending.power);
    }
    if (this.pendingBreak) this.breakCup(this.contact, this.normal, .57);
    if (this.exiting.size && this.cabinet.aabbNeedsUpdate) this.cabinet.updateAABB();
    for (const body of this.exiting) {
      if (body.aabbNeedsUpdate) body.updateAABB();
      if (body.world && this.cabinet.world && body.aabb.overlaps(this.cabinet.aabb)) continue;
      body.collisionFilterMask |= this.cabinet.collisionFilterGroup;
      this.exiting.delete(body);
    }
  }

  reset() {
    this.pendingBreak = false;
    this.ledge.visible = true;
    this.delayedSpill = undefined;
    for (const body of this.exiting) body.collisionFilterMask |= this.cabinet.collisionFilterGroup;
    this.exiting.clear();
    if (this.cupBody) this.physics.setPropEnabled(this.cupBody, false);
  }
}
