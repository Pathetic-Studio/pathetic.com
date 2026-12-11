import * as THREE from "three";
import type { OfficeDestruction } from "./destruction";
import { createWeapon, type MeleeTool, type Resource } from "./weapons";

const ROLL = new THREE.Vector3(0, 0, 1);
const UP = new THREE.Vector3(0, 1, 0);
const STRIKE_REACH = 15;
const REST_DEPTH = 1.45;

type Stage = "ready" | "striking" | "returning";

/** The desk model, the first-person pose and the point of contact all share world space. */
export class CursorHammer {
  readonly root = new THREE.Group();
  lastImpact: { head: number[]; point: number[]; time: number } | null = null;
  shadowMoving = false;
  private models = new Map<MeleeTool, THREE.Group>();
  private tool: MeleeTool = "hammer";
  private stage: Stage = "ready";
  private time = 0;
  private started = 0;
  private target: THREE.Object3D | null = null;
  private localPoint = new THREE.Vector3();
  private localNormal = new THREE.Vector3();
  private face = new THREE.Vector3();
  private point = new THREE.Vector3();
  private normal = new THREE.Vector3();
  private normalMatrix = new THREE.Matrix3();
  private right = new THREE.Vector3();
  private swingRight = new THREE.Vector3();
  private cameraBack = new THREE.Vector3();
  private aimTrail = new THREE.Vector2();
  private dragX = 0;
  private dragY = 0;
  private up = new THREE.Vector3();
  private side = new THREE.Vector3();
  private basis = new THREE.Matrix4();
  private home = new THREE.Vector3();
  private homeRotation = new THREE.Quaternion();
  private toolScale = .78;
  private restAngles = new THREE.Euler(0, 0, 0, "YXZ");
  private startFace = new THREE.Vector3();
  private startRotation = new THREE.Quaternion();
  private endRotation = new THREE.Quaternion();
  private twist = new THREE.Quaternion();
  private offset = new THREE.Vector3();
  private previous = new THREE.Vector3();
  private previousRotation = new THREE.Quaternion();
  private clearance = new THREE.Raycaster();
  private queued: THREE.Raycaster | null = null;
  private hasAim = false;
  private swingPhase = Math.random() * Math.PI * 2;
  private sweep = 0;
  private lift = 1;
  private strikeTime = .2;
  private returnTime = .29;

  constructor(scene: THREE.Scene, private physics: OfficeDestruction, private resources: Resource[], private impact: (point: THREE.Vector3) => void) {
    this.setModel(); this.root.visible = false; scene.add(this.root);
  }

  setModel(template?: THREE.Group) {
    this.models.set("hammer", createWeapon("hammer", this.resources, template));
    if (this.tool === "hammer") this.useTool("hammer");
  }

  useTool(tool: MeleeTool, template?: THREE.Group, scale = tool === "hammer" ? .78 : 1) {
    this.toolScale = scale;
    this.root.scale.setScalar(scale);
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
    const head = new THREE.Box3(), bounds = new THREE.Box3(), relative = new THREE.Matrix4();
    const inverse = this.root.matrixWorld.clone().invert();
    art.traverse(part => {
      if (!(part instanceof THREE.Mesh) || /handle/i.test(part.name)) return;
      part.geometry.computeBoundingBox();
      head.union(bounds.copy(part.geometry.boundingBox!).applyMatrix4(relative.multiplyMatrices(inverse, part.matrixWorld)));
    });
    // The contact is on the hammer's flat striking face or the thick end of the bat.
    this.face.set(head.min.x, tool === "bat" ? .065 : 0, 0);
  }

  private facePosition(out: THREE.Vector3) {
    return out.copy(this.face).multiplyScalar(this.root.scale.x).applyQuaternion(this.root.quaternion).add(this.root.position);
  }

  private rememberPose() {
    this.facePosition(this.startFace);
    this.startRotation.copy(this.root.quaternion);
  }

  swing(aim: THREE.Raycaster) {
    if (!this.root.visible || !this.hasAim) return;
    if (this.stage !== "ready") {
      // Buffer one deliberate follow-up at its own click position.
      this.queued ??= new THREE.Raycaster();
      this.queued.ray.copy(aim.ray);
      return;
    }
    const hit = this.physics.closestHit(aim, STRIKE_REACH, true);
    this.target = hit?.object ?? null;
    if (hit) {
      hit.object.worldToLocal(this.localPoint.copy(hit.point));
      this.localNormal.copy(hit.face?.normal ?? UP);
      this.normal.copy(this.localNormal).applyNormalMatrix(this.normalMatrix.getNormalMatrix(hit.object.matrixWorld));
      if (this.normal.dot(aim.ray.direction) > 0) this.localNormal.negate();
    } else {
      aim.ray.at(3.4, this.point);
      this.normal.copy(aim.ray.direction).negate();
    }
    this.rememberPose();
    // Sample a motion once per swing. Stepping around the circle keeps two
    // consecutive clicks from accidentally drawing the same arc.
    this.swingPhase = (this.swingPhase + 2.4 + (Math.random() - .5) * .65) % (Math.PI * 2);
    this.sweep = THREE.MathUtils.clamp(Math.sin(this.swingPhase) + this.dragX * .85, -1.2, 1.2);
    this.lift = 1.20 + .2 * Math.cos(this.swingPhase) + this.dragY * .13;
    const bat = this.tool === "bat";
    this.strikeTime = (bat ? .224 : .20) * (.93 + .14 * Math.random());
    this.returnTime = (bat ? .34 : .29) * (.89 + .22 * Math.random());
    this.started = this.time;
    this.stage = "striking";
  }

