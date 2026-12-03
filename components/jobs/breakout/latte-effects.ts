import * as THREE from "three";
import type { Body } from "cannon-es";
import type { OfficeDestruction } from "./destruction";
import { ICED_LATTE, type Resource } from "./weapons";
import {
  CUP,
  ICE_COUNT,
  ICE_SIZE,
  STRAW_HALF_LENGTH,
  LatteCup,
  iceGeometry,
  iceMaterial,
  type LatteShot,
} from "./latte-cup";

type Drop = { p: THREE.Vector3; v: THREE.Vector3; volume: number; floor: number; life: number };
type Patch = {
  p: THREE.Vector3;
  volume: number;
  radius: number;
  life: number;
  support: THREE.Mesh | null;
  angle: number;
  slot: number;
};
const UP = new THREE.Vector3(0, 1, 0);
type CupProp = { root: THREE.Group; body: Body };
type CupFlight = CupProp & { velocity: THREE.Vector3 };

/** Only the cup has a rigid body. Ice uses swept hits; coffee drops share a short ballistic pool. */
export class LatteEffects {
  shots = 0;
  hits = 0;
  private ice: THREE.InstancedMesh;
  private straw: THREE.Mesh;
  private launchPose = new THREE.Matrix4();
  private size = new THREE.Vector3();
  private cupFlight: CupFlight | null = null;
  lastShot: LatteShot | null = null;
  private drops: THREE.InstancedMesh;
  private patches: THREE.InstancedMesh;
  private pieces = Array.from({ length: ICE_COUNT + 1 }, (_, i) => ({
    straw: i === ICE_COUNT,
    speed: i === ICE_COUNT ? 18 : 22,
    p: new THREE.Vector3(),
    v: new THREE.Vector3(),
    rotation: new THREE.Quaternion(),
    along: new THREE.Quaternion(),
    scale: 1,
    age: -1,
    hitAt: -1,
    spin: 0,
  }));
  private spray: Drop[];
  private stains: Patch[];
  private aim = new THREE.Raycaster();
  private step = new THREE.Vector3();
  private normal = new THREE.Vector3();
  private strawAxis = new THREE.Vector3();
  private pose = new THREE.Object3D();
  private nextDrop = 0;
  private poured = 0;
  private dirty = false;

