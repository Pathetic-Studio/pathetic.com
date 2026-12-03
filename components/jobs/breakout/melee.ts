import * as THREE from "three";
import { OfficeDestruction } from "./destruction";
import { createWeapon, type MeleeTool, type Resource } from "./weapons";

const ORIGIN = new THREE.Vector3();
const X_AXIS = new THREE.Vector3(1, 0, 0), Z_AXIS = new THREE.Vector3(0, 0, 1);

/** A weighted cursor tool. Aim, swing and contact remain live throughout a hit. */
export class CursorHammer {
  readonly root = new THREE.Group();
  lastImpact: { head: number[]; point: number[]; time: number } | null = null;
  shadowMoving = false;
  private target = new THREE.Vector3();
  private normal = new THREE.Vector3(0, 0, 1);
  private baseRotation = new THREE.Quaternion();
  private grip = new THREE.Vector3();
  private gripVelocity = new THREE.Vector3();
  private eye = new THREE.Vector3();
  private previousDirection = new THREE.Vector3();
  private motion = new THREE.Vector2();
  private angle = .38;
  private angleVelocity = 0;
  private bank = 0;
  private bankVelocity = 0;
  private impulse = 0;
  private time = 0;
  private lastHit = -10;
  private lastPush = -10;
  private first = true;
  private hasPrevious = false;
  private shape: THREE.Vector3[] = [];
  private clearanceSegments: THREE.Vector3[][] = [];
  private contactOffsets: THREE.Vector3[] = [];
  private gripHeight = .82;
  private surfaceOffset = .3;
  private headRadius = .3;
  private contacts = Array.from({ length: 3 }, () => new THREE.Vector3());
  private previousContacts = Array.from({ length: 3 }, () => new THREE.Vector3());
  private ray = new THREE.Raycaster();
  private up = new THREE.Vector3();
  private side = new THREE.Vector3();
  private scratch = new THREE.Vector3();
  private corner = new THREE.Vector3();
  private direction = new THREE.Vector3();
  private desiredGrip = new THREE.Vector3();
  private pose = new THREE.Quaternion();
  private twist = new THREE.Quaternion();
  private basis = new THREE.Matrix4();
  private bounds = new THREE.Box3();
  private beforePosition = new THREE.Vector3();
  private beforeRotation = new THREE.Quaternion();
  private beforeScale = 1;
  private previousCorner = new THREE.Vector3();
  private contactNormal = new THREE.Vector3();
  private sweepNormal = new THREE.Vector3();
  private sweepPosition = new THREE.Vector3();
  private sweepRotation = new THREE.Quaternion();
  private clearanceContact: THREE.Intersection | null = null;
  private hoveredTabletop: THREE.Object3D | null = null;
  private strikeTarget: THREE.Object3D | null = null;
  private strikeStart = 0;
  private strikeDistance = 0;
  private strikeRotation = new THREE.Quaternion();
  private strikeFrom = new THREE.Vector3();
  private strikeLocal = new THREE.Vector3();
  private strikeRay = new THREE.Raycaster();
  private strikeContact?: THREE.Intersection;
  private routeObstacle: THREE.Object3D | null = null;
  private routeUntil = -10;
  private routeBounds = new THREE.Box3();
  private dt = 1 / 60;
  private tool: MeleeTool = "hammer";
  private models = new Map<MeleeTool, THREE.Group>();

  constructor(scene: THREE.Scene, private physics: OfficeDestruction, private resources: Resource[], private impact: (point: THREE.Vector3) => void) {
    this.setModel(); this.root.visible = false; scene.add(this.root);
  }

  /** One canonical art transform is shared with the desk pickup/drop handoff. */
  setModel(template?: THREE.Group) {
    this.models.set("hammer", createWeapon("hammer", this.resources, template));
    if (this.tool === "hammer") this.useTool("hammer");
  }

