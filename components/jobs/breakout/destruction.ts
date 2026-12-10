import * as CANNON from "cannon-es";
import * as THREE from "three";
import { fractureGeometry, type FracturePiece } from "./fracture-geometry";
import { createWallCells, createWallChipGeometry, type WallPiece } from "./wall-fracture";
import { applyOfficeFinish } from "./office-finish";
import { ELECTRIC_STAR } from "./weapon-options";
import type { OfficeImpactAudio, OfficeMaterial } from "./office-impact-audio";

export const ROOM = { half: 6, height: 4.8, thickness: 0.2 };
export const BREAKOUT_TARGET = 16;
type WallSupport = { outline: THREE.Vector2[]; neighbours: Panel[]; framed: boolean };
type Panel = { mesh: THREE.Mesh; body: CANNON.Body; half: THREE.Vector3; broken: boolean; front: boolean; side: number; index: number; start: number; count: number; positions: Float32Array; fragments: WallPiece[]; support: WallSupport };
type Debris = { mesh: THREE.Mesh; body: CANNON.Body; age: number; wall?: boolean; ownsGeometry?: boolean };
export type PropShard = { mesh: THREE.Mesh; center: CANNON.Vec3; body: CANNON.Body; eject?: CANNON.Vec3 };
type WallCrumb = { position: THREE.Vector3; velocity: THREE.Vector3; rotation: THREE.Quaternion; restRotation: THREE.Quaternion; size: THREE.Vector3; spin: THREE.Vector3; age: number; grounded: boolean; settled: boolean };
type FractureKind = "wood" | "plaster" | "metal";
type Chunk = { mesh: THREE.Mesh; body: CANNON.Body; piece: FracturePiece; dynamic: boolean; removed: boolean; surface: Destructible };
type Attachment = { object: THREE.Object3D; position: THREE.Vector3; rotation: THREE.Quaternion; scale: THREE.Vector3 };
type Hanging = Attachment & { support: THREE.Object3D; half: THREE.Vector3; mass: number; sound: OfficeMaterial; body?: CANNON.Body };
type PropPart = { shape: CANNON.Box; half: THREE.Vector3; center: THREE.Vector3 };
type RoundCollider = { topRadius: number; bottomRadius: number };
type Prop = { parts: PropPart[]; round?: RoundCollider; object: THREE.Object3D; body: CANNON.Body; shape: CANNON.Box; half: THREE.Vector3; scale: THREE.Vector3; home: THREE.Vector3; rotation: THREE.Quaternion; enabled: boolean; probes: THREE.Vector3[]; previousPosition: THREE.Vector3; previousRotation: THREE.Quaternion };
type SuspendedTile = { brokenMaterial?: THREE.Material; onOpen?: () => void };
type Destructible = { attachments: Attachment[]; original: THREE.Mesh; bodies: CANNON.Body[]; chunks: Chunk[]; activated: boolean; blocksPlayer: boolean; strength: number; hp: number; kind: FractureKind; sound: OfficeMaterial; suspendedTile?: SuspendedTile };
export type FractureOptions = { kind: FractureKind; sound?: OfficeMaterial; body?: CANNON.Body; bodies?: CANNON.Body[]; blocksPlayer?: boolean; strength?: number; pieces?: number; suspendedTile?: SuspendedTile };

/** Opposite parallel axes give identical SAT results; contact faces stay intact. */
function reduceWallCollisionAxes(shape: CANNON.ConvexPolyhedron) {
  const axes: CANNON.Vec3[] = [], edges: CANNON.Vec3[] = [];
  for (const normal of shape.faceNormals) if (!axes.some(axis => Math.abs(axis.dot(normal)) > 1 - 1e-10)) axes.push(normal.clone());
  for (const edge of shape.uniqueEdges) if (!edges.some(axis => Math.abs(axis.dot(edge)) > 1 - 1e-10)) edges.push(edge);
  shape.uniqueAxes = axes; shape.uniqueEdges = edges;
}

/** Static panels become bounded, sleeping rigid bodies only when fractured. */
export class OfficeDestruction {
  readonly world = new CANNON.World({ gravity: new CANNON.Vec3(0, -15, 0), allowSleep: true });
  readonly targets: THREE.Object3D[] = [];
  readonly panels: Panel[] = [];
  readonly debris: Debris[] = [];
  readonly props: Prop[] = [];
  broken = 0;
  private destructibles: Destructible[] = [];
  private hangings: Hanging[] = [];
  private hangingPart = new WeakMap<THREE.Object3D, Hanging>();
  private propImpacts = new WeakMap<CANNON.Body, {
    fracture(point: THREE.Vector3, direction: THREE.Vector3, power: number, surface: THREE.Object3D): boolean | void;
    countsTowardsExit: boolean;
    onNearbyImpulse?: () => void;
  }>();
  private preparedShards: PropShard[] = [];
  private grip: { anchor: CANNON.Body; joint: CANNON.PointToPointConstraint; target: THREE.Vector3 } | null = null;
  private rigidAttachments = new Map<THREE.Mesh, CANNON.Body>();
  private blockerRay = new THREE.Raycaster();
  private fractureRay = new THREE.Raycaster();
  private supportEdges = new Map<Chunk, Set<Chunk>>();
  private supportAnchors = new Set<Chunk>();
  private supportDirty = false;
  private propSweep = new THREE.Raycaster();
  private sweepStart = new THREE.Vector3();
  private sweepEnd = new THREE.Vector3();
  private sweepDelta = new THREE.Vector3();
  private sweepNormal = new THREE.Vector3();
  private contactNormal = new THREE.Vector3();
  private nextPosition = new THREE.Vector3();
  private nextRotation = new THREE.Quaternion();
  private woodCore = new THREE.MeshStandardMaterial({ color: 0x9b7854, roughness: .95 });
  private metalCore = new THREE.MeshStandardMaterial({ color: 0x8a8e8f, roughness: .55, metalness: .3 });
  private wallMaterial = new THREE.MeshStandardMaterial({ color: 0xbab7aa, roughness: .92, vertexColors: true, shadowSide: THREE.FrontSide });
  private hitMaterial = new THREE.MeshBasicMaterial({ visible: false });
  private wallGeometry = new THREE.BufferGeometry();
  private walls = new THREE.Mesh(this.wallGeometry, this.wallMaterial);
  private collisionCache: THREE.Object3D[] = [];
  private aimHits: THREE.Intersection[] = [];
  private aimBounds = new THREE.Box3();
  private aimEnd = new THREE.Vector3();
  private collisionDirty = true;
  private collisionBounds = new WeakMap<THREE.Object3D, { box: THREE.Box3; frame: number }>();
  private movingCollisionTargets = new WeakSet<THREE.Object3D>();
  private collisionFrame = 0;
  private solidCache: { mesh: THREE.Mesh; bounds: THREE.Box3 }[] = [];
  private solidDirty = true;
  private wallSides: { mesh: THREE.Mesh; body: CANNON.Body; panels: Panel[] }[] = [];
  private sweptBounds = new THREE.Box3();
  private sweepCandidates: THREE.Mesh[] = [];
  private sweepHits: THREE.Intersection[] = [];
  private releaseStart = new THREE.Vector3();
  private supportRay = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  private surfaceHits: THREE.Intersection[] = [];
  private fragmentMaterial = new THREE.MeshStandardMaterial({ color: 0xe4ddcb, roughness: 1 });
  private physicsMaterial = new CANNON.Material("office");
  private wallCrumbs: WallCrumb[];
  private crumbMesh: THREE.InstancedMesh;
  private crumbVertices: THREE.Vector3[];
  private crumbCursor = 0;
  private crumbPose = new THREE.Object3D();
  private crumbRotation = new THREE.Quaternion();
  private crumbEuler = new THREE.Euler();
  private crumbCorner = new THREE.Vector3();
  private carpet: CANNON.Body;
  private bodySounds = new WeakMap<CANNON.Body, OfficeMaterial>();
  private surfaceSounds = new WeakMap<CANNON.Body, OfficeMaterial>();
  private lastLanding = new WeakMap<CANNON.Body, number>();
  private soundPoint = new CANNON.Vec3();
  private sweepContact = new THREE.Vector3();
  private rubbleEnergy = 0;
  private rubblePoint = new THREE.Vector3();
  private rubbleDelay = .055;
  private fallingSupport?: { chunk: Chunk; mass: number; age: number };