  constructor(
    scene: THREE.Scene,
    resources: Resource[],
    compact: boolean,
    private cup: LatteCup,
  ) {
    this.spray = Array.from({ length: compact ? 12 : 18 }, () => ({
      p: new THREE.Vector3(),
      v: new THREE.Vector3(),
      volume: 0,
      floor: 0,
      life: 0,
    }));
    this.stains = Array.from({ length: 8 }, () => ({
      p: new THREE.Vector3(),
      volume: 0,
      radius: 0,
      life: 0,
      support: null,
      angle: 0,
      slot: -1,
    }));
    const batch = (geo: THREE.BufferGeometry, mat: THREE.Material, limit: number, name: string) => {
      const mesh = new THREE.InstancedMesh(geo, mat, limit);
      mesh.name = name;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.visible = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      resources.push(geo, mat, mesh);
      return mesh;
    };
    this.ice = batch(iceGeometry(), iceMaterial(), ICE_COUNT, "Flying ice");
    const strawMaterial = cup.straw.material.clone();
    this.straw = new THREE.Mesh(cup.straw.geometry, strawMaterial);
    this.straw.name = "Flying latte straw";
    this.straw.visible = false;
    scene.add(this.straw);
    resources.push(strawMaterial);
    this.drops = batch(
      new THREE.IcosahedronGeometry(1, 1),
      new THREE.MeshPhongMaterial({ color: 0x986340, specular: 0x947866, shininess: 52 }),
      this.spray.length,
      "Spilled coffee drops",
    );
    const outline = new THREE.Shape();
    for (let i = 0; i <= 32; i++) {
      const a = (i * Math.PI) / 16,
        r = 1 + 0.075 * Math.sin(3 * a + 0.7) + 0.058 * Math.cos(5 * a - 0.3) + 0.039 * Math.sin(8 * a);
      const x = r * Math.cos(a),
        y = 0.79 * r * Math.sin(a);
      if (i === 0) outline.moveTo(x, y);
      else outline.lineTo(x, y);
    }
    outline.closePath();
    this.patches = batch(
      new THREE.ShapeGeometry(outline).rotateX(-Math.PI / 2),
      new THREE.MeshPhongMaterial({
        color: 0x915c3e,
        specular: 0xe0bda0,
        shininess: 64,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
      this.stains.length,
      "Coffee puddles",
    );
  }

  get cupFlying() {
    return this.cupFlight !== null;
  }

  launch(pose: THREE.Matrix4, target: THREE.Vector3, tool: CupProp) {
    const kind = this.cup.takeShot(pose, this.launchPose);
    if (!kind) return null;
    this.lastShot = kind;
    this.shots++;
    this.dirty = true;
    if (kind === "cup") {
      const { root } = tool;
      this.launchPose.decompose(root.position, root.quaternion, root.scale);
      root.visible = true;
      root.updateMatrixWorld(true);
      const velocity = target.clone().sub(root.position);
      const travel = Math.max(0.04, velocity.length() / 13);
      velocity.divideScalar(travel);
      velocity.y += 3.2 * travel;
      this.cupFlight = { ...tool, velocity };
    } else {
      const piece = this.pieces[kind === "straw" ? ICE_COUNT : this.cup.iceLeft];
      this.launchPose.decompose(piece.p, piece.rotation, this.size);
      piece.scale = this.size.x;
      piece.v.subVectors(target, piece.p);
      const travel = Math.max(0.015, piece.v.length() / piece.speed);
      piece.v.divideScalar(travel);
      piece.v.y += 1.05 * travel;
      piece.along.setFromUnitVectors(UP, this.step.copy(piece.v).normalize());
      piece.age = 0;
      piece.hitAt = -1;
      piece.spin = 3 + Math.random() * 5;
    }
    return kind;
  }

  pour = (p: THREE.Vector3, direction: THREE.Vector3, volume: number) => {
    this.poured += volume;
    if (this.poured < 0.023) return;
    const d = this.spray[this.nextDrop++ % this.spray.length];
    d.volume = this.poured;
    this.poured = 0;
    d.life = 2;
    d.p.copy(p);
    d.v.copy(direction).multiplyScalar(0.38 + Math.random() * 0.22);
    d.v.x += (Math.random() - 0.5) * 0.18;
    d.v.z += (Math.random() - 0.5) * 0.18;
    d.v.y -= 0.18;
    d.floor = p.y;
    this.dirty = true;
  };

  private wet(drop: Drop, height: number, support: THREE.Mesh | null) {
    let patch = this.stains.find(
      (p) => p.life > 0 && p.support === support && Math.hypot(p.p.x - drop.p.x, p.p.z - drop.p.z) < 0.23,
    );
    if (!patch) {
      patch = this.stains.reduce((best, p) => (p.life < best.life ? p : best));
      patch.p.set(drop.p.x, height + 0.004, drop.p.z);
      patch.volume = patch.radius = 0;
      patch.support = support;
      patch.angle = Math.random() * Math.PI * 2;
    }
    patch.volume += drop.volume;
    patch.slot = -1;
    patch.life = 22;
  }

  private splash(point: THREE.Vector3, normal: THREE.Vector3, volume: number) {
    const count = Math.min(this.spray.length, Math.ceil(volume / 0.048));
    for (let i = 0; i < count; i++) {
      const d = this.spray[this.nextDrop++ % this.spray.length];
      const angle = i * 2.39996 + Math.random() * 0.3,
        spread = 0.7 + Math.random() * 1.7;
      d.p.copy(point).addScaledVector(normal, 0.035);
      d.p.y = Math.max(0.025, d.p.y);
      d.v.set(Math.cos(angle) * spread, 0.35 + Math.random() * 1.6, Math.sin(angle) * spread);
      d.v.addScaledVector(normal, 1 - Math.min(0, d.v.dot(normal)));
      d.floor = d.p.y;
      d.volume = volume / count;
      d.life = 2.5;
    }
  }

  private advanceCup(dt: number, physics: OfficeDestruction) {
    const flight = this.cupFlight;
    if (!flight) return false;
    const { root, body, velocity } = flight;
    velocity.y -= 6.4 * dt;
    const distance = this.step.copy(velocity).multiplyScalar(dt).length();
    this.aim.set(root.position, this.step.normalize());
    const hit = physics.projectileHit(this.aim, distance + CUP.half);
    const floor = root.position.y + velocity.y * dt <= CUP.half;
    root.rotateX(dt * 0.55);
    root.rotateZ(dt * 0.24);
    root.scale.lerp(this.size.setScalar(1), -Math.expm1(-dt * 14));
    if (!hit && !floor) {
      root.position.addScaledVector(velocity, dt);
      root.updateMatrixWorld(true);
      return false;
    }
    let contact: THREE.Vector3;
    if (hit) {
      this.normal.copy(hit.face?.normal ?? hit.normal ?? UP).transformDirection(hit.object.matrixWorld);
      if (this.normal.dot(velocity) > 0) this.normal.negate();
      contact = hit.point;
      physics.hit(hit.object, contact, this.aim.ray.direction, ICED_LATTE.power, ICED_LATTE.radius);
    } else {
      this.normal.copy(UP);
      const t = THREE.MathUtils.clamp((CUP.half - root.position.y) / Math.min(-0.001, velocity.y), 0, dt);
      contact = root.position.clone().addScaledVector(velocity, t);
      contact.y = 0;
    }
    this.splash(contact, this.normal, this.cup.emptyOnImpact() + this.poured);
    this.poured = 0;
    const rest = contact.clone().addScaledVector(this.normal, CUP.half + 0.026);
    velocity.reflect(this.normal).multiplyScalar(0.19);
    this.cupFlight = null;
    physics.releaseProp(body, rest, root.quaternion, 1, velocity);
    body.angularVelocity.set(3.4, 0.55, -1.45);
    this.hits++;
    return true;
  }

  update(dt: number, physics: OfficeDestruction, onHit: () => void) {
    if (!this.dirty || !dt) return;
    let cubes = 0,
      drops = 0,
      stains = 0,
      patchesMoved = false,
      impact = this.advanceCup(dt, physics);
    this.straw.visible = false;
    for (const piece of this.pieces) {
      if (piece.age < 0) continue;
      piece.age += dt;
      const bounced = piece.hitAt >= 0;
      const afterHit = bounced ? piece.age - piece.hitAt : 0;
      piece.v.y -= (bounced ? 9 : 2.1) * dt;
      const physical = piece.straw ? 1 : ICE_SIZE;
      const size =
        THREE.MathUtils.lerp(piece.scale, physical, Math.min(1, piece.age * 8)) *
        (1 - THREE.MathUtils.smoothstep(afterHit, 0.22, 0.48));
      this.pose.quaternion.copy(piece.rotation);
      if (piece.straw) {
        this.pose.quaternion.slerp(piece.along, Math.min(1, piece.age * 10));
        this.pose.rotateZ(afterHit * piece.spin);
        this.strawAxis.copy(UP).applyQuaternion(this.pose.quaternion);
      } else this.pose.rotateZ(piece.age * piece.spin);
      this.step.copy(piece.v).multiplyScalar(dt);
      const distance = this.step.length();
      this.aim.set(piece.p, this.step.normalize());
      const reach = piece.straw
        ? (STRAW_HALF_LENGTH * Math.abs(this.strawAxis.dot(this.step)) + 0.01) * size
        : size * 0.48;
      const hit = physics.projectileHit(this.aim, distance + reach);
      if (!bounced && hit) {
        physics.hit(hit.object, hit.point, this.aim.ray.direction, ICED_LATTE.power, ICED_LATTE.radius);
        this.hits++;
        impact = true;
        piece.hitAt = piece.age;
        this.normal.copy(hit.face?.normal ?? hit.normal ?? UP).transformDirection(hit.object.matrixWorld);
        if (this.normal.dot(piece.v) > 0) this.normal.negate();
        const clearance = piece.straw
          ? (STRAW_HALF_LENGTH * Math.abs(this.strawAxis.dot(this.normal)) + 0.01) * size
          : size * 0.5;
        piece.p.copy(hit.point).addScaledVector(this.normal, clearance + 0.004);
        piece.v.reflect(this.normal).multiplyScalar(0.12);
      } else if (
        (bounced && hit) ||
        piece.p.y < 0.055 ||
        (bounced ? afterHit > 0.48 : piece.age > ICED_LATTE.reach / piece.speed + dt)
      ) {
        piece.age = -1;
        continue;
      } else piece.p.addScaledVector(piece.v, dt);
      this.pose.position.copy(piece.p);
      this.pose.scale.setScalar(size);
      if (piece.straw) {
        this.straw.position.copy(piece.p);
        this.straw.quaternion.copy(this.pose.quaternion);
        this.straw.scale.copy(this.pose.scale);
        this.straw.visible = true;
      } else {
        this.pose.updateMatrix();
        this.ice.setMatrixAt(cubes++, this.pose.matrix);
      }
    }
    for (const d of this.spray) {
      if (d.life <= 0) continue;
      d.life -= dt;
      const oldY = d.p.y;
      d.v.y -= 9 * dt;
      d.p.addScaledVector(d.v, dt);
      if (d.p.y <= d.floor + 0.018) {
        const surface = physics.surfaceBelow(d.p.x, oldY + 0.03, d.p.z);
        d.floor = surface.height;
        if (d.p.y <= surface.height + 0.012) {
          this.wet(d, surface.height, surface.support);
          d.life = 0;
          continue;
        }
      }
      this.pose.position.copy(d.p);
      this.pose.rotation.set(0, 0, 0);
      this.pose.scale.set(0.018, 0.021 + Math.min(0.045, Math.abs(d.v.y) * 0.012), 0.018);
      this.pose.updateMatrix();
      this.drops.setMatrixAt(drops++, this.pose.matrix);
    }
    for (const p of this.stains) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (
        p.support &&
        (!p.support.visible || !p.support.parent || p.support.userData.fractureChunk?.dynamic)
      ) {
        p.life = 0;
        continue;
      }
      const desired = Math.min(0.38, 0.035 + 0.4 * Math.sqrt(p.volume));
      if (p.slot !== stains || p.radius !== desired || p.life < 2) {
        p.slot = stains;
        p.radius =
          Math.abs(p.radius - desired) < 0.0005 ? desired : THREE.MathUtils.damp(p.radius, desired, 8, dt);
        this.pose.position.copy(p.p);
        this.pose.rotation.set(0, p.angle, 0);
        this.pose.scale.setScalar(p.radius * Math.min(1, Math.max(0, p.life) / 2));
        this.pose.updateMatrix();
        this.patches.setMatrixAt(stains, this.pose.matrix);
        patchesMoved = true;
      }
      stains++;
    }
    this.show(this.ice, cubes);
    this.show(this.drops, drops);
    this.show(this.patches, stains, patchesMoved);
    this.dirty = !!(cubes || drops || stains || this.straw.visible || this.cupFlight);
    if (impact) onHit();
  }

  private show(mesh: THREE.InstancedMesh, count: number, changed = true) {
    mesh.count = count;
    mesh.visible = count > 0;
    if (count && changed) mesh.instanceMatrix.needsUpdate = true;
  }

  get counts() {
    return { ice: this.ice.count, drops: this.drops.count, puddles: this.patches.count };
  }

  reset() {
    for (const c of this.pieces) c.age = -1;
    if (this.cupFlight) this.cupFlight.root.visible = false;
    this.cupFlight = null;
    this.straw.visible = false;
    this.lastShot = null;
    for (const d of this.spray) d.life = 0;
    for (const p of this.stains) p.life = 0;
    this.show(this.ice, 0);
    this.show(this.drops, 0);
    this.show(this.patches, 0);
    this.shots = this.hits = this.nextDrop = this.poured = 0;
    this.dirty = false;
  }
}