  useTool(tool: MeleeTool, template?: THREE.Group) {
    let art = this.models.get(tool);
    if (!art) {
      art = template?.clone(true) ?? createWeapon(tool, this.resources);
      this.models.set(tool, art);
    }
    if (this.root.children[0] === art) return;
    this.tool = tool;
    this.root.clear();
    art.position.y = tool === "bat" ? -.74 : -.77;
    this.root.add(art); this.root.updateWorldMatrix(true, true);
    const head = new THREE.Box3(), handle = new THREE.Box3(), part = new THREE.Box3();
    const inverse = this.root.matrixWorld.clone().invert(), relative = new THREE.Matrix4();
    art.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
      part.copy(object.geometry.boundingBox!).applyMatrix4(relative.multiplyMatrices(inverse, object.matrixWorld));
      (/handle/i.test(object.name) ? handle : head).union(part);
    });
    // The round face is centred on the local origin. The curved claw reaches
    // lower than the face and still needs its full clearance envelope.
    this.contactOffsets = [-.75, 0, .75].map(amount => new THREE.Vector3(head.min.x - .002, 0, (head.max.z - head.min.z) * .5 * amount));
    this.surfaceOffset = -this.contactOffsets[0].x + .02;
    this.gripHeight = -handle.min.y - .135;
    head.expandByScalar(.002); handle.expandByScalar(.009);
    this.headRadius = Math.hypot(Math.max(-head.min.x, head.max.x), Math.max(-head.min.y, head.max.y), Math.max(-head.min.z, head.max.z));
    this.shape = [
      ...[head.min.x, head.max.x].flatMap(x => [head.min.y, head.max.y].flatMap(y => [head.min.z, head.max.z].map(z => new THREE.Vector3(x, y, z)))),
      ...[handle.min.y, handle.max.y].flatMap(y => [handle.min.x, handle.max.x].flatMap(x => [handle.min.z, handle.max.z].map(z => new THREE.Vector3(x, y, z)))),
      new THREE.Vector3((handle.min.x + handle.max.x) / 2, handle.min.y, (handle.min.z + handle.max.z) / 2),
      handle.getCenter(new THREE.Vector3()),
    ];
    this.clearanceSegments = [
      ...this.shape.map(end => [ORIGIN, end]),
      ...this.shape.slice(0, 8).flatMap((start, index) => [1, 2, 4].filter(mask => !(index & mask)).map(mask => [start, this.shape[index | mask]])),
      ...this.shape.slice(8, 16).flatMap((start, index) => [1, 2, 4].filter(mask => !(index & mask)).map(mask => [start, this.shape[8 + (index | mask)]])),
    ];
    this.first = true; this.hasPrevious = false;
  }

  private clearSurfaces() {
    this.clearanceContact = null;
    // Keep every head/handle corner outside the actual surface under the cursor.
    let correction = 0;
    for (const sample of this.shape) {
      this.corner.copy(sample).multiplyScalar(this.root.scale.x).applyQuaternion(this.root.quaternion).add(this.root.position);
      correction = Math.max(correction, .012 - this.corner.sub(this.target).dot(this.normal));
    }
    this.root.position.addScaledVector(this.normal, correction);
    // Broad-phase the actual hammer's swept volume, not its view from the
    // camera. A monitor obscuring the handle is not a physical obstruction.
    this.sweepPosition.copy(this.beforePosition); this.sweepRotation.copy(this.beforeRotation);
    let sweepScale = this.beforeScale;
    if (!this.first) for (let pass = 0; pass < 2; pass++) {
      this.bounds.makeEmpty();
      for (const sample of this.shape) {
        this.bounds.expandByPoint(this.corner.copy(sample).multiplyScalar(this.root.scale.x).applyQuaternion(this.root.quaternion).add(this.root.position));
        this.bounds.expandByPoint(this.previousCorner.copy(sample).multiplyScalar(sweepScale).applyQuaternion(this.sweepRotation).add(this.sweepPosition));
      }
      const obstacles = this.physics.collisionCandidates(this.bounds.expandByScalar(.025));
      let fraction = 1;
      for (const sample of this.shape) {
        this.previousCorner.copy(sample).multiplyScalar(sweepScale).applyQuaternion(this.sweepRotation).add(this.sweepPosition);
        this.direction.copy(sample).multiplyScalar(this.root.scale.x).applyQuaternion(this.root.quaternion).add(this.root.position).sub(this.previousCorner);
        const distance = this.direction.length();
        if (distance < .00001) continue;
        this.ray.set(this.previousCorner, this.direction.divideScalar(distance)); this.ray.far = distance + .006;
        for (const hit of this.ray.intersectObjects(obstacles, true)) {
          if (!hit.face) continue;
          this.contactNormal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
          // Moving out of a contact must remain possible.
          if (this.contactNormal.dot(this.direction) >= -.00001) continue;
          const part = Math.max(0, (hit.distance - .012) / distance);
          if (part < fraction) { fraction = part; this.clearanceContact = hit; this.sweepNormal.copy(this.contactNormal); }
          break;
        }
      }
      if (fraction >= 1) break;
      this.scratch.copy(this.root.position);
      this.root.position.lerpVectors(this.sweepPosition, this.root.position, fraction);
      this.root.quaternion.slerpQuaternions(this.sweepRotation, this.root.quaternion, fraction);
      this.root.scale.setScalar(THREE.MathUtils.lerp(sweepScale, this.root.scale.x, fraction));
      if (pass === 1) break;
      // Preserve the unblocked tangent. Otherwise a zero-distance contact
      // discards upward motion too and traps the handle against the monitor.
      this.scratch.sub(this.root.position);
      const inward = Math.min(0, this.scratch.dot(this.sweepNormal));
      this.scratch.addScaledVector(this.sweepNormal, -inward);
      if (this.scratch.lengthSq() < .000001) break;
      this.sweepPosition.copy(this.root.position); this.sweepRotation.copy(this.root.quaternion); sweepScale = this.root.scale.x;
      this.root.position.add(this.scratch);
    }
    this.bounds.makeEmpty();
    for (const sample of this.shape) this.bounds.expandByPoint(this.corner.copy(sample).multiplyScalar(this.root.scale.x).applyQuaternion(this.root.quaternion).add(this.root.position));
    const obstacles = this.physics.collisionCandidates(this.bounds);
    if (!obstacles.length) return;
    // Check short segments inside the tool as well: the handle may touch the
    // desktop while the head points beyond it, or a moving prop may meet it.
    // Keep the whole silhouette clear without pulling it toward the camera.
    for (let pass = 0; pass < 2; pass++) {
      let corrected = false;
      for (const [start, end] of this.clearanceSegments) {
        this.previousCorner.copy(start).multiplyScalar(this.root.scale.x).applyQuaternion(this.root.quaternion).add(this.root.position);
        this.corner.copy(end).multiplyScalar(this.root.scale.x).applyQuaternion(this.root.quaternion).add(this.root.position);
        this.direction.copy(this.corner).sub(this.previousCorner);
        const distance = this.direction.length();
        if (distance < .00001) continue;
        this.ray.set(this.previousCorner, this.direction.divideScalar(distance)); this.ray.far = distance;
        let hit = this.ray.intersectObjects(obstacles, true)[0];
        if (!hit) {
          this.direction.negate(); this.ray.set(this.corner, this.direction);
          hit = this.ray.intersectObjects(obstacles, true)[0];
        }
        if (!hit?.face) continue;
        this.contactNormal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
        if (this.contactNormal.dot(this.direction) >= -.00001) continue;
        let separation = 0;
        for (const corner of this.shape) {
          this.corner.copy(corner).multiplyScalar(this.root.scale.x).applyQuaternion(this.root.quaternion).add(this.root.position).sub(hit.point);
          separation = Math.max(separation, .012 - this.corner.dot(this.contactNormal));
        }
        if (separation > .001) {
          this.root.position.addScaledVector(this.contactNormal, separation);
          this.clearanceContact = hit; corrected = true;
        }
      }
      if (!corrected) break;
    }
  }

  aim(ray: THREE.Raycaster, camera: THREE.Camera, dt: number, time: number, interactive = true) {
    this.dt = Math.max(1 / 240, Math.min(dt, .05)); this.time = time; this.eye.copy(camera.position);
    this.beforePosition.copy(this.root.position); this.beforeRotation.copy(this.root.quaternion); this.beforeScale = this.root.scale.x;
    let hit = this.physics.closestHit(ray, 15);
    let surfaceRay = ray;
    const tabletop = hit?.object.userData.tabletopMelee ? hit.object : null;
    if (tabletop && hit && !this.strikeTarget && tabletop === this.hoveredTabletop && interactive && !this.first &&
        time - this.lastHit > .14 && this.contacts[1].distanceToSquared(hit.point) < .55 ** 2) {
      // A fast brush across the face also carries the hammer into it. Steady
      // aim and camera parallax alone should leave the radio playing.
      const speed = ray.ray.direction.distanceTo(this.previousDirection) * Math.min(8, hit.distance) / this.dt;
      if (speed > 1.05) this.beginTabletopSwing(hit, time);
    }
    this.hoveredTabletop = tabletop;
    if (this.strikeTarget && hit?.object !== this.strikeTarget) {
      // Finish a committed stroke if the cursor passes the far edge. Check
      // sight of the same point on the moving case before continuing.
      this.target.copy(this.strikeLocal).applyMatrix4(this.strikeTarget.matrixWorld);
      this.strikeRay.set(ray.ray.origin, this.direction.copy(this.target).sub(ray.ray.origin).normalize());
      const contact = this.physics.closestHit(this.strikeRay, 15);
      if (contact?.object === this.strikeTarget) { hit = contact; surfaceRay = this.strikeRay; }
      else this.strikeTarget = null;
    }
    if (hit) {
      this.target.copy(hit.point);
      this.normal.copy(hit.face?.normal || Z_AXIS).transformDirection(hit.object.matrixWorld);
      if (this.normal.dot(surfaceRay.ray.direction) > 0) this.normal.negate();
    } else { ray.ray.at(4, this.target); this.normal.copy(ray.ray.direction).negate(); }
    // Bring the grip above a low tabletop prop. A vertical hanging handle
    // otherwise bottoms out on the desk before the face can reach a speaker.
    if (hit?.object.userData.tabletopMelee) this.up.set(-.35, -.85, -.62);
    else this.up.set(0, 1, 0);
    this.up.applyQuaternion(camera.quaternion).projectOnPlane(this.normal).normalize();
    if (this.up.lengthSq() < .01) this.up.set(0, 0, -1).applyQuaternion(camera.quaternion).projectOnPlane(this.normal).normalize();
    this.side.crossVectors(this.normal, this.up).normalize();
    this.pose.setFromRotationMatrix(this.basis.makeBasis(this.normal, this.up, this.side));
    const follow = 1 - Math.exp(-this.dt * 20);
    if (this.first) this.baseRotation.copy(this.pose); else this.baseRotation.slerp(this.pose, follow);
    const scale = THREE.MathUtils.clamp(camera.position.distanceTo(this.target) * .125, .55, 1.15);
    this.root.scale.setScalar(this.first ? scale : THREE.MathUtils.damp(this.root.scale.x, scale, 16, this.dt));
    this.strikeContact = undefined;
    if (this.strikeTarget && hit?.object === this.strikeTarget) {
      if (surfaceRay === ray) hit.object.worldToLocal(this.strikeLocal.copy(hit.point));
      this.advanceTabletopSwing(surfaceRay, hit, time);
      this.previousDirection.copy(ray.ray.direction);
      this.first = false; this.shadowMoving = true;
      return;
    }
    this.strikeTarget = null;
    // Direction changes supply momentum; a changing hit distance alone (e.g.
    // a panel disappearing) cannot manufacture a powerful new swing.
    this.scratch.copy(ray.ray.direction).sub(this.previousDirection).multiplyScalar(Math.min(8, this.eye.distanceTo(this.target)) / this.dt);
    this.side.set(1, 0, 0).applyQuaternion(camera.quaternion); this.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    const mx = this.first || !interactive ? 0 : THREE.MathUtils.clamp(this.scratch.dot(this.side), -15, 15);
    const my = this.first || !interactive ? 0 : THREE.MathUtils.clamp(this.scratch.dot(this.up), -15, 15);
    if (!interactive) this.motion.set(0, 0);
    this.motion.x = THREE.MathUtils.damp(this.motion.x, mx, 18, this.dt);
    this.motion.y = THREE.MathUtils.damp(this.motion.y, my, 18, this.dt);
    this.previousDirection.copy(ray.ray.direction);
    const speed = this.motion.length();
    const angleTarget = .38 - THREE.MathUtils.smoothstep(speed, .35, 3.5) * .58;
    const bankTarget = THREE.MathUtils.clamp(-this.motion.x * .065, -.7, .7);
    const steps = Math.max(1, Math.ceil(this.dt * 120)), step = this.dt / steps;
    for (let i = 0; i < steps; i++) {
      this.angleVelocity += ((angleTarget - this.angle) * 58 - this.angleVelocity * 6.8) * step;
      this.angle += this.angleVelocity * step;
      this.bankVelocity += ((bankTarget - this.bank) * 48 - this.bankVelocity * 8) * step;
      this.bank += this.bankVelocity * step;
    }
    this.angle = THREE.MathUtils.clamp(this.angle, -.5, 1.2);
    this.desiredGrip.set(0, -this.gripHeight * this.root.scale.x, 0).applyQuaternion(this.baseRotation).add(this.target).addScaledVector(this.normal, this.surfaceOffset * this.root.scale.x);
    if (this.routeObstacle && time < this.routeUntil) {
      this.routeBounds.setFromObject(this.routeObstacle);
      // A clear aim above a nearer prop should bring the handle over it. Keep
      // the same spring, but temporarily raise its goal until it has passed.
      this.pose.copy(this.baseRotation).multiply(this.twist.setFromAxisAngle(X_AXIS, this.bank)).multiply(this.twist.setFromAxisAngle(Z_AXIS, -this.angle));
      let lowest = Infinity;
      for (const sample of this.shape) {
        this.corner.copy(sample); this.corner.y += this.gripHeight; this.corner.multiplyScalar(this.root.scale.x).applyQuaternion(this.pose);
        lowest = Math.min(lowest, this.corner.y);
      }
      if (this.target.y > this.routeBounds.max.y + .08) this.desiredGrip.y = Math.max(this.desiredGrip.y, this.routeBounds.max.y + .03 - lowest);
    }
    if (this.first) { this.grip.copy(this.desiredGrip); this.gripVelocity.set(0, 0, 0); }
    else {
      for (let i = 0; i < steps; i++) {
        this.gripVelocity.addScaledVector(this.scratch.copy(this.desiredGrip).sub(this.grip), 140 * step).multiplyScalar(Math.exp(-22 * step));
        this.gripVelocity.clampLength(0, 18);
        this.grip.addScaledVector(this.gripVelocity, step);
      }
    }
    this.root.quaternion.copy(this.baseRotation).multiply(this.twist.setFromAxisAngle(X_AXIS, this.bank)).multiply(this.twist.setFromAxisAngle(Z_AXIS, -this.angle));
    this.root.position.set(0, this.gripHeight * this.root.scale.x, 0).applyQuaternion(this.root.quaternion).add(this.grip);
    this.clearSurfaces();
    const obstruction = this.clearanceContact;
    if (obstruction?.face) {
      this.contactNormal.copy(obstruction.face.normal).transformDirection(obstruction.object.matrixWorld);
      if (Math.abs(this.contactNormal.y) < .35) {
        let object = obstruction.object;
        const body = object.userData.propBody;
        while (body && object.parent && object.parent.userData.propBody === body) object = object.parent;
        this.routeBounds.setFromObject(object);
        if (this.target.y > this.routeBounds.max.y + .08) { this.routeObstacle = object; this.routeUntil = time + .75; }
      }
    }
    for (let i = 0; i < this.contactOffsets.length; i++) this.contacts[i].copy(this.contactOffsets[i]).multiplyScalar(this.root.scale.x).applyQuaternion(this.root.quaternion).add(this.root.position);
    if (this.first) this.previousContacts.forEach((point, i) => point.copy(this.contacts[i]));
    this.shadowMoving = this.first || this.beforePosition.distanceToSquared(this.root.position) > .0000001 || this.beforeRotation.angleTo(this.root.quaternion) > .0003 || Math.abs(this.root.scale.x - this.beforeScale) > .0001;
    this.first = false;
  }

  private beginTabletopSwing(hit: THREE.Intersection, time: number) {
    this.strikeTarget = hit.object;
    hit.object.worldToLocal(this.strikeLocal.copy(hit.point));
    this.strikeFrom.copy(this.contactOffsets[1]).multiplyScalar(this.root.scale.x).applyQuaternion(this.root.quaternion).add(this.root.position);
    this.strikeRotation.copy(this.root.quaternion);
    this.strikeStart = time;
    this.strikeDistance = this.strikeFrom.distanceTo(hit.point);
  }

  private advanceTabletopSwing(aim: THREE.Raycaster, hit: THREE.Intersection, time: number) {
    // A tap may jump from one end of the desk to the other. Carry the face
    // forward over the desktop and then down onto the picked surface. The
    // camera must still see that same prop on every frame of the approach.
    const distance = this.strikeDistance;
    const duration = THREE.MathUtils.clamp(.15 + .07 * distance, .15, .46);
    const t = THREE.MathUtils.smoothstep(time - this.strikeStart, 0, duration);
    const arc = 4 * t * (1 - t);
    this.scratch.lerpVectors(this.strikeFrom, hit.point, t)
      .addScaledVector(aim.ray.direction, -arc * Math.min(1.9, .10 + .66 * distance));
    this.scratch.y += arc * Math.min(.95, .12 + .34 * distance);
    this.pose.multiply(this.twist.setFromAxisAngle(Z_AXIS, -.38 * arc));
    this.root.quaternion.slerpQuaternions(this.strikeRotation, this.pose, t);
    this.corner.copy(this.contactOffsets[1]).multiplyScalar(this.root.scale.x).applyQuaternion(this.root.quaternion);
    this.root.position.copy(this.scratch).sub(this.corner);
    for (let i = 0; i < this.contacts.length; i++) {
      this.contacts[i].copy(this.contactOffsets[i]).multiplyScalar(this.root.scale.x).applyQuaternion(this.root.quaternion).add(this.root.position);
    }
    this.grip.set(0, -this.gripHeight * this.root.scale.x, 0).applyQuaternion(this.root.quaternion).add(this.root.position);
    this.gripVelocity.set(0, 0, 0); this.clearanceContact = null; this.routeObstacle = null;
    if (t === 1) this.strikeContact = hit;
  }

  swing(aim?: THREE.Raycaster) {
    if (!this.root.visible) return;
    if (aim) {
      const hit = this.physics.closestHit(aim, 15);
      if (hit?.object.userData.tabletopMelee && hit.object !== this.strikeTarget) this.beginTabletopSwing(hit, this.time);
    }
    // An impulse joins the current motion; it never captures/fixes the aim.
    this.angleVelocity = Math.max(-9, this.angleVelocity - 6.5);
    this.impulse = 1; this.lastPush = this.time;
  }

  private sweptHit() {
    let hit: THREE.Intersection | undefined;
    this.bounds.makeEmpty();
    for (let i = 0; i < this.contactOffsets.length; i++) { this.bounds.expandByPoint(this.previousContacts[i]); this.bounds.expandByPoint(this.contacts[i]); }
    const candidates = this.physics.collisionCandidates(this.bounds.expandByScalar(.11));
    for (let i = 0; i < this.contactOffsets.length && !hit; i++) {
      this.direction.copy(this.contacts[i]).sub(this.previousContacts[i]);
      const length = this.direction.length();
      // Never damage a line through the room after an abrupt target change.
      if (length > .001 && length < 1.5) {
        this.ray.set(this.previousContacts[i], this.direction.normalize()); this.ray.far = length + .025;
        hit = this.ray.intersectObjects(candidates, true)[0];
      }
      if (!hit) {
        this.ray.set(this.contacts[i], this.direction.copy(this.normal).negate()); this.ray.far = .075;
        hit = this.ray.intersectObjects(candidates, true)[0];
      }
    }
    // A contact at the head can end the sweep. Resting the grip on the
    // desktop still blocks motion, but is not a strike against the desk.
    const contact = this.clearanceContact;
    if (!hit && contact && contact.point.distanceTo(this.root.position) <= this.headRadius * this.root.scale.x + .025) hit = contact;
    return hit;
  }

  update(time: number, held = false) {
    if (!this.root.visible) return;
    if (held && time - this.lastPush > .45) this.swing();
    const active = !!this.strikeTarget || this.impulse > .08 || this.motion.length() > .5;
    if (active && this.hasPrevious && time - this.lastHit > .14) {
      const hit = this.strikeTarget ? this.strikeContact : this.sweptHit();
      if (hit) {
        const directed = !!this.strikeTarget;
        this.strikeTarget = null;
        if (directed) this.direction.copy(this.normal).negate();
        else this.direction.copy(hit.face?.normal || Z_AXIS).transformDirection(hit.object.matrixWorld).negate();
        this.physics.hit(hit.object, hit.point, this.direction, 5, .62);
        this.lastImpact = { head: this.root.position.toArray(), point: hit.point.toArray(), time };
        this.lastHit = time;
        if (directed) { this.impulse = 0; this.motion.set(0, 0); }
        else this.impulse *= .45;
        this.angleVelocity = Math.max(1.8, Math.abs(this.angleVelocity) * .32);
        this.impact(hit.point);
      }
    }
    this.impulse *= Math.exp(-this.dt * 3);
    this.previousContacts.forEach((point, i) => point.copy(this.contacts[i])); this.hasPrevious = true;
  }

  setActive(active: boolean) {
    this.root.visible = active;
    if (active) return;
    this.hoveredTabletop = this.strikeTarget = null;
    this.strikeContact = undefined;
    this.first = true; this.hasPrevious = false;
    this.motion.set(0, 0); this.gripVelocity.set(0, 0, 0);
    this.angle = .38; this.angleVelocity = this.bank = this.bankVelocity = this.impulse = 0;
    this.routeObstacle = null; this.routeUntil = -10;
    this.shadowMoving = false;
  }
  reset() { this.setActive(false); this.lastImpact = null; this.lastHit = this.lastPush = -10; }
}
