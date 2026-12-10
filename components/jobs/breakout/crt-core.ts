import * as THREE from "three";
import { Box, ConvexPolyhedron, Vec3, type Body } from "cannon-es";
import { rigidPart } from "./crt-contents";
import type { OfficeDestruction, PropShard } from "./destruction";
import type { MonitorWorkshop } from "./monitor-workshop";
import type { OfficeMaterial } from "./office-impact-audio";
import type { Resource } from "./weapons";
import { getChassisHull } from "./workshop-chassis";

/** The tray carries the actual workshop out of the plastic case. Only a hit
 * on the exposed tray releases the equipment bolted to it. Both bodies use
 * the original monitor's axes, so the handoff also works mid-throw. */
export class CrtCore {
  private carrier = new THREE.Group();
  private body?: Body;
  private covers: PropShard[] = [];
  private fittings: PropShard[] = [];
  private contacts: THREE.Box3[] = [];
  private pickable: THREE.Mesh[] = [];
  private sheets: THREE.Object3D;
  private closedShell: THREE.Object3D;
  private coverSources: THREE.Object3D[] = [];

  constructor(private mount: THREE.Group, private workshop: MonitorWorkshop,
    private physics: OfficeDestruction, resources: Resource[]) {
    const root = workshop.root;
    this.sheets = root.getObjectByName("Pressed steel CRT chassis")!;
    this.closedShell = root.getObjectByName("Mounted CRT chassis")!;
    this.carrier.name = "Exposed CRT chassis";
    const empty = new THREE.BufferGeometry();
    const material = (this.closedShell as THREE.Mesh<THREE.BufferGeometry, THREE.Material>).material;
    resources.push(empty);
    mount.updateWorldMatrix(true, true);
    const inverse = mount.matrixWorld.clone().invert();

    const fit = (source: THREE.Object3D, mass: number, sound: OfficeMaterial, eject: THREE.Vector3, isCover = false) => {
      const hull = getChassisHull(source);
      const local = new THREE.Matrix4().multiplyMatrices(inverse, source.matrixWorld);
      const vertices = hull?.vertices.map(v => v.clone().applyMatrix4(local));
      const pivot = vertices?.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(vertices.length);
      const part = rigidPart(source, inverse, empty, material, pivot);
      const collider = vertices && hull
        ? new ConvexPolyhedron({
            vertices: vertices.map(p => new Vec3(p.x-part.center.x, p.y-part.center.y, p.z-part.center.z)),
            faces: hull.faces,
          })
        : new Box(new Vec3(part.half.x, part.half.y, part.half.z));
      const piece = physics.preparePropShard(part.mesh, part.center, collider, mass, eject, sound);
      if (isCover) {
        this.coverSources.push(source);
        this.covers.push(piece);
        return;
      }
      this.fittings.push(piece);
      source.traverse(child => {
        if (child instanceof THREE.Mesh) this.pickable.push(child);
      });
      // Thin layers such as the work mat ride the tray during this stage.
      if (source.name !== "Woven work mat") {
        const bounds = vertices ? new THREE.Box3().setFromPoints(vertices) :
          new THREE.Box3().setFromCenterAndSize(part.center, part.half.clone().multiplyScalar(2));
        this.contacts.push(bounds);
      }
    };

    for (const sheet of this.sheets.children) {
      const side = sheet.name.includes("left") ? -1 : sheet.name.includes("right") ? 1 : 0;
      const roof = sheet.name === "Chassis roof panel";
      fit(sheet, .32, "metal", new THREE.Vector3(side * 1.8, roof ? 1.8 : .35, .15), roof || side !== 0);
    }
    for (const [name, mass, sound, rise, forward] of [
      ["CRT tube and deflection yoke", 1.15, "glass", .24, -.7],
      ["CRT power supply", .50, "metal", .20, -.40],
      ["CRT circuit board", .24, "plastic", .24, .72],
      ["Workshop task lamp", .09, "metal", .55, .60],
      ["Woven work mat", .025, "plastic", .16, .30],
      ["Steel work desk", .48, "metal", .15, .50],
      ["Monitor casing", .10, "plastic", .55, 1.25],
      ["Phosphor tube", .16, "glass", .55, 1.25],
      ["Miniature keyboard", .10, "plastic", .55, 1.25],
    ] as const) {
      fit(root.getObjectByName(name)!, mass, sound, new THREE.Vector3(0, rise, forward));
    }
    // Use the visible hardware itself as the target. The rat, its shadow and
    // the gaps through the open housing must never become collision surfaces.
    this.carrier.raycast = (ray, hits) => {
      for (const mesh of this.pickable) THREE.Mesh.prototype.raycast.call(mesh, ray, hits);
      return false;
    };
  }

  uncover(source: Body, point: THREE.Vector3, direction: THREE.Vector3, power: number) {
    const physics = this.physics;
    const root = this.workshop.root;
    const pos = new THREE.Vector3(source.position.x, source.position.y, source.position.z);
    const rotation = new THREE.Quaternion(source.quaternion.x, source.quaternion.y, source.quaternion.z, source.quaternion.w);
    const velocity = new THREE.Vector3(source.velocity.x, source.velocity.y, source.velocity.z);
    this.carrier.position.copy(pos);
    this.carrier.quaternion.copy(rotation);
    this.mount.parent!.add(this.carrier);
    this.carrier.add(root);
    this.workshop.reveal();
    this.workshop.teleport();
    this.closedShell.visible = false;
    this.sheets.visible = true;
    for (const cover of this.coverSources) cover.visible = false;
    if (!this.body) {
      const half = this.contacts.reduce((box, part) => box.union(part), new THREE.Box3())
        .getSize(new THREE.Vector3()).multiplyScalar(.5);
      const mass = this.fittings.reduce((sum, part) => sum + part.body.mass, 0);
      const body = physics.addProp(this.carrier, half, mass, this.contacts, "metal");
      this.body = body;
      physics.onPropImpact(body, (hit, aim, strength) => {
        this.workshop.breakHousing(this.carrier.parent);
        physics.shatterProp(body, this.fittings, hit, aim, Math.min(1.5, strength));
      }, false);
    }
    physics.releaseProp(this.body, pos, rotation, 1, velocity);
    this.body.angularVelocity.copy(source.angularVelocity);
    physics.shatterProp(source, this.covers, point, direction, power, { keepSource: true });
  }

  reset() {
    if (this.body) this.physics.setPropEnabled(this.body, false);
    this.mount.add(this.workshop.root);
    this.closedShell.visible = true;
    this.sheets.visible = false;
    for (const cover of this.coverSources) cover.visible = true;
  }
}