  private updateHome(camera: THREE.PerspectiveCamera, aim: THREE.Raycaster, dt: number, gripDropNdc: number) {
    const halfHeight = Math.tan(THREE.MathUtils.degToRad(camera.fov * .5)) * REST_DEPTH;
    const halfWidth = halfHeight * camera.aspect;
    this.offset.copy(aim.ray.direction).transformDirection(camera.matrixWorldInverse);
    const x = THREE.MathUtils.clamp(this.offset.x, -.8, .8), y = THREE.MathUtils.clamp(this.offset.y, -.65, .65);
    if (!this.hasAim) this.aimTrail.set(x, y);
    const lag = Math.exp(-(this.tool === "bat" ? 8 : 11) * dt);
    this.aimTrail.set(x + (this.aimTrail.x - x) * lag, y + (this.aimTrail.y - y) * lag);
    this.dragX = THREE.MathUtils.clamp(x - this.aimTrail.x, -.55, .55);
    this.dragY = THREE.MathUtils.clamp(y - this.aimTrail.y, -.45, .45);
    this.offset.set(Math.min(halfWidth * .44, .63) + halfWidth * .08 * this.aimTrail.x, halfHeight * (-.015 - gripDropNdc + this.aimTrail.y * .10), -REST_DEPTH);
    this.offset.applyQuaternion(camera.quaternion);
    const distance = this.offset.length();
    // Retract the held model when walking right up to a real surface.
    this.clearance.set(camera.position, this.right.copy(this.offset).divideScalar(distance));
    const blocker = this.physics.closestHit(this.clearance, distance + .22);
    const room = blocker ? THREE.MathUtils.clamp((blocker.distance - .22) / distance, .18, 1) : 1;
    this.home.copy(camera.position).addScaledVector(this.offset, room);
    this.restAngles.set(-.21 - y * .09 + this.dragY * .30, -.39 + x * .13 - this.dragX * .23, .36 - x * .09 + this.dragX * .46);
    this.homeRotation.copy(camera.quaternion).multiply(this.twist.setFromEuler(this.restAngles));
    if (this.stage === "ready") {
      const follow = this.hasAim ? 1 - Math.exp(-24 * dt) : 1;
      this.root.position.lerp(this.home, follow);
      this.root.quaternion.slerp(this.homeRotation, follow);
    }
  }

  private setFacePose(end: THREE.Vector3, rotation: THREE.Quaternion, travel: number, turn: number, roll: number, followThrough = 0) {
    this.root.quaternion.slerpQuaternions(this.startRotation, rotation, turn);
    this.root.quaternion.multiply(this.twist.setFromAxisAngle(ROLL, roll));
    if (followThrough) this.root.quaternion.premultiply(this.twist.setFromAxisAngle(this.normal, followThrough));
    this.root.position.lerpVectors(this.startFace, end, travel);
    this.root.position.sub(this.offset.copy(this.face).multiplyScalar(this.root.scale.x).applyQuaternion(this.root.quaternion));
  }