  constructor(private scene: THREE.Scene, private limit: number, private audio?: Pick<OfficeImpactAudio, "listening" | "land" | "strike" | "rubble">) {
    applyOfficeFinish(this.wallMaterial, "plaster"); applyOfficeFinish(this.fragmentMaterial, "plaster");
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    (this.world.solver as CANNON.GSSolver).iterations = 6;
    this.world.defaultContactMaterial.friction = 0.65;
    this.world.defaultContactMaterial.restitution = 0.1;
    this.walls.receiveShadow = true;
    this.walls.castShadow = true;
    scene.add(this.walls);
    const crumbLimit = Math.min(32, Math.max(12, Math.round(limit * .4))), crumbGeometry = createWallChipGeometry();
    this.crumbMesh = new THREE.InstancedMesh(crumbGeometry, this.wallMaterial, crumbLimit);
    this.crumbMesh.name = "Rear wall plaster chips";
    this.crumbMesh.receiveShadow = true; this.crumbMesh.frustumCulled = false; this.crumbMesh.visible = false; this.crumbMesh.count = 0;
    this.crumbMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(this.crumbMesh);
    const vertices = new Map<string, THREE.Vector3>(), chipPositions = crumbGeometry.getAttribute("position");
    for (let i = 0; i < chipPositions.count; i++) {
      const point = new THREE.Vector3().fromBufferAttribute(chipPositions, i); vertices.set(point.toArray().join(","), point);
    }
    this.crumbVertices = [...vertices.values()];
    this.wallCrumbs = Array.from({ length: crumbLimit }, () => ({
      position: new THREE.Vector3(), velocity: new THREE.Vector3(), rotation: new THREE.Quaternion(), restRotation: new THREE.Quaternion(),
      size: new THREE.Vector3(), spin: new THREE.Vector3(), age: Infinity, grounded: false, settled: false,
    }));
    const floor = this.carpet = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
    floor.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this.world.addBody(floor);
    const positions: number[] = [], normals: number[] = [], colors: number[] = [];
    for (let side = 0; side < 4; side++) {
      // A solid wall has no internal seams. Only install its individual cells
      // in the physics world when the first opening is actually made.
      const sideways = side >= 2;
      const size = new THREE.Vector3(sideways ? ROOM.thickness : 2 * ROOM.half, ROOM.height, sideways ? 2 * ROOM.half : ROOM.thickness);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), this.hitMaterial);
      mesh.userData.roomWall = true;
      mesh.position.set(sideways ? (side === 2 ? -ROOM.half : ROOM.half) : 0, ROOM.height / 2,
        sideways ? 0 : (side === 0 ? -ROOM.half : ROOM.half)); mesh.updateMatrixWorld(true);
      const shell = { mesh, body: this.addStaticBox(mesh.position, size.multiplyScalar(.5)), panels: [] as Panel[] };
      shell.body.material = this.physicsMaterial;
      this.wallSides.push(shell);
      for (const cell of createWallCells(side, ROOM.half, ROOM.height, ROOM.thickness)) {
        reduceWallCollisionAxes(cell.shape);
        for (const piece of cell.fragments) reduceWallCollisionAxes(piece.shape);
        const mesh = new THREE.Mesh(cell.geometry, this.hitMaterial);
        mesh.position.copy(cell.center); mesh.quaternion.copy(cell.rotation); mesh.updateMatrixWorld(true);
        const rendered = cell.geometry.clone().applyMatrix4(mesh.matrixWorld);
        const p = rendered.getAttribute("position"), n = rendered.getAttribute("normal"), c = rendered.getAttribute("color");
        const start = positions.length / 3;
        const originalPositions = new Float32Array(p.array);
        positions.push(...originalPositions); normals.push(...n.array); colors.push(...c.array);
        rendered.dispose();
        const body = new CANNON.Body({ mass: 0, material: this.physicsMaterial, shape: cell.shape });
        body.position.set(cell.center.x, cell.center.y, cell.center.z);
        body.quaternion.set(cell.rotation.x, cell.rotation.y, cell.rotation.z, cell.rotation.w);
        const panel: Panel = {
          mesh, body, half: cell.size.clone().multiplyScalar(.5), broken: false, front: side === 0, side,
          index: this.panels.length, start, count: p.count, positions: originalPositions, fragments: cell.fragments,
          support: { outline: cell.outline, neighbours: [], framed: false },
        };
        mesh.userData.panel = panel;
        shell.panels.push(panel); this.panels.push(panel); this.targets.push(mesh); scene.add(mesh);
      }
      this.connectPlaster(shell.panels);
    }
    this.wallGeometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.wallGeometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    this.wallGeometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    this.wallGeometry.computeBoundingSphere();
  }

  /** Furniture damage alone does not expose the landscape. */
  get exteriorOpen() {
    return this.panels.some(panel => panel.broken) || this.destructibles.some(surface => surface.activated && surface.original.position.y > ROOM.height - .3);
  }

  get shadowsMoving() {
    return this.world.bodies.some(body => body.mass > 0 && body.sleepState !== CANNON.Body.SLEEPING)
      || this.debris.some(debris => debris.age > 10);
  }

  get pickRevision() { return this.collisionDirty ? -1 : this.collisionFrame; }

  private listenToBody(body: CANNON.Body, material: OfficeMaterial) {
    if (!this.audio || this.bodySounds.has(body)) return;
    this.bodySounds.set(body, material);
    body.addEventListener("collide", this.collide);
  }

  private collide = ({ target, body: other, contact }: { target: CANNON.Body; body: CANNON.Body; contact: CANNON.ContactEquation }) => {
    if (!this.audio?.listening || target.mass <= 0) return;
    // Cannon notifies both bodies for every point in a new contact manifold.
    // Let the smaller moving part voice the pair, once, at its contact point.
    if (other.mass > 0 && (target.mass > other.mass || (target.mass === other.mass && target.id > other.id))) return;
    if (this.world.time - (this.lastLanding.get(target) ?? -1) < .065) return;
    const speed = contact.getImpactVelocityAlongNormal();
    if (speed <= 1) return;
    contact.bi.position.vadd(contact.ri, this.soundPoint);
    this.landing(target, this.soundPoint, speed, other === this.carpet, other.mass === 0 ? this.surfaceSounds.get(other) : undefined);
    // A fresh wall slab can graze its neighbours as it comes out of the wall.
    // Reserve the loose grit sound for when it actually drops onto a surface.
    const supportNormalY = contact.bi === target ? -contact.ni.y : contact.ni.y;
    if (this.bodySounds.get(target) === "plaster" && target.velocity.y < -1.7 && supportNormalY > .45) {
      this.collectRubble(this.soundPoint, .13 * Math.sqrt(target.mass) * (speed - 1));
    }
  };

  private landing(body: CANNON.Body, point: { x: number; y: number; z: number }, speed: number, carpet: boolean, support?: OfficeMaterial) {
    const now = this.world.time;
    if (speed <= 1 || now - (this.lastLanding.get(body) ?? -1) < .065) return;
    const material = this.bodySounds.get(body);
    if (!material) return;
    this.lastLanding.set(body, now);
    this.audio?.land(material, point, speed, body.mass, carpet, support);
  }

  private collectRubble(point: { x: number; y: number; z: number }, energy: number) {
    this.rubbleEnergy += energy;
    this.rubblePoint.x += point.x * energy;
    this.rubblePoint.y += point.y * energy;
    this.rubblePoint.z += point.z * energy;
  }

  private flushRubble(delta: number) {
    // Bin simultaneous chip contacts into a small handful of pours. This
    // clock also runs when only visual chips are falling and Cannon is asleep.
    this.rubbleDelay = Math.max(this.rubbleEnergy ? 0 : .055, this.rubbleDelay - delta);
    if (!this.rubbleEnergy || this.rubbleDelay > 0) return;
    if (this.audio?.listening && this.rubbleEnergy >= .07) {
      const strength = -Math.expm1(-this.rubbleEnergy);
      this.audio.rubble(this.rubblePoint.divideScalar(this.rubbleEnergy), strength);
      this.rubbleDelay = .15 + .10 * strength;
    }
    this.rubblePoint.set(0, 0, 0); this.rubbleEnergy = 0;
  }

  /** Reused by all of a tool's collision probes within the frame. */
  get collisionTargets() {
    if (this.collisionDirty) {
      this.collisionCache = [...this.targets, ...this.debris.map(item => item.mesh)];
      this.collisionBounds = new WeakMap();
      this.movingCollisionTargets = new WeakSet([
        ...this.props.filter(prop => prop.enabled).map(prop => prop.object),
        ...this.debris.map(piece => piece.mesh),
      ]);
      this.collisionFrame++;
      this.collisionDirty = false;
    }
    return this.collisionCache;
  }

  /** Narrow the tool's sweep once before tracing every corner of its shape. */
  collisionCandidates(bounds: THREE.Box3) {
    return this.collisionTargets.filter(object => this.boundsFor(object).intersectsBox(bounds));
  }

  private boundsFor(object: THREE.Object3D) {
    let cached = this.collisionBounds.get(object);
    if (!cached) { cached = { box: new THREE.Box3(), frame: -1 }; this.collisionBounds.set(object, cached); }
    if (cached.frame < 0 || (this.movingCollisionTargets.has(object) && cached.frame !== this.collisionFrame)) {
      cached.box.setFromObject(object); cached.frame = this.collisionFrame;
    }
    return cached.box;
  }

  closestHit(ray: THREE.Raycaster, reach: number, includeDebris = false) {
    const candidates = this.collisionTargets;
    this.aimBounds.makeEmpty().expandByPoint(ray.ray.origin).expandByPoint(ray.ray.at(reach, this.aimEnd));
    this.aimHits.length = 0;
    const far = ray.far; ray.far = Math.min(far, reach);
    for (const target of includeDebris ? candidates : this.targets) {
      const bounds = this.boundsFor(target);
      if (this.aimBounds.intersectsBox(bounds) && ray.ray.intersectsBox(bounds)) ray.intersectObject(target, true, this.aimHits);
    }
    ray.far = far;
    const first = this.aimHits[0];
    if (first?.object.userData.pickupProxy) {
      // Desk tools can overlap in portrait or after a drop. Prefer the actual
      // tool or equipment under the pointer over a neighbouring pickup proxy.
      const visible = this.aimHits.find(hit => !hit.object.userData.pickupProxy);
      if (visible && (visible.object.userData.weapon || this.propImpacts.has(visible.object.userData.propBody))) return visible;
    }
    return first;
  }

  private connectPlaster(panels: Panel[]) {
    const edges = new Map<string, Panel>();
    const vertex = (p: THREE.Vector2) => Math.round(p.x * 1e5) + "," + Math.round(p.y * 1e5);
    for (const panel of panels) {
      const support = panel.support, points = support.outline;
      for (let i = 0; i < points.length; i++) {
        const a = points[i], b = points[(i + 1) % points.length];
        if ((Math.abs(a.x - b.x) < 1e-6 && Math.abs(Math.abs(a.x) - ROOM.half) < 1e-6) ||
            (Math.abs(a.y - b.y) < 1e-6 && (a.y < 1e-6 || a.y > ROOM.height - 1e-6))) support.framed = true;
        const first = vertex(a), second = vertex(b);
        const key = first < second ? first + "/" + second : second + "/" + first;
        const other = edges.get(key);
        if (other) { support.neighbours.push(other); other.support.neighbours.push(panel); }
        else edges.set(key, panel);
      }
    }
  }

  /** A shot grazing a ragged lip can dislodge it. An open hole lets the shot through. */
  projectileHit(ray: THREE.Raycaster, reach: number, edgeReach = .48): THREE.Intersection | undefined {
    let hit = this.closestHit(ray, reach, true);
    const { origin, direction } = ray.ray;
    for (const [index, side] of this.wallSides.entries()) {
      if (side.body.world) continue;
      const sideways = index >= 2, sign = index % 2 === 0 ? -1 : 1;
      const axis = sideways ? "x" : "z";
      if (direction[axis] * sign <= .025) continue;
      const plane = sign * (ROOM.half - ROOM.thickness / 2);
      const distance = (plane - origin[axis]) / direction[axis];
      if (distance < ray.near || distance > Math.min(reach, ray.far) || (hit && hit.distance <= distance + .015)) continue;
      const across = sideways ? -(origin.z + distance * direction.z) : origin.x + distance * direction.x;
      const y = origin.y + distance * direction.y;
      if (Math.abs(across) >= ROOM.half || y <= 0 || y >= ROOM.height) continue;
      const lip = this.chippedEdge(side.panels, across, y, edgeReach);
      if (lip) {
        const point = sideways ? new THREE.Vector3(plane, lip.y, -lip.x) : new THREE.Vector3(lip.x, lip.y, plane);
        hit = { object: lip.mesh, point, distance, normal: new THREE.Vector3(0, 0, -sign) };
      }
    }
    return hit;
  }

  private chippedEdge(panels: Panel[], x: number, y: number, reach: number) {
    let nearest = reach ** 2, contactX = 0, contactY = 0, edge: Panel | undefined;
    for (const panel of panels) {
      if (panel.broken || !panel.support.neighbours.some(p => p.broken)) continue;
      const points = panel.support.outline;
      for (let i = 0; i < points.length; i++) {
        const a = points[i], b = points[(i + 1) % points.length], dx = b.x - a.x, dy = b.y - a.y;
        const t = THREE.MathUtils.clamp(((x-a.x)*dx + (y-a.y)*dy) / (dx*dx + dy*dy || 1), 0, 1);
        const px = a.x + t*dx, py = a.y + t*dy, d = (px-x)**2 + (py-y)**2;
        if (d < nearest) { nearest = d; contactX = px; contactY = py; edge = panel; }
      }
    }
    return edge ? { mesh: edge.mesh, x: contactX, y: contactY } : undefined;
  }

  private releaseUnsupported(panels: Panel[], direction: THREE.Vector3) {
    const attached = new Set(panels.filter(p => !p.broken && p.support.framed));
    // Set iteration also visits the neighbours added during the walk.
    for (const p of attached) for (const next of p.support.neighbours) if (!next.broken) attached.add(next);
    for (const p of panels) if (!p.broken && !attached.has(p)) this.fracture(p, direction, 1, p.fragments, p.mesh.position, 5);
  }

  hangRearWallPicture(picture: THREE.Object3D, half: THREE.Vector3) {
    picture.updateWorldMatrix(true, true);
    const ray = new THREE.Raycaster(picture.position.clone().add(new THREE.Vector3(0, 0, 1)), new THREE.Vector3(0, 0, -1));
    const panel: Panel | undefined = ray.intersectObjects(this.panels.filter(p => p.front).map(p => p.mesh), false)[0]?.object.userData.panel;
    if (!panel) return;
    panel.mesh.attach(picture);
    this.hang(picture, half, .48);
  }

  hang(object: THREE.Object3D, half: THREE.Vector3, mass: number, sound: OfficeMaterial = "plastic") {
    const hanging: Hanging = { object, support: object.parent!, half, mass, sound,
      position: object.position.clone(), rotation: object.quaternion.clone(), scale: object.scale.clone() };
    this.hangings.push(hanging);
    object.traverse(child => this.hangingPart.set(child, hanging));
  }

  private unpin(hanging: Hanging) {
    const { object, support, mass, half } = hanging;
    if (object.parent !== support) return hanging.body!;
    this.scene.attach(object);
    const outward = new THREE.Vector3(0, 0, 1).applyQuaternion(object.quaternion);
    object.position.addScaledVector(outward, half.z + .012);
    const body = hanging.body ??= this.addProp(object, half, mass, undefined, hanging.sound);
    this.releaseProp(body, object.position, object.quaternion, 1, outward.multiplyScalar(.42));
    body.angularVelocity.set(.8, .2, -.32);
    return body;
  }

  movingBody(object: THREE.Object3D) {
    for (let part: THREE.Object3D | null = object; part && part !== this.scene; part = part.parent) {
      const body: CANNON.Body | undefined = part.userData.propBody ?? part.userData.detachedBody;
      if (body?.world && body.mass > 0) return body;
    }
  }

  electrifySurface(object: THREE.Object3D, point: THREE.Vector3, direction: THREE.Vector3) {
    const body = this.movingBody(object);
    if (body && !this.propImpacts.has(body)) return;
    this.hit(object, point, direction, ELECTRIC_STAR.power, 0, "fractures-only", ELECTRIC_STAR.radius);
  }

  canGrab(object: THREE.Object3D) {
    return this.hangingPart.has(object) || !!this.movingBody(object);
  }

  beginGrab(object: THREE.Object3D, point: THREE.Vector3) {
    const hanging = this.hangingPart.get(object);
    const body = hanging ? this.unpin(hanging) : this.movingBody(object);
    if (!body?.world) return false;
    this.endGrab();
    const anchor = new CANNON.Body({ type: CANNON.Body.KINEMATIC, collisionFilterMask: 0, collisionResponse: false });
    anchor.position.set(point.x, point.y, point.z);
    const pivot = body.pointToLocalFrame(anchor.position);
    const joint = new CANNON.PointToPointConstraint(body, pivot, anchor, new CANNON.Vec3(), body.mass * 85);
    this.world.addBody(anchor); this.world.addConstraint(joint);
    this.grip = { anchor, joint, target: point.clone() };
    body.wakeUp();
    // If a bottom folder is pulled out of a sleeping pile, the ones resting on it should fall.
    for (const prop of this.props) {
      if (prop.enabled && prop.body !== body &&
          prop.body.position.distanceTo(body.position) <= prop.body.boundingRadius + body.boundingRadius + .02) prop.body.wakeUp();
    }
    return true;
  }

  moveGrab(target: THREE.Vector3) { this.grip?.target.copy(target); }

  get grabbedOnSupport() {
    const body = this.grip?.joint.bodyA;
    if (!body || body.velocity.lengthSquared() > .36 || body.angularVelocity.lengthSquared() > 1.5) return false;
    if (this.world.time - (this.lastLanding.get(body) ?? -1) < .18) return false;
    return this.world.contacts.some(contact => contact.enabled && (
      (contact.bi === body && contact.ni.y < -.55) || (contact.bj === body && contact.ni.y > .55)
    ));
  }

  endGrab() {
    if (!this.grip) return;
    this.world.removeConstraint(this.grip.joint); this.world.removeBody(this.grip.anchor);
    this.grip = null;
  }

  get hangingObjects() {
    return this.hangings.map(({ object, support }) => ({ object, pinned: object.parent === support }));
  }

  private updateWallCell(panel: Panel) {
    const positions = this.wallGeometry.getAttribute("position") as THREE.BufferAttribute;
    const offset = panel.start * 3;
    if (panel.broken) (positions.array as Float32Array).fill(0, offset, offset + panel.positions.length);
    else (positions.array as Float32Array).set(panel.positions, offset);
    positions.addUpdateRange(offset, panel.positions.length);
    positions.needsUpdate = true;
  }

  private shedWallCrumbs(panel: Panel, point: THREE.Vector3, power: number, count: number) {
    if (!panel.front) return;
    // These are solid plaster flakes at the actual rear-wall contact. Their
    // small floor/wall bounces avoid adding dozens of SAT pairs to room physics.
    for (let i = 0; i < count; i++) {
      const crumb = this.wallCrumbs[this.crumbCursor++ % this.wallCrumbs.length];
      crumb.age = 0; crumb.grounded = crumb.settled = false;
      const grain = i % 3 === 0 ? .8 : .38;
      crumb.size.set(.04 + Math.random() * .065, .035 + Math.random() * .06, .07 + Math.random() * .055).multiplyScalar(grain);
      crumb.position.set(THREE.MathUtils.clamp(point.x + (Math.random() - .5) * .2, -ROOM.half + .15, ROOM.half - .15),
        THREE.MathUtils.clamp(point.y + (Math.random() - .5) * .18, .06, ROOM.height - .06), Math.max(-ROOM.half + ROOM.thickness * .5 + .06, point.z + .025));
      crumb.velocity.set((Math.random() - .5) * 2.4, .6 + Math.random() * 1.3 + Math.min(power, 4) * .08, .55 + Math.random() * .9);
      crumb.rotation.setFromEuler(this.crumbEuler.set((Math.random() - .5) * .5, (Math.random() - .5) * .5, Math.random() * Math.PI * 2));
      crumb.restRotation.setFromEuler(this.crumbEuler.set(Math.PI * .5, 0, Math.random() * Math.PI * 2));
      crumb.spin.set((Math.random() - .5) * 13, (Math.random() - .5) * 13, (Math.random() - .5) * 13);
    }
    this.syncWallCrumbs();
  }

  private syncWallCrumbs() {
    let count = 0;
    for (const crumb of this.wallCrumbs) {
      if (crumb.age >= 3.1) continue;
      this.crumbPose.position.copy(crumb.position); this.crumbPose.quaternion.copy(crumb.rotation);
      this.crumbPose.scale.copy(crumb.size); this.crumbPose.updateMatrix();
      this.crumbMesh.setMatrixAt(count++, this.crumbPose.matrix);
    }
    this.crumbMesh.count = count; this.crumbMesh.visible = count > 0;
    if (count) this.crumbMesh.instanceMatrix.needsUpdate = true;
  }

  private stepWallCrumbs(delta: number, elapsed: number) {
    if (!this.crumbMesh.visible) return;
    for (const crumb of this.wallCrumbs) {
      crumb.age += elapsed;
      if (crumb.age >= 3.1 || crumb.settled) continue;
      if (crumb.grounded) {
        crumb.rotation.slerp(crumb.restRotation, 1 - Math.exp(-14 * delta));
        if (crumb.rotation.angleTo(crumb.restRotation) < .01) { crumb.rotation.copy(crumb.restRotation); crumb.settled = true; }
      } else {
        crumb.velocity.y -= 15 * delta; crumb.position.addScaledVector(crumb.velocity, delta);
        this.crumbRotation.setFromEuler(this.crumbEuler.set(crumb.spin.x * delta, crumb.spin.y * delta, crumb.spin.z * delta));
        crumb.rotation.multiply(this.crumbRotation); crumb.spin.multiplyScalar(Math.exp(-delta * .8));
        const edge = ROOM.half - .12;
        if (Math.abs(crumb.position.x) > edge) { crumb.position.x = Math.sign(crumb.position.x) * edge; crumb.velocity.x *= -.22; }
        if (crumb.position.z < -edge) { crumb.position.z = -edge; crumb.velocity.z = Math.abs(crumb.velocity.z) * .22; }
      }
      let bottom = Infinity;
      for (const vertex of this.crumbVertices) {
        this.crumbCorner.copy(vertex).multiply(crumb.size).applyQuaternion(crumb.rotation);
        bottom = Math.min(bottom, this.crumbCorner.y);
      }
      if (crumb.position.y + bottom < .004 || crumb.grounded) {
        crumb.position.y = .004 - bottom;
        if (!crumb.grounded) {
          if (this.audio?.listening && crumb.velocity.y < -1) {
            this.collectRubble(crumb.position, -crumb.velocity.y * crumb.size.x * .36);
          }
          const bounce = Math.max(0, -crumb.velocity.y * .17);
          crumb.velocity.y = bounce; crumb.velocity.x *= .45; crumb.velocity.z *= .45; crumb.spin.multiplyScalar(.35);
          if (bounce < .55) { crumb.grounded = true; crumb.velocity.set(0, 0, 0); }
        }
      }
    }
    this.syncWallCrumbs();
  }

  private clearWallCrumbs() {
    this.rubblePoint.set(0, 0, 0); this.rubbleEnergy = 0; this.rubbleDelay = .055;
    for (const crumb of this.wallCrumbs) crumb.age = Infinity;
    this.crumbCursor = 0; this.crumbMesh.count = 0; this.crumbMesh.visible = false;
  }

  crumbleSnapshot() {
    return { active: this.crumbMesh.count, limit: this.wallCrumbs.length, airborne: this.wallCrumbs.filter(crumb => crumb.age < 3.1 && !crumb.grounded).length,
      drawCalls: Number(this.crumbMesh.visible) };
  }

  addProp(object: THREE.Object3D, half: THREE.Vector3, mass = 8, collider?: THREE.Box3[] | RoundCollider, sound: OfficeMaterial = "plastic") {
    const shape = new CANNON.Box(new CANNON.Vec3(half.x, half.y, half.z));
    const body = new CANNON.Body({ mass, material: this.physicsMaterial, linearDamping: 0.16, angularDamping: 0.3, sleepSpeedLimit: 0.25, sleepTimeLimit: 0.6 });
    const round = collider && !Array.isArray(collider) ? collider : undefined;
    const parts: PropPart[] = Array.isArray(collider) && collider.length ? collider.map(volume => {
      const extent = volume.getSize(new THREE.Vector3()).multiplyScalar(.5);
      return { shape: new CANNON.Box(new CANNON.Vec3(extent.x, extent.y, extent.z)), half: extent, center: volume.getCenter(new THREE.Vector3()) };
    }) : round ? [] : [{ shape, half: half.clone(), center: new THREE.Vector3() }];
    const probes: THREE.Vector3[] = [];
    if (round) this.fitRoundCollider(body, probes, round.topRadius, round.bottomRadius, half.y);
    for (const part of parts) {
      body.addShape(part.shape, new CANNON.Vec3(part.center.x, part.center.y, part.center.z));
      for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) {
        if (x || y || z) probes.push(new THREE.Vector3(x * part.half.x, y * part.half.y, z * part.half.z).add(part.center));
      }
    }
    body.position.copy(object.position as unknown as CANNON.Vec3);
    body.quaternion.set(object.quaternion.x, object.quaternion.y, object.quaternion.z, object.quaternion.w);
    body.sleep();
    this.props.push({ parts, round, object, body, shape, half: half.clone(), scale: object.scale.clone(), home: object.position.clone(), rotation: object.quaternion.clone(), enabled: true, probes, previousPosition: object.position.clone(), previousRotation: object.quaternion.clone() });
    object.traverse(child => { child.userData.propBody = body; });
    this.targets.push(object); this.collisionDirty = true; this.solidDirty = true;
    this.listenToBody(body, sound);
    this.world.addBody(body);
    return body;
  }

  private fitRoundCollider(body: CANNON.Body, probes: THREE.Vector3[], top: number, bottom: number, halfHeight: number) {
    if (body.shapes[0]) body.removeShape(body.shapes[0]);
    const cylinder = new CANNON.Cylinder(top, bottom, halfHeight * 2, 12);
    body.addShape(cylinder);
    probes.length = 0;
    // Leave ordinary rim contacts to the solver so the cup can pivot on its base.
    // Inner probes still catch a fast-moving cup before it crosses a thin desk.
    for (const p of cylinder.vertices) probes.push(new THREE.Vector3(p.x, p.y, p.z).multiplyScalar(.965));
    probes.push(new THREE.Vector3(0, halfHeight * .965, 0), new THREE.Vector3(0, -halfHeight * .965, 0));
  }

  setPropEnabled(body: CANNON.Body, enabled: boolean) {
    const prop = this.props.find(item => item.body === body); if (!prop) return;
    const index = this.targets.indexOf(prop.object);
    // Equipping one tool also visits the other tools. Leaving an already
    // enabled display alone must not wake it and restart room physics.
    if (prop.enabled === enabled && prop.object.visible === enabled && Boolean(body.world) === enabled && (index !== -1) === enabled) return;
    prop.enabled = enabled; prop.object.visible = enabled;
    if (enabled) {
      if (!body.world) this.world.addBody(body);
      if (index === -1) this.targets.push(prop.object);
      body.wakeUp();
    } else {
      if (body.world) this.world.removeBody(body);
      if (index !== -1) this.targets.splice(index, 1);
      body.velocity.setZero(); body.angularVelocity.setZero(); body.sleep();
    }
    this.collisionDirty = true; this.solidDirty = true;
  }

  moveProp(body: CANNON.Body, position: THREE.Vector3, rememberHome = false) {
    const prop = this.props.find(item => item.body === body); if (!prop) return;
    this.scaleProp(prop, prop.scale.x, prop.scale.y, prop.scale.z);
    body.position.set(position.x, position.y, position.z);
    body.quaternion.set(prop.rotation.x, prop.rotation.y, prop.rotation.z, prop.rotation.w);
    body.updateInertiaWorld(true);
    body.velocity.setZero(); body.angularVelocity.setZero(); body.force.setZero(); body.torque.setZero(); body.aabbNeedsUpdate = true;
    prop.object.position.copy(position); prop.object.quaternion.copy(prop.rotation); prop.object.updateMatrixWorld(true);
    this.collisionFrame++;
    if (rememberHome) prop.home.copy(position);
    if (prop.enabled) body.wakeUp();
  }

  private scaleProp(prop: Prop, x: number, y: number, z: number) {
    const { object, shape, body, half, scale } = prop;
    const hx = half.x * x / scale.x, hy = half.y * y / scale.y, hz = half.z * z / scale.z;
    if (object.scale.x === x && object.scale.y === y && object.scale.z === z
      && shape.halfExtents.x === hx && shape.halfExtents.y === hy && shape.halfExtents.z === hz) return;
    object.scale.set(x, y, z);
    shape.halfExtents.set(hx, hy, hz);
    if (prop.round) {
      const radial = Math.max(x / scale.x, z / scale.z);
      this.fitRoundCollider(body, prop.probes, prop.round.topRadius * radial, prop.round.bottomRadius * radial, hy);
    }
    let index = 0;
    for (const [i, part] of prop.parts.entries()) {
      const h = part.shape.halfExtents, o = body.shapeOffsets[i];
      h.set(part.half.x * x / scale.x, part.half.y * y / scale.y, part.half.z * z / scale.z);
      o.set(part.center.x * x / scale.x, part.center.y * y / scale.y, part.center.z * z / scale.z);
      part.shape.updateConvexPolyhedronRepresentation(); part.shape.updateBoundingSphereRadius();
      for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const dz of [-1, 0, 1]) {
        if (dx || dy || dz) prop.probes[index++].set(o.x + dx * h.x, o.y + dy * h.y, o.z + dz * h.z);
      }
    }
    body.updateBoundingRadius();
    // Use the local envelope for release inertia, independent of world rotation.
    shape.calculateLocalInertia(body.mass, body.inertia);
    body.invInertia.set(
      body.inertia.x > 0 && !body.fixedRotation ? 1 / body.inertia.x : 0,
      body.inertia.y > 0 && !body.fixedRotation ? 1 / body.inertia.y : 0,
      body.inertia.z > 0 && !body.fixedRotation ? 1 / body.inertia.z : 0,
    );
    body.updateInertiaWorld(true); body.aabbNeedsUpdate = true;

  }

  /** Return a held display to physics at its exact visible world pose. */
  releaseProp(body: CANNON.Body, position: THREE.Vector3, rotation: THREE.Quaternion, scale: number, velocity: THREE.Vector3, from?: THREE.Vector3) {
    const prop = this.props.find(item => item.body === body);
    if (!prop || !Number.isFinite(scale) || scale <= 0) return;
    this.setPropEnabled(body, true);
    this.scaleProp(prop, scale, scale, scale);
    body.position.set(position.x, position.y, position.z);
    body.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w); body.quaternion.normalize();
    body.updateInertiaWorld(true);
    body.velocity.set(velocity.x, velocity.y, velocity.z);
    body.angularVelocity.setZero(); body.force.setZero(); body.torque.setZero(); body.aabbNeedsUpdate = true;
    if (from) {
      // The visible model can be touching a wall during the pickup/swing blend.
      // Sweep its final oriented footprint from the player's side before Cannon
      // sees it. A broken panel is absent from the same query as normal movement.
      const clearance = Math.min(ROOM.height / 2 - .01, body.boundingRadius + ROOM.thickness / 2 + .02);
      const edge = ROOM.half - clearance;
      this.releaseStart.set(THREE.MathUtils.clamp(from.x, -edge, edge),
        THREE.MathUtils.clamp(from.y, clearance, ROOM.height - clearance), THREE.MathUtils.clamp(from.z, -edge, edge));
      prop.previousPosition.copy(this.releaseStart); prop.previousRotation.copy(rotation);
      const footprint = this.sweptBounds.makeEmpty();
      for (const probe of prop.probes) footprint.expandByPoint(this.sweepEnd.copy(probe).applyQuaternion(rotation).add(position));
      const relevant = this.intactSolids().filter(({ mesh, bounds }) =>
        mesh.userData.roomWall || mesh.userData.panel || bounds.intersectsBox(footprint));
      this.sweepProp(prop, relevant);
    }
    let floorY = 0;
    for (const point of prop.probes) floorY = Math.max(floorY, -this.sweepStart.copy(point).applyQuaternion(rotation).y);
    body.position.y = Math.max(floorY + .002, body.position.y);
    prop.object.position.set(body.position.x, body.position.y, body.position.z);
    prop.object.quaternion.set(body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w); prop.object.updateMatrixWorld(true);
    prop.previousPosition.copy(prop.object.position); prop.previousRotation.copy(prop.object.quaternion);
    this.collisionFrame++; body.wakeUp();
  }

  addStaticBox(position: THREE.Vector3, half: THREE.Vector3) {
    const body = new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(half.x, half.y, half.z)) });
    body.position.set(position.x, position.y, position.z);
    this.world.addBody(body);
    return body;
  }

  /** Prepare one compound body for a decoration, without adding idle physics. */
  addRigidAttachment(mesh: THREE.Mesh, mass = .14) {
    mesh.updateWorldMatrix(true, true);
    const body = new CANNON.Body({ mass, material: this.physicsMaterial, linearDamping: .2, angularDamping: .3, sleepTimeLimit: .6, sleepSpeedLimit: .3 });
    const inverse = mesh.matrixWorld.clone().invert(), local = new THREE.Matrix4();
    const position = new THREE.Vector3(), rotation = new THREE.Quaternion(), scale = new THREE.Vector3();
    mesh.traverse(child => {
      if (child === mesh || !(child instanceof THREE.Mesh) || !(child.geometry instanceof THREE.BoxGeometry)) return;
      local.copy(inverse).multiply(child.matrixWorld).decompose(position, rotation, scale);
      const { width, height, depth } = child.geometry.parameters;
      body.addShape(new CANNON.Box(new CANNON.Vec3(width * Math.abs(scale.x) / 2, height * Math.abs(scale.y) / 2, depth * Math.abs(scale.z) / 2)),
        new CANNON.Vec3(position.x, position.y, position.z), new CANNON.Quaternion(rotation.x, rotation.y, rotation.z, rotation.w));
    });
    if (body.shapes.length) { body.sleep(); this.rigidAttachments.set(mesh, body); this.listenToBody(body, "metal"); }
  }

  private releaseRigidAttachment(mesh: THREE.Mesh, body: CANNON.Body) {
    if (this.debris.length >= this.limit) this.removeDebris(0);
    this.scene.attach(mesh); mesh.updateWorldMatrix(true, true);
    body.position.set(mesh.position.x, mesh.position.y, mesh.position.z);
    body.quaternion.set(mesh.quaternion.x, mesh.quaternion.y, mesh.quaternion.z, mesh.quaternion.w);
    const outward = new THREE.Vector3(0, 0, .55).applyQuaternion(mesh.quaternion);
    body.velocity.set(outward.x, outward.y - .25, outward.z);
    body.angularVelocity.set(.7, -.4, .8); body.force.setZero(); body.torque.setZero(); body.aabbNeedsUpdate = true;
    body.updateInertiaWorld(true); this.world.addBody(body); body.wakeUp();
    // A detached handle should receive impacts as one body, without damaging
    // its former drawer or inheriting one of that drawer's independent shards.
    mesh.traverse(child => { delete child.userData.fracturable; delete child.userData.fractureChunk; });
    mesh.userData.detachedBody = body;
    this.debris.push({ mesh, body, age: 0 }); this.collisionDirty = true; this.solidDirty = true;
  }

  /** Prepared while the office loads; impact only activates nearby rigid shards. */
  addFracturableMesh(mesh: THREE.Mesh, options: FractureOptions) {
    mesh.updateWorldMatrix(true, false);
    const bounds = new THREE.Box3().setFromObject(mesh), size = bounds.getSize(new THREE.Vector3());
    const longest = Math.max(size.x, size.y, size.z);
    const count = options.pieces ?? Math.min(28, Math.max(6, Math.round(longest * 4)));
    const surface: Destructible = { attachments: [], original: mesh, bodies: [...(options.bodies ?? []), ...(options.body ? [options.body] : [])], chunks: [], activated: false, blocksPlayer: !!options.blocksPlayer, strength: options.strength ?? 2, hp: options.strength ?? 2, kind: options.kind, sound: options.sound ?? options.kind, suspendedTile: options.suspendedTile };
    const coreMaterial = options.kind === "wood" ? this.woodCore : options.kind === "metal" ? this.metalCore : this.fragmentMaterial;
    for (const piece of fractureGeometry(mesh, count)) {
      const chunkMesh = new THREE.Mesh(piece.geometry, options.suspendedTile?.brokenMaterial ?? mesh.material);
      const core = new THREE.Mesh(piece.hull, coreMaterial);
      // Scale around the hull bounds (not its off-centre mass pivot) so the
      // interior sits at least 3mm behind even a very thin desktop laminate.
      piece.hull.computeBoundingBox();
      const coreBounds = piece.hull.boundingBox!, coreSize = coreBounds.getSize(new THREE.Vector3()), coreCenter = coreBounds.getCenter(new THREE.Vector3());
      for (const axis of ["x", "y", "z"] as const) {
        const inset = Math.min(.0035, coreSize[axis] * .28);
        core.scale[axis] = Math.max(.44, 1 - inset * 2 / Math.max(.0001, coreSize[axis]));
        core.position[axis] = coreCenter[axis] * (1 - core.scale[axis]);
      }
      chunkMesh.add(core);
      chunkMesh.position.copy(piece.center); chunkMesh.visible = false; chunkMesh.castShadow = !!options.blocksPlayer; chunkMesh.receiveShadow = true;
      const body = new CANNON.Body({ mass: 0, material: this.physicsMaterial, shape: piece.shape, linearDamping: .2, angularDamping: .3, sleepTimeLimit: .6, sleepSpeedLimit: .3 });
      body.position.set(piece.center.x, piece.center.y, piece.center.z);
      const chunk: Chunk = { mesh: chunkMesh, body, piece, dynamic: false, removed: false, surface };
      chunkMesh.userData.fractureChunk = chunk; core.userData.fractureChunk = chunk;
      // Prepared shards stay detached until prewarm or impact. Invisible
      // scene children would still pay for matrix updates every frame.
      surface.chunks.push(chunk); chunkMesh.updateMatrixWorld(true);
    }
    if (!surface.chunks.length) return;
    // One compound static body per intact surface keeps the broadphase small.
    // The separate shard bodies are only activated after a strike.
    if (!surface.bodies.length) {
      const body = new CANNON.Body({ mass: 0, material: this.physicsMaterial });
      const center = bounds.getCenter(new THREE.Vector3()); body.position.set(center.x, center.y, center.z);
      for (const chunk of surface.chunks) body.addShape(chunk.piece.shape, new CANNON.Vec3(chunk.piece.center.x - center.x, chunk.piece.center.y - center.y, chunk.piece.center.z - center.z));
      surface.bodies.push(body);
    }
    if (surface.sound === "wood" || surface.sound === "partition") {
      for (const body of surface.bodies) this.surfaceSounds.set(body, surface.sound);
      for (const chunk of surface.chunks) this.surfaceSounds.set(chunk.body, surface.sound);
    }
    for (const body of surface.bodies) if (!body.world) this.world.addBody(body);
    mesh.traverse(child => { child.userData.fracturable = surface; });
    this.destructibles.push(surface);
    if (!this.targets.includes(mesh)) this.targets.push(mesh);
    this.collisionDirty = true; this.solidDirty = true;
  }

  private supportNodes(mesh: THREE.Mesh) {
    const surface = mesh.userData.fracturable as Destructible | undefined;
    if (!surface) return [];
    if (!this.supportEdges.has(surface.chunks[0])) {
      for (const chunk of surface.chunks) this.supportEdges.set(chunk, new Set());
      // Adjacent cells must share a face, not merely a corner. These edges are
      // prepared once; a missing middle shard severs the real support path.
      for (let a = 0; a < surface.chunks.length; a++) for (let b = a + 1; b < surface.chunks.length; b++) {
        const first = surface.chunks[a], second = surface.chunks[b], shared: THREE.Vector3[] = [];
        for (const v of first.piece.shape.vertices) {
          const point = new THREE.Vector3(v.x, v.y, v.z).add(first.piece.center);
          if (second.piece.shape.vertices.some(w => point.distanceToSquared(new THREE.Vector3(w.x, w.y, w.z).add(second.piece.center)) < .000036)) shared.push(point);
        }
        let face = false;
        for (let i = 2; i < shared.length && !face; i++) face = new THREE.Vector3().subVectors(shared[1], shared[0]).cross(new THREE.Vector3().subVectors(shared[i], shared[0])).lengthSq() > 1e-8;
        if (face) { this.supportEdges.get(first)!.add(second); this.supportEdges.get(second)!.add(first); }
      }
    }
    return surface.chunks;
  }

  private chunksAt(mesh: THREE.Mesh, point: THREE.Vector3) {
    return this.supportNodes(mesh).filter(chunk => {
      const local = point.clone().sub(chunk.piece.center), shape = chunk.piece.shape;
      return shape.faces.every((face, i) => {
        const normal = shape.faceNormals[i], vertex = shape.vertices[face[0]];
        return normal.x * (local.x - vertex.x) + normal.y * (local.y - vertex.y) + normal.z * (local.z - vertex.z) <= .009;
      });
    });
  }

  /** A foot or fixed frame attachment: only the shard at this point is anchored. */
  anchorMesh(mesh: THREE.Mesh, point: THREE.Vector3) {
    for (const chunk of this.chunksAt(mesh, point)) this.supportAnchors.add(chunk);
  }

  /** Directed support prevents a drawer pedestal hanging from its own desktop. */
  connectSupports(support: THREE.Mesh, dependent: THREE.Mesh, point: THREE.Vector3, dependentPoint = point) {
    const from = this.chunksAt(support, point), to = this.chunksAt(dependent, dependentPoint);
    for (const a of from) for (const b of to) this.supportEdges.get(a)!.add(b);
  }

  private supportedChunks() {
    const reached = new Set<Chunk>(), queue = [...this.supportAnchors].filter(chunk => !chunk.dynamic && !chunk.removed);
    for (const chunk of queue) reached.add(chunk);
    for (let i = 0; i < queue.length; i++) for (const next of this.supportEdges.get(queue[i]) ?? []) {
      if (!next.dynamic && !next.removed && !reached.has(next)) { reached.add(next); queue.push(next); }
    }
    return reached;
  }

  supportSnapshot() {
    const supported = this.supportedChunks();
    return [...this.supportEdges.keys()].map(chunk => ({ name: chunk.surface.original.name, remaining: !chunk.dynamic && !chunk.removed, supported: supported.has(chunk) }));
  }

  private settleSupports(struck?: Destructible) {
    if (!this.supportDirty) return;
    this.supportDirty = false;
    const supported = this.supportedChunks();
    let collapse: Chunk | undefined, fallingMass = 0;
    for (const chunk of this.supportEdges.keys()) {
      if (chunk.dynamic || chunk.removed || supported.has(chunk)) continue;
      this.activateSurface(chunk.surface);
      this.releaseChunk(chunk, chunk.piece.center, new THREE.Vector3(0, -1, 0), .35);
      if (chunk.surface !== struck && this.audio?.listening) {
        fallingMass += chunk.body.mass;
        if (!collapse || chunk.body.mass > collapse.body.mass) collapse = chunk;
      }
      chunk.body.velocity.set(0, -.35, 0);
      chunk.body.angularVelocity.scale(.28, chunk.body.angularVelocity);
    }
    if (collapse && fallingMass >= .45 && fallingMass > (this.fallingSupport?.mass ?? 0)) {
      this.fallingSupport = { chunk: collapse, mass: fallingMass, age: 0 };
    }
    this.supportDirty = false;
  }

  private soundMovingSupport(dt: number) {
    const pending = this.fallingSupport;
    if (!pending) return;
    const { chunk, mass } = pending;
    pending.age += dt;
    // Separating shelves should creak as the joint visibly gives way. A piece
    // resting on another support never gets that second break.
    if (!this.audio?.listening || !chunk.body.world || pending.age > .45) this.fallingSupport = undefined;
    else if (pending.age >= .08 && chunk.body.position.y < chunk.piece.center.y - .035) {
      this.audio.strike(chunk.surface.sound, chunk.body.position, Math.min(3, 1 + mass * .35), true, mass);
      this.fallingSupport = undefined;
    }
  }

  /** Call only around shader compilation while the loading view is active. */
  setFracturePrewarm(visible: boolean) {
    // Send the loose glass and stereo parts through the existing hidden warm
    // frame. Their first visible impact only enables already prepared objects.
    for (const { mesh, body } of this.preparedShards) if (!body.world) {
      mesh.frustumCulled = !visible;
      if (visible) this.scene.add(mesh);
      else mesh.removeFromParent();
    }
    if (visible && !this.crumbMesh.count) {
      this.crumbPose.position.set(0, 2, -ROOM.half + .2); this.crumbPose.quaternion.identity(); this.crumbPose.scale.setScalar(.08); this.crumbPose.updateMatrix();
      this.crumbMesh.setMatrixAt(0, this.crumbPose.matrix); this.crumbMesh.instanceMatrix.needsUpdate = true;
      this.crumbMesh.count = 1; this.crumbMesh.visible = true;
    } else if (!visible) this.syncWallCrumbs();
    for (const surface of this.destructibles) for (const chunk of surface.chunks) {
      chunk.mesh.visible = visible || (surface.activated && !chunk.removed);
      if (chunk.mesh.visible) { if (!chunk.mesh.parent) this.scene.add(chunk.mesh); }
      else chunk.mesh.removeFromParent();
    }
  }

  fractureSnapshot() {
    return this.destructibles.map(surface => ({
      name: surface.original.name, kind: surface.kind, activated: surface.activated,
      released: surface.chunks.filter(chunk => chunk.dynamic || chunk.removed).length,
      total: surface.chunks.length,
      samples: surface.chunks.filter(chunk => !chunk.dynamic && !chunk.removed).map(chunk => chunk.piece.center.toArray()),
    }));
  }

  /** Real remaining geometry, including U-shaped desk openings, blocks walking. */
  blockedAt(x: number, z: number, radius = .22) {
    const targets = this.destructibles.filter(s => s.blocksPlayer).flatMap(s => s.activated ? s.chunks.filter(c => !c.dynamic && !c.removed).map(c => c.mesh) : [s.original]);
    this.blockerRay.far = 3.2;
    for (const [dx, dz] of [[0, 0], [radius, 0], [-radius, 0], [0, radius], [0, -radius]]) {
      this.blockerRay.set(new THREE.Vector3(x + dx, 3.5, z + dz), new THREE.Vector3(0, -1, 0));
      if (this.blockerRay.intersectObjects(targets, false).some(hit => hit.point.y > .35)) return true;
    }
    return false;
  }

  private activateSurface(surface: Destructible) {
    if (surface.activated) return;
    surface.activated = true; surface.original.visible = false; this.broken++; this.collisionDirty = true; this.solidDirty = true;
    for (const chunk of surface.chunks) {
      if (!chunk.mesh.parent) this.scene.add(chunk.mesh);
      chunk.mesh.updateMatrixWorld(true);
    }
    // Whole handles detach as one body; frame rails stay with a panel piece.
    // Their original local transforms are restored when the room resets.
    surface.original.updateWorldMatrix(true, true);
    for (const child of [...surface.original.children]) {
      const hanging = this.hangingPart.get(child);
      if (hanging) { this.unpin(hanging); continue; }
      surface.attachments.push({ object: child, position: child.position.clone(), rotation: child.quaternion.clone(), scale: child.scale.clone() });
      const rigid = child instanceof THREE.Mesh ? this.rigidAttachments.get(child) : undefined;
      if (rigid) { this.releaseRigidAttachment(child as THREE.Mesh, rigid); continue; }
      const center = new THREE.Box3().setFromObject(child).getCenter(new THREE.Vector3());
      const nearest = surface.chunks.reduce((best, chunk) => chunk.piece.center.distanceToSquared(center) < best.piece.center.distanceToSquared(center) ? chunk : best);
      nearest.mesh.attach(child); child.traverse(object => { object.userData.fractureChunk = nearest; });
    }
    for (const prop of this.props) if (prop.enabled) prop.body.wakeUp();
    surface.suspendedTile?.onOpen?.();
    const index = this.targets.indexOf(surface.original); if (index !== -1) this.targets.splice(index, 1);
    for (const body of surface.bodies) if (body.world) this.world.removeBody(body);
    for (const chunk of surface.chunks) {
      chunk.mesh.visible = true;
      if (!chunk.body.world) this.world.addBody(chunk.body);
      this.targets.push(chunk.mesh);
    }
  }

  private releaseChunk(chunk: Chunk, point: THREE.Vector3, direction: THREE.Vector3, power: number) {
    if (chunk.dynamic || chunk.removed) return;
    if (this.debris.length >= this.limit) this.removeDebris(0);
    chunk.dynamic = true; this.collisionDirty = true; this.solidDirty = true; this.supportDirty = true;
    const target = this.targets.indexOf(chunk.mesh); if (target !== -1) this.targets.splice(target, 1);
    chunk.body.type = CANNON.Body.DYNAMIC;
    chunk.body.mass = Math.max(.2, Math.min(2, chunk.piece.size.x * chunk.piece.size.y * chunk.piece.size.z * 4));
    this.listenToBody(chunk.body, chunk.surface.sound);
    chunk.body.updateMassProperties(); chunk.body.wakeUp();
    chunk.mesh.userData.detachedBody = chunk.body;
    const away = chunk.mesh.position.clone().sub(point).normalize();
    chunk.body.velocity.set(direction.x * power * .7 + away.x * 1.8, direction.y * power * .7 + away.y * 1.8 + .6, direction.z * power * .7 + away.z * 1.8);
    chunk.body.angularVelocity.set((Math.random() - .5) * 5, (Math.random() - .5) * 5, (Math.random() - .5) * 5);
    if (chunk.surface.suspendedTile || (chunk.surface.kind === "plaster" && point.y > ROOM.height - .3)) {
      // A broken suspended panel drops clear of its grid first. Large immediate
      // rotations can wedge its corners above the roof and fling its contents.
      chunk.body.position.y -= Math.max(.11, chunk.piece.size.y);
      chunk.body.velocity.set(.45 * away.x, -Math.max(2.8, power * .55), .45 * away.z);
      chunk.body.angularVelocity.scale(.3, chunk.body.angularVelocity);
      chunk.body.aabbNeedsUpdate = true;
      chunk.mesh.position.y = chunk.body.position.y;
      chunk.mesh.updateMatrixWorld(true);
    }
    this.debris.push({ mesh: chunk.mesh, body: chunk.body, age: 0 });
  }

  onPropImpact(body: CANNON.Body, fracture: (point: THREE.Vector3, direction: THREE.Vector3, power: number, surface: THREE.Object3D) => boolean | void, countsTowardsExit = true, onNearbyImpulse?: () => void) {
    this.propImpacts.set(body, { fracture, countsTowardsExit, onNearbyImpulse });
  }

  preparePropShard(mesh: THREE.Mesh, center: THREE.Vector3, shape: CANNON.Shape | THREE.Box3[], mass: number, eject?: THREE.Vector3, sound: OfficeMaterial = "plastic"): PropShard {
    const body = new CANNON.Body({ mass, material: this.physicsMaterial, linearDamping: .19,
      angularDamping: .34, sleepSpeedLimit: .24, sleepTimeLimit: .55 });
    if (Array.isArray(shape)) {
      for (const bounds of shape) {
        const half = bounds.getSize(new THREE.Vector3()).multiplyScalar(.5);
        const offset = bounds.getCenter(new THREE.Vector3());
        body.addShape(new CANNON.Box(new CANNON.Vec3(half.x, half.y, half.z)), new CANNON.Vec3(offset.x, offset.y, offset.z));
      }
    } else body.addShape(shape);
    this.listenToBody(body, sound);
    mesh.traverse(child => { child.userData.detachedBody = body; });
    const shard = { mesh, center: new CANNON.Vec3(center.x, center.y, center.z), body,
      eject: eject && new CANNON.Vec3(eject.x, eject.y, eject.z) };
    this.preparedShards.push(shard);
    return shard;
  }

  shatterProp(source: CANNON.Body, shards: PropShard[], hit: THREE.Vector3, direction: THREE.Vector3, power: number, { keepSource = false } = {}) {
    if (!source.world) return;
    // A blow through the back of an intact CRT also breaks its glass face.
    if (!keepSource && this.audio?.listening && shards.some(shard => this.bodySounds.get(shard.body) === "glass")) {
      this.audio.strike("glass", hit, Math.min(1, power * .25), true);
    }
    const velocity = source.velocity.clone(), spin = source.angularVelocity.clone();
    if (!keepSource) {
      if (this.grip?.joint.bodyA === source) this.endGrab();
      this.setPropEnabled(source, false);
    }
    const strike = new CANNON.Vec3(direction.x, direction.y, direction.z);
    const contact = new CANNON.Vec3(hit.x, hit.y, hit.z);
    const offset = new CANNON.Vec3(), away = new CANNON.Vec3(), outward = new CANNON.Vec3();
    for (const [i, shard] of shards.entries()) {
      if (this.debris.length >= this.limit) this.removeDebris(0);
      source.quaternion.vmult(shard.center, offset);
      const body = shard.body;
      source.position.vadd(offset, body.position);
      body.quaternion.copy(source.quaternion);
      body.position.vsub(contact, away);
      const kick = Math.min(power, 3) / ((1 + away.length()) * (1 + body.mass));
      away.normalize();
      spin.cross(offset, body.velocity);
      body.velocity.vadd(velocity, body.velocity);
      body.velocity.addScaledVector(kick, away, body.velocity);
      body.velocity.addScaledVector(kick * .7, strike, body.velocity);
      if (shard.eject) {
        source.quaternion.vmult(shard.eject, outward);
        body.velocity.addScaledVector(kick, outward, body.velocity);
      }
      body.angularVelocity.set(spin.x + Math.cos(i) * kick, spin.y + Math.sin(i * 2.4) * kick, spin.z + kick);
      body.force.setZero(); body.torque.setZero();
      body.previousPosition.copy(body.position); body.previousQuaternion.copy(body.quaternion);
      body.aabbNeedsUpdate = true; body.updateInertiaWorld(true); body.wakeUp();
      const mesh = shard.mesh;
      mesh.scale.setScalar(1);
      mesh.position.set(body.position.x, body.position.y, body.position.z);
      mesh.quaternion.set(body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w);
      this.scene.add(mesh); mesh.updateMatrixWorld(true);
      this.world.addBody(body);
      this.debris.push({ mesh, body, age: 0 });
    }
    this.collisionDirty = true;
  }

  hit(object: THREE.Object3D, point: THREE.Vector3, direction: THREE.Vector3, power: number, radius: number,
    sound: "all" | "fractures-only" = "all", plasterRadius = 0) {
    if (power <= 0) return;
    const body = object.userData.propBody as CANNON.Body | undefined;
    const impact = body && this.propImpacts.get(body);
    if (impact) {
      if (body?.world && power > 0) {
        const firstBreak = impact.fracture(point, direction, power, object);
        if (firstBreak !== false || !body.world) this.audio?.strike(object.userData.impactMaterial ?? this.bodySounds.get(body) ?? "plastic", point, power, true, body.mass);
        if (impact.countsTowardsExit && firstBreak !== false) this.broken++;
      }
      return;
    }
    const looseRear = object.userData.rearShard as Panel | undefined;
    if (looseRear) {
      const index = this.debris.findIndex(d => d.mesh === object);
      if (index >= 0) {
        this.audio?.strike("plaster", point, power, true);
        this.shedWallCrumbs(looseRear, point, power, 12);
        this.removeDebris(index);
      }
      return;
    }
    const hanging = this.hangingPart.get(object);
    if (hanging && hanging.object.parent === hanging.support) {
      if (sound === "all") this.audio?.strike(hanging.sound, point, power, false, hanging.mass);
      const body = this.unpin(hanging);
      // Tip the print off its pin without driving it back through its own wall.
      const across = direction.clone().projectOnPlane(new THREE.Vector3(0, 0, 1).applyQuaternion(hanging.object.quaternion));
      body.velocity.x += across.x * 1.3; body.velocity.y += across.y * 1.3; body.velocity.z += across.z * 1.3;
      body.angularVelocity.z += THREE.MathUtils.clamp((point.x - body.position.x) * 8, -2, 2);
      return;
    }
    // Newly released shards already receive their impact velocity below.
    const existingDebris = this.debris.slice();
    const source = object.userData.fracturable as Destructible | undefined;
    const struckChunk = object.userData.fractureChunk as Chunk | undefined;
    const surface = source ?? struckChunk?.surface;
    if (surface) {
      surface.hp -= power;
      let releasedMass = 0;
      if (surface.activated || surface.hp <= 0) {
        this.activateSurface(surface);
        let hitChunk = struckChunk;
        if (!hitChunk) {
          // The first strike hits the original surface. Resolve the polygon
          // directly under that point once the prepared shards are visible.
          const rayDirection = direction.clone().normalize();
          this.fractureRay.set(point.clone().addScaledVector(rayDirection, -.12), rayDirection);
          this.fractureRay.far = .45;
          const candidates = surface.chunks.filter(chunk => !chunk.dynamic && !chunk.removed).map(chunk => chunk.mesh);
          const hit = this.fractureRay.intersectObjects(candidates, false)[0];
          hitChunk = hit?.object.userData.fractureChunk as Chunk | undefined;
        }
        const hitRadius = Math.max(.32, Math.min(radius * .68, .85));
        let nearest: Chunk | undefined, nearestDistance = Infinity;
        for (const chunk of surface.chunks) {
          if (chunk.dynamic || chunk.removed) continue;
          const distance = chunk.mesh.position.distanceTo(point);
          if (distance < nearestDistance) { nearest = chunk; nearestDistance = distance; }
          if (surface.suspendedTile || distance < hitRadius || chunk === hitChunk) {
            this.releaseChunk(chunk, point, direction, power);
            releasedMass += chunk.body.mass;
          }
        }
        if (!hitChunk && nearest && !nearest.dynamic) {
          this.releaseChunk(nearest, point, direction, power);
          releasedMass += nearest.body.mass;
        }
      }
      if (releasedMass > 0 || sound === "all") {
        const material = releasedMass > 0 ? surface.sound : object.userData.impactMaterial ?? surface.sound;
        this.audio?.strike(material, point, power, releasedMass > 0, Math.max(1, releasedMass));
      }
    }
    this.settleSupports(surface);
    const panel = object.userData.panel as Panel | undefined;
    const prop = object.userData.propBody as CANNON.Body | undefined;
    const brokenSides = new Set<number>();
    const beforeWalls = this.broken;
    let nearestBroken: Panel | undefined;
    const struckWall = panel && !panel.broken;
    if (struckWall) {
      this.fracture(panel, direction, power, panel.fragments, point);
      brokenSides.add(panel.side);
      // An arc can tear across one adjoining plaster seam without transmitting
      // the blast through furniture or into a wall across the corner.
      if (plasterRadius > 0) {
        let adjacent: Panel | undefined, closest = plasterRadius * plasterRadius;
        for (const neighbour of panel.support.neighbours) {
          if (neighbour.broken) continue;
          const distance = neighbour.mesh.position.distanceToSquared(point);
          if (distance < closest) { adjacent = neighbour; closest = distance; }
        }
        if (adjacent) this.fracture(adjacent, direction, power, adjacent.fragments, point, 5);
      }
    } else if (this.audio?.listening && !surface && sound === "all") {
      const loose = prop ?? this.movingBody(object);
      const material = loose && this.bodySounds.get(loose);
      if (material && loose?.world) this.audio.strike(material, point, power, false, loose.mass);
    }
    if (radius > 0) {
      for (const p of this.panels) {
        if (!p.broken && p.mesh.position.distanceTo(point) < radius) {
          this.fracture(p, direction, power, p.fragments, point);
          brokenSides.add(p.side);
          if (!nearestBroken || p.mesh.position.distanceToSquared(point) < nearestBroken.mesh.position.distanceToSquared(point)) nearestBroken = p;
        }
      }
    }
    for (const side of brokenSides) this.releaseUnsupported(this.wallSides[side].panels, direction);
    const wallCount = this.broken - beforeWalls;
    const wallPoint = struckWall ? point : nearestBroken?.mesh.position;
    if (wallPoint && (wallCount > 0 || sound === "all")) this.audio?.strike("plaster", wallPoint, power, wallCount > 0, Math.max(1, wallCount * 1.5));
    for (const p of this.props) {
      if (!p.enabled) continue;
      if (p.body === prop || (radius > 0 && p.object.position.distanceTo(point) < radius + 1)) {
        if (p.body !== prop) this.propImpacts.get(p.body)?.onNearbyImpulse?.();
        p.body.wakeUp();
        const contact = new CANNON.Vec3(point.x - p.body.position.x, point.y - p.body.position.y, point.z - p.body.position.z);
        p.body.applyImpulse(new CANNON.Vec3(direction.x * power * 10, direction.y * power * 10 + 3 * power, direction.z * power * 10), contact);
        // Small tools need an impact, not enough speed to tunnel through a desktop.
        const speed = p.body.velocity.length();
        const maxSpeed = p.round ? 4 : 10;
        if (speed > maxSpeed) p.body.velocity.scale(maxSpeed / speed, p.body.velocity);
        const spin = p.body.angularVelocity.length();
        if (spin > 16) p.body.angularVelocity.scale(16 / spin, p.body.angularVelocity);
      }
    }
    for (const d of existingDebris) {
      if (d.body.world === this.world && d.mesh.position.distanceTo(point) < Math.max(radius, 1)) {
        d.body.wakeUp();
        const impulse = power * .8 * d.body.mass;
        d.body.applyImpulse(new CANNON.Vec3(direction.x * impulse, direction.y * impulse + .15 * d.body.mass, direction.z * impulse));
        const speed = d.body.velocity.length();
        if (speed > 10) d.body.velocity.scale(10 / speed, d.body.velocity);
      }
    }
  }

  private fracture(panel: Panel, direction: THREE.Vector3, power: number, fragments: readonly WallPiece[] = panel.fragments, point = panel.mesh.position, crumbs = 13) {
    panel.broken = true; panel.mesh.visible = false; this.updateWallCell(panel);
    const side = this.wallSides[panel.side];
    if (side.body.world) {
      this.world.removeBody(side.body);
      for (const cell of side.panels) if (!cell.broken) this.world.addBody(cell.body);
    } else if (panel.body.world) this.world.removeBody(panel.body);
    const target = this.targets.indexOf(panel.mesh); if (target !== -1) this.targets.splice(target, 1);
    this.broken++; this.collisionDirty = true; this.solidDirty = true;
    this.shedWallCrumbs(panel, point, power, crumbs);
    // All clipping was prepared at load time. Impact only activates convex shards.
    for (const child of [...panel.mesh.children]) {
      const hanging = this.hangingPart.get(child);
      if (hanging) this.unpin(hanging);
    }
    for (const [i, piece] of fragments.entries()) {
      if (this.debris.length >= this.limit) this.removeDebris(0);
      const mesh = new THREE.Mesh(piece.geometry, this.wallMaterial);
      mesh.receiveShadow = true;
      mesh.position.copy(piece.center); mesh.quaternion.copy(piece.rotation);
      const body = new CANNON.Body({ mass: Math.max(.2, Math.min(1.4, piece.size.x * piece.size.y * piece.size.z * 4)), material: this.physicsMaterial, shape: piece.shape, linearDamping: .18, angularDamping: .3, sleepTimeLimit: .5, sleepSpeedLimit: .35 });
      body.position.set(piece.center.x, piece.center.y, piece.center.z);
      body.quaternion.set(piece.rotation.x, piece.rotation.y, piece.rotation.z, piece.rotation.w);
      body.velocity.set(direction.x * (2 + power * .7) + (Math.random() - .5) * 2, direction.y * power + 1 + Math.random() * 2, direction.z * (2 + power * .7) + (Math.random() - .5) * 2);
      if (panel.front) {
        // Peel alternate pieces off the jagged face toward the office, clear of their neighbours.
        mesh.userData.rearShard = panel;
        const inward = i % 3 !== 0;
        body.position.z += inward ? .085 : -.045;
        body.velocity.z = (inward ? 1 : -1) * (1.1 + Math.random() * 1.6 + power * .18);
        body.velocity.y = direction.y * .7 + Math.random() * .65;
        mesh.position.z = body.position.z;
      }
      // Separate the fracture faces in the plane of the wall as the hit lands.
      const spread = Math.min(3, power * .48);
      if (panel.side < 2) body.velocity.x += THREE.MathUtils.clamp(piece.center.x - point.x, -1, 1) * spread;
      else body.velocity.z += THREE.MathUtils.clamp(piece.center.z - point.z, -1, 1) * spread;
      body.velocity.y += THREE.MathUtils.clamp(piece.center.y - point.y, -1, 1) * spread;
      body.angularVelocity.set((Math.random() - .5) * 8, (Math.random() - .5) * 8, (Math.random() - .5) * 8);
      this.listenToBody(body, "plaster");
      this.world.addBody(body); this.scene.add(mesh); mesh.updateMatrixWorld(true);
      mesh.userData.detachedBody = body;
      this.debris.push({ mesh, body, age: 0, wall: true });
    }
  }

  openExit(halfWidth = 1.5, debrisBudget = 20) {
    // Open the entire travel corridor, including its floor lip. Representative
    // pieces are distributed over that opening rather than spawning every cell
    // fragment at once and evicting the desk pieces that are still falling.
    const opening = this.panels.filter(panel => {
      const bounds = panel.mesh.geometry.boundingBox!;
      return panel.front && !panel.broken && panel.mesh.position.x + bounds.min.x < halfWidth && panel.mesh.position.x + bounds.max.x > -halfWidth;
    })
      .sort((a, b) => a.mesh.position.y - b.mesh.position.y || a.mesh.position.x - b.mesh.position.x);
    const allocation = new Map(opening.map(panel => [panel, 0]));
    let remaining = Math.max(0, Math.min(Math.floor(debrisBudget), this.limit - this.debris.length));
    while (remaining > 0) {
      const available = opening.filter(panel => allocation.get(panel)! < panel.fragments.length);
      if (!available.length) break;
      const count = Math.min(remaining, available.length);
      for (let i = 0; i < count; i++) {
        const panel = available[Math.floor((i + .5) * available.length / count)];
        allocation.set(panel, allocation.get(panel)! + 1);
      }
      remaining -= count;
    }
    const direction = new THREE.Vector3(0, .2, -1);
    if (opening.length && debrisBudget > 0) this.audio?.strike("plaster", { x: 0, y: ROOM.height * .45, z: -ROOM.half }, 5, true);
    for (const panel of opening) {
      const pieces = [...panel.fragments].sort((a, b) => b.size.x * b.size.y - a.size.x * a.size.y).slice(0, allocation.get(panel)!);
      this.fracture(panel, direction, 3, pieces, panel.mesh.position, 2);
    }
  }

  /** Keep the breach visible during escape, then leave no wall shards in the meadow. */
  clearWallDebris() {
    this.clearWallCrumbs();
    for (let i = this.debris.length - 1; i >= 0; i--) {
      if (this.debris[i].wall) this.removeDebris(i);
    }
  }

  private removeDebris(index: number) {
    const d = this.debris[index];
    if (this.grip?.joint.bodyA === d.body) this.endGrab();
    this.scene.remove(d.mesh);
    this.world.removeBody(d.body);
    const chunk = d.mesh.userData.fractureChunk as Chunk | undefined;
    if (chunk) chunk.removed = true;
    if (d.ownsGeometry) d.mesh.geometry.dispose();
    this.debris.splice(index, 1); this.collisionDirty = true; this.solidDirty = true;
  }

  private intactSolids() {
    if (this.solidDirty) {
      const surfaces = this.destructibles.flatMap(surface => surface.activated
        ? surface.chunks.filter(chunk => !chunk.dynamic && !chunk.removed).map(chunk => chunk.mesh)
        : [surface.original]);
      for (const side of this.wallSides) {
        if (side.body.world) surfaces.push(side.mesh);
        else for (const panel of side.panels) if (!panel.broken) surfaces.push(panel.mesh);
      }
      this.solidCache = surfaces.map(mesh => {
        mesh.updateWorldMatrix(true, false);
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        return { mesh, bounds: mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld) };
      });
      this.solidDirty = false;
    }
    return this.solidCache;
  }

  /** Highest supporting face under a point. The office carpet is at world Y=0. */
  surfaceBelow(x: number, y: number, z: number) {
    let height = 0, support: THREE.Mesh | null = null;
    this.supportRay.ray.origin.set(x, y, z);
    for (const { mesh, bounds } of this.intactSolids()) {
      if (bounds.max.y < height || bounds.min.y > y || x < bounds.min.x || x > bounds.max.x || z < bounds.min.z || z > bounds.max.z) continue;
      this.surfaceHits.length = 0; this.supportRay.far = y - height;
      this.supportRay.intersectObject(mesh, false, this.surfaceHits);
      const hit = this.surfaceHits[0];
      if (hit?.face && hit.point.y > height && this.sweepNormal.copy(hit.face.normal).transformDirection(mesh.matrixWorld).y > .65) {
        height = hit.point.y; support = mesh;
      }
    }
    return { height, support };
  }

  dropSpaceFree(box: THREE.Box3, body: CANNON.Body) {
    if (this.intactSolids().some(({ bounds }) => bounds.intersectsBox(box))) return false;
    return !this.props.some(prop => prop.enabled && prop.body !== body && this.boundsFor(prop.object).intersectsBox(box))
      && !this.debris.some(piece => this.boundsFor(piece.mesh).intersectsBox(box));
  }

  private sweepProp(prop: Prop, solids: { mesh: THREE.Mesh; bounds: THREE.Box3 }[]) {
    const body = prop.body;
    this.nextPosition.set(body.position.x, body.position.y, body.position.z);
    this.nextRotation.set(body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w);
    if (this.nextPosition.distanceToSquared(prop.previousPosition) < 1e-12 && this.nextRotation.angleTo(prop.previousRotation) < 1e-6) return;
    const sweptBounds = this.sweptBounds.makeEmpty().expandByPoint(prop.previousPosition).expandByPoint(this.nextPosition);
    sweptBounds.expandByScalar(body.boundingRadius + .015);
    const candidates = this.sweepCandidates; candidates.length = 0;
    for (const solid of solids) if (solid.bounds.intersectsBox(sweptBounds)) candidates.push(solid.mesh);
    if (!candidates.length) return;
    let fraction = 1;
    let struckSurface: Destructible | undefined;
    for (const local of prop.probes) {
      this.sweepStart.copy(local).applyQuaternion(prop.previousRotation).add(prop.previousPosition);
      this.sweepEnd.copy(local).applyQuaternion(this.nextRotation).add(this.nextPosition);
      this.sweepDelta.subVectors(this.sweepEnd, this.sweepStart);
      const length = this.sweepDelta.length(); if (length < 1e-6) continue;
      this.sweepDelta.divideScalar(length);
      this.propSweep.set(this.sweepStart, this.sweepDelta); this.propSweep.far = length + .003;
      this.sweepHits.length = 0;
      for (const hit of this.propSweep.intersectObjects(candidates, false, this.sweepHits)) {
        if (!hit.face) continue;
        this.sweepNormal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
        // Leaving a surface is allowed. Catch only an entering corner/edge,
        // including a rotation that crosses a thin top between physics steps.
        if (this.sweepNormal.dot(this.sweepDelta) >= -.00001) continue;
        const t = Math.max(0, (hit.distance - .003) / length);
        if (t < fraction) {
          fraction = t;
          this.contactNormal.copy(this.sweepNormal);
          this.sweepContact.copy(hit.point);
          struckSurface = hit.object.userData.fracturable ?? hit.object.userData.fractureChunk?.surface;
        }
        break;
      }
    }
    if (fraction >= 1) return;
    this.nextPosition.lerpVectors(prop.previousPosition, this.nextPosition, fraction).addScaledVector(this.contactNormal, .001);
    this.nextRotation.slerpQuaternions(prop.previousRotation, this.nextRotation, fraction);
    body.position.set(this.nextPosition.x, this.nextPosition.y, this.nextPosition.z);
    body.quaternion.set(this.nextRotation.x, this.nextRotation.y, this.nextRotation.z, this.nextRotation.w);
    const inward = body.velocity.x * this.contactNormal.x + body.velocity.y * this.contactNormal.y + body.velocity.z * this.contactNormal.z;
    if (inward < 0) {
      if (inward < -1 && this.audio?.listening) this.landing(body, this.sweepContact, -inward, false, struckSurface?.sound);
      // Keep the thin-tabletop sweep, but let a proper landing rebound once.
      // The cap and impact threshold stop tiny resting contacts from jittering
      // or repeatedly waking props. Tumbling corner contacts and walls retain
      // their non-bouncy correction so spin cannot drive a corner through a top.
      const rebound = this.contactNormal.y > .7 && inward < -1.3 && body.angularVelocity.lengthSquared() < 1
        ? Math.min(1.2, -inward * .26) : 0;
      const correction = rebound - inward;
      body.velocity.x += this.contactNormal.x * correction;
      body.velocity.y += this.contactNormal.y * correction;
      body.velocity.z += this.contactNormal.z * correction;
    }
    body.angularVelocity.scale(.7, body.angularVelocity);
    body.aabbNeedsUpdate = true;
  }

  step(dt: number) {
    this.settleSupports();
    const delta = Math.max(0, Math.min(dt, .05));
    if (!delta) return;
    this.stepWallCrumbs(delta, dt);
    if (this.grip) {
      const { anchor, joint, target } = this.grip;
      if (!joint.bodyA.world) this.endGrab();
      else {
        joint.bodyA.wakeUp();
        const gain = -Math.expm1(-18 * delta) / delta;
        anchor.velocity.set((target.x - anchor.position.x) * gain, (target.y - anchor.position.y) * gain, (target.z - anchor.position.z) * gain);
        const speed = anchor.velocity.length();
        if (speed > 7) anchor.velocity.scale(7 / speed, anchor.velocity);
      }
    }
    const movingProps = this.props.some(prop => prop.enabled && prop.body.sleepState !== CANNON.Body.SLEEPING);
    const awake = movingProps || this.world.bodies.some(body => body.type === CANNON.Body.DYNAMIC && body.sleepState !== CANNON.Body.SLEEPING);
    // Teleports and resets synchronise their mesh poses directly. A settled
    // room has no transforms to rebuild until a body wakes or debris expires.
    if (!awake && !this.debris.length) { this.flushRubble(delta); return; }
    // Extra integration work is only needed while a real desk prop is moving.
    // RAF timestamps commonly round a 60Hz frame to 16.7ms. Allow 2% of one
    // substep for that jitter so it does not schedule an entire extra pass;
    // delta / steps below still integrates every millisecond of elapsed time.
    const steps = awake ? Math.min(6, Math.max(1, Math.ceil(delta * (movingProps ? 120 : 60) - .02))) : 0;
    const solids = this.intactSolids();
    for (let step = 0; step < steps; step++) {
      for (const prop of this.props) if (prop.enabled) {
        const body = prop.body;
        const speed = body.velocity.length(); if (speed > 10) body.velocity.scale(10 / speed, body.velocity);
        const spin = body.angularVelocity.length(); if (spin > 12) body.angularVelocity.scale(12 / spin, body.angularVelocity);
        prop.previousPosition.set(body.position.x, body.position.y, body.position.z);
        prop.previousRotation.set(body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w);
      }
      this.world.step(delta / steps);
      for (const prop of this.props) if (prop.enabled) this.sweepProp(prop, solids);
    }
    this.soundMovingSupport(delta);
    this.flushRubble(delta);
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      if (d.body === this.grip?.joint.bodyA) d.age = Math.min(d.age, 9);
      else d.age += dt;
      d.mesh.position.set(d.body.position.x, d.body.position.y, d.body.position.z);
      d.mesh.quaternion.set(d.body.quaternion.x, d.body.quaternion.y, d.body.quaternion.z, d.body.quaternion.w);
      d.mesh.updateMatrixWorld(true);
      if (d.age > 11 || d.body.position.y < -10) this.removeDebris(i);
    }
    for (const p of this.props) {
      if (!p.enabled) continue;
      p.object.position.set(p.body.position.x, p.body.position.y, p.body.position.z);
      p.object.quaternion.set(p.body.quaternion.x, p.body.quaternion.y, p.body.quaternion.z, p.body.quaternion.w);
      p.object.updateMatrixWorld(true);
    }
    this.collisionFrame++;
  }

  reset() {
    this.fallingSupport = undefined;
    this.lastLanding = new WeakMap();
    this.endGrab();
    this.clearWallCrumbs();
    while (this.debris.length) this.removeDebris(0);
    for (const hanging of this.hangings) {
      if (!hanging.body || hanging.object.parent === hanging.support) continue;
      this.setPropEnabled(hanging.body, false);
      const { object, support, position, rotation, scale } = hanging;
      support.add(object); object.position.copy(position); object.quaternion.copy(rotation); object.scale.copy(scale);
      object.visible = true; object.updateWorldMatrix(true, true);
    }
    for (const side of this.wallSides) if (!side.body.world) this.world.addBody(side.body);
    this.panels.forEach(p => {
      if (p.body.world) this.world.removeBody(p.body);
      if (!p.broken) return;
      this.targets.push(p.mesh);
      p.broken = false;
      p.mesh.visible = true;
      this.updateWallCell(p);
    });
    this.collisionDirty = true; this.solidDirty = true;
    for (const p of this.props) {
      if (this.hangingPart.has(p.object)) continue;
      this.setPropEnabled(p.body, true);
      this.moveProp(p.body, p.home); p.body.sleep();
    }
    for (const surface of this.destructibles) {
      for (const attachment of surface.attachments) {
        surface.original.add(attachment.object); attachment.object.position.copy(attachment.position); attachment.object.quaternion.copy(attachment.rotation); attachment.object.scale.copy(attachment.scale);
        attachment.object.traverse(object => { delete object.userData.fractureChunk; delete object.userData.detachedBody; object.userData.fracturable = surface; });
      }
      surface.attachments.length = 0;
      surface.original.visible = true; surface.activated = false; surface.hp = surface.strength;
      if (!this.targets.includes(surface.original)) this.targets.push(surface.original);
      for (const chunk of surface.chunks) {
        const index = this.targets.indexOf(chunk.mesh); if (index !== -1) this.targets.splice(index, 1);
        if (chunk.body.world) this.world.removeBody(chunk.body);
        chunk.dynamic = chunk.removed = false; chunk.body.type = CANNON.Body.STATIC; chunk.body.mass = 0;
        chunk.body.updateMassProperties(); chunk.body.velocity.setZero(); chunk.body.angularVelocity.setZero(); chunk.body.force.setZero(); chunk.body.torque.setZero();
        chunk.body.position.set(chunk.piece.center.x, chunk.piece.center.y, chunk.piece.center.z); chunk.body.quaternion.set(0, 0, 0, 1);
        chunk.mesh.position.copy(chunk.piece.center); chunk.mesh.quaternion.identity(); chunk.mesh.scale.setScalar(1); chunk.mesh.visible = false;
        chunk.mesh.removeFromParent();
        if (!surface.bodies.length) this.world.addBody(chunk.body);
      }
      for (const body of surface.bodies) if (!body.world) this.world.addBody(body);
    }
    this.broken = 0; this.supportDirty = false;
  }

  dispose() {
    this.endGrab();
    this.clearWallCrumbs(); this.crumbMesh.removeFromParent(); this.crumbMesh.geometry.dispose(); this.crumbMesh.dispose();
    for (const side of this.wallSides) side.mesh.geometry.dispose();
    this.wallGeometry.dispose(); this.wallMaterial.dispose(); this.hitMaterial.dispose();
    for (const panel of this.panels) { panel.mesh.geometry.dispose(); for (const piece of panel.fragments) piece.geometry.dispose(); }
    this.fragmentMaterial.dispose(); this.woodCore.dispose(); this.metalCore.dispose();
    while (this.debris.length) this.removeDebris(0);
    for (const surface of this.destructibles) for (const chunk of surface.chunks) { chunk.piece.geometry.dispose(); chunk.piece.hull.dispose(); }
    while (this.world.bodies.length) this.world.removeBody(this.world.bodies[0]);
    for (const { mesh } of this.preparedShards) mesh.removeFromParent();
    this.preparedShards.length = 0;
    this.rigidAttachments.clear();
  }
}