  private advanceStrike(camera: THREE.PerspectiveCamera) {
    if (this.target) {
      this.target.updateWorldMatrix(true, false);
      this.point.copy(this.localPoint).applyMatrix4(this.target.matrixWorld);
      this.normal.copy(this.localNormal).applyNormalMatrix(this.normalMatrix.getNormalMatrix(this.target.matrixWorld));
    }
    // Approach a low prop with the grip above the desktop. At a wall the
    // handle swings across the view while the face lands flush with the wall.
    const low = this.target?.userData.tabletopMelee || this.point.y < 2.37;
    this.up.set(-.68, low ? -.9 : .78, -.5).applyQuaternion(camera.quaternion).projectOnPlane(this.normal);
    if (this.up.lengthSq() < .001) this.up.set(1, 0, 0).applyQuaternion(camera.quaternion).projectOnPlane(this.normal);
    this.up.normalize(); this.side.crossVectors(this.normal, this.up).normalize();
    this.endRotation.setFromRotationMatrix(this.basis.makeBasis(this.normal, this.up, this.side));
    const elapsed = this.time - this.started;
    const bat = this.tool === "bat";
    const t = THREE.MathUtils.clamp(elapsed / this.strikeTime, 0, 1);
    // Accelerate out of the near pose and arrive on contact, without slowing
    // to a stop just before the hit. Give the shaft clearance over the desk.
    const travel = t * t * t * (1.5 - .5 * t);
    const bend = 4 * travel * (1 - travel);
    // The grip draws back while the head is still near the camera. The wrist
    // then turns ahead of the head, keeping the selected face exact at contact.
    const windup = Math.sin(Math.PI * Math.min(1, t / .55)) ** 2;
    const turn = travel + (1 - travel) * t * .42;
    const arc = Math.min(.76, this.startFace.distanceTo(this.point) * .14);
    const roll = ((bat ? -.85 : -.61) + this.sweep * .48 * (1 - travel)) * bend;
    this.setFacePose(this.point, this.endRotation, travel, turn, roll + windup * ((bat ? .60 : .47) - this.sweep * .21));
    this.root.position.y += arc * bend * (this.lift + (low ? .22 : 0)) + .035 * windup;
    this.root.position.addScaledVector(this.cameraBack, windup * (bat ? .19 : .14));
    this.root.position.addScaledVector(this.swingRight, this.sweep * (arc * bend * (bat ? .72 : .53) - .10 * windup));
    if (t < 1) return;
    const target = this.target;
    this.target = null; this.stage = "returning"; this.started = this.time; this.rememberPose();
    if (!target) return;
    // A moving or disappearing target may have become occluded mid-swing.
    this.right.copy(this.point).sub(camera.position);
    const distance = this.right.length();
    this.clearance.set(camera.position, this.right.normalize());
    const contact = this.physics.closestHit(this.clearance, distance + .04, true);
    if (contact?.object !== target) return;
    this.lastImpact = { head: this.startFace.toArray(), point: contact.point.toArray(), time: this.time };
    this.physics.hit(target, contact.point, this.right.copy(this.normal).negate(), 5, .62);
    this.impact(contact.point);
  }

  update(aim: THREE.Raycaster, camera: THREE.PerspectiveCamera, dt: number, time: number, held: boolean, gripDropNdc: number) {
    this.time = time;
    this.previous.copy(this.root.position); this.previousRotation.copy(this.root.quaternion);
    this.updateHome(camera, aim, dt, gripDropNdc);
    this.hasAim = true;
    if (this.stage !== "ready") {
      this.swingRight.setFromMatrixColumn(camera.matrixWorld, 0);
      this.cameraBack.setFromMatrixColumn(camera.matrixWorld, 2);
    }
    if (this.stage === "striking") this.advanceStrike(camera);
    else if (this.stage === "returning") {
      const t = THREE.MathUtils.clamp((time - this.started) / this.returnTime, 0, 1);
      const travel = THREE.MathUtils.smoothstep(t, 0, 1);
      const bend = 4 * travel * (1 - travel);
      // Keep following the camera during recovery, including its last frame.
      this.point.copy(this.face).multiplyScalar(this.toolScale).applyQuaternion(this.homeRotation).add(this.home);
      const arc = Math.min(.82, this.startFace.distanceTo(this.point) * .16);
      // Recoil off the surface before the hand unwinds. The small reverse
      // wrist roll settles after the head, giving successive strokes overlap.
      const rebound = Math.sin(Math.PI * Math.min(1, t / .36));
      const settle = Math.sin(t * Math.PI * 2) * Math.sin(t * Math.PI);
      this.setFacePose(this.point, this.homeRotation, travel, travel * (.72 + .28 * travel),
        (-.26 - this.sweep * .30) * bend + (this.tool === "bat" ? .38 : .26) * settle,
        this.sweep * rebound * (this.tool === "bat" ? .58 : .43));
      this.root.position.y += arc * this.lift * bend;
      this.root.position.addScaledVector(this.swingRight, -this.sweep * arc * .48 * bend);
      this.root.position.addScaledVector(this.normal, .09 * rebound);
      if (t === 1 || (t >= .81 && (this.queued || held))) this.stage = "ready";
    }
    if (this.stage === "ready" && (this.queued || held)) {
      const next = this.queued ?? aim;
      this.queued = null; this.swing(next);
    }
    this.shadowMoving = this.root.visible && (this.previous.distanceToSquared(this.root.position) > .000001 ||
      this.previousRotation.angleTo(this.root.quaternion) > .001);
  }

  setActive(active: boolean) {
    this.root.visible = active;
    if (active) return;
    this.stage = "ready"; this.target = null; this.queued = null; this.hasAim = false; this.shadowMoving = false;
  }
  reset() { this.setActive(false); this.lastImpact = null; }
}
