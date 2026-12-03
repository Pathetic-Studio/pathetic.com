import * as THREE from "three";

export type LandscapeContactBody = {
  key: object;
  object: THREE.Object3D;
  velocity: THREE.Vector3;
  parts: readonly (readonly THREE.Vector3[])[];
  held: boolean;
  active: boolean;
  inverseMass: number;
  translate?: (worldDelta: THREE.Vector3) => void;
};

type Point = { x: number; y: number };
type Entry = {
  body: LandscapeContactBody; parts: Point[][]; x: number; y: number; depth: number;
  minX: number; minY: number; maxX: number; maxY: number;
  stepX: number; stepY: number; active: boolean; vx: number; vy: number;
};
type History = { position: THREE.Vector3; recent: number };
const PLANE_DEPTH = 12;
const EPSILON = .0002;

function cross(a: Point, b: Point, c: Point) { return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x); }
function hull(points: Point[]) {
  const sorted = points.sort((a, b) => a.x - b.x || a.y - b.y), lower: Point[] = [], upper: Point[] = [];
  for (const point of sorted) { while (lower.length > 1 && cross(lower[lower.length - 2], lower[lower.length - 1], point) <= EPSILON * EPSILON) lower.pop(); lower.push(point); }
  for (let i = sorted.length - 1; i >= 0; i--) { const point = sorted[i]; while (upper.length > 1 && cross(upper[upper.length - 2], upper[upper.length - 1], point) <= EPSILON * EPSILON) upper.pop(); upper.push(point); }
  lower.pop(); upper.pop(); return lower.concat(upper);
}

/** Minimum translation moving B away from A, including contained polygons. */
function overlap(a: Point[], b: Point[], result: THREE.Vector2) {
  let depth = Infinity;
  for (const polygon of [a, b]) for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i], q = polygon[(i + 1) % polygon.length], length = Math.hypot(q.x - p.x, q.y - p.y);
    if (length < EPSILON) continue;
    const nx = (p.y - q.y) / length, ny = (q.x - p.x) / length;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const point of a) { const dot = point.x * nx + point.y * ny; a0 = Math.min(a0, dot); a1 = Math.max(a1, dot); }
    for (const point of b) { const dot = point.x * nx + point.y * ny; b0 = Math.min(b0, dot); b1 = Math.max(b1, dot); }
    if (a1 - b0 <= EPSILON || b1 - a0 <= EPSILON) return false;
    const displacement = a1 - b0 < b1 - a0 ? a1 - b0 : -(b1 - a0);
    if (Math.abs(displacement) < depth) { depth = Math.abs(displacement); result.set(nx * displacement, ny * displacement); }
  }
  return Number.isFinite(depth);
}

/** Physical silhouettes share one interaction plane while retaining their real depth. */
export class LandscapeContactSolver {
  private history = new Map<object, History>();
  private right = new THREE.Vector3();
  private up = new THREE.Vector3();
  private point = new THREE.Vector3();
  private worldDelta = new THREE.Vector3();
  private oldPosition = new THREE.Vector3();
  private movement = new THREE.Vector3();
  private mtv = new THREE.Vector2();
  private best = new THREE.Vector2();
  private changed = new Set<object>();
  private stats = { contacts: 0, activeBodies: 0, steps: 0 };

  reset() { this.history.clear(); this.stats = { contacts: 0, activeBodies: 0, steps: 0 }; }
  snapshot() { return { ...this.stats }; }

  private shift(entry: Entry, x: number, y: number) {
    if (Math.abs(x) + Math.abs(y) < 1e-12) return { x: 0, y: 0 };
    this.oldPosition.copy(entry.body.object.position);
    this.worldDelta.copy(this.right).multiplyScalar(x * entry.depth / PLANE_DEPTH).addScaledVector(this.up, y * entry.depth / PLANE_DEPTH);
    if (entry.body.translate) entry.body.translate(this.worldDelta); else entry.body.object.position.add(this.worldDelta);
    this.movement.copy(entry.body.object.position).sub(this.oldPosition);
    const actualX = this.movement.dot(this.right) * PLANE_DEPTH / entry.depth;
    const actualY = this.movement.dot(this.up) * PLANE_DEPTH / entry.depth;
    entry.x += actualX; entry.y += actualY;
    entry.minX += actualX; entry.maxX += actualX; entry.minY += actualY; entry.maxY += actualY;
    for (const part of entry.parts) for (const point of part) { point.x += actualX; point.y += actualY; }
    return { x: actualX, y: actualY };
  }

  solve(bodies: LandscapeContactBody[], camera: THREE.PerspectiveCamera, dt: number) {
    this.changed.clear(); this.stats = { contacts: 0, activeBodies: 0, steps: 1 };
    if (!bodies.some(body => body.active || body.held || (this.history.get(body.key)?.recent ?? 0) > dt)) {
      const present = new Set<object>();
      for (const body of bodies) {
        present.add(body.key);
        const previous = this.history.get(body.key);
        if (previous) { previous.position.copy(body.object.position); previous.recent = 0; }
        else this.history.set(body.key, { position: body.object.position.clone(), recent: 0 });
      }
      for (const key of this.history.keys()) if (!present.has(key)) this.history.delete(key);
      this.stats.steps = 0; return this.changed;
    }
    camera.updateMatrixWorld(); this.right.set(1, 0, 0).applyQuaternion(camera.quaternion); this.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    const entries: Entry[] = [], present = new Set<object>();
    let steps = 1;
    for (const body of bodies) {
      present.add(body.key); body.object.updateMatrixWorld();
      this.point.copy(body.object.position).applyMatrix4(camera.matrixWorldInverse);
      const depth = -this.point.z;
      if (!Number.isFinite(depth) || depth < camera.near * 2 || depth > camera.far) continue;
      const currentX = this.point.x * PLANE_DEPTH / depth, currentY = this.point.y * PLANE_DEPTH / depth;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      const parts: Point[][] = [];
      for (const vertices of body.parts) {
        const points: Point[] = [];
        for (const vertex of vertices) {
          this.point.copy(vertex).applyMatrix4(body.object.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
          if (-this.point.z <= camera.near || !Number.isFinite(this.point.x + this.point.y + this.point.z)) continue;
          const x = this.point.x * PLANE_DEPTH / -this.point.z, y = this.point.y * PLANE_DEPTH / -this.point.z;
          points.push({ x, y }); minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
        }
        if (points.length >= 3) parts.push(hull(points));
      }
      if (!parts.length || !Number.isFinite(minX + minY + maxX + maxY)) continue;
      const previous = this.history.get(body.key), recent = Math.max(0, (previous?.recent ?? 0) - dt);
      const active = body.active || body.held || recent > 0;
      let dx = 0, dy = 0;
      if (previous && active) {
        // Reproject the previous world pose with THIS camera. A camera pan is
        // never mistaken for movement of every body in the landscape.
        this.point.copy(previous.position).applyMatrix4(camera.matrixWorldInverse);
        if (-this.point.z > camera.near) { dx = currentX - this.point.x * PLANE_DEPTH / -this.point.z; dy = currentY - this.point.y * PLANE_DEPTH / -this.point.z; }
      }
      const smallest = Math.max(.04, Math.min(maxX - minX, maxY - minY));
      steps = Math.max(steps, Math.min(64, Math.ceil(Math.hypot(dx, dy) / (smallest * .2))));
      const entry: Entry = { body, parts, x: currentX, y: currentY, depth, minX, minY, maxX, maxY,
        stepX: dx, stepY: dy, active,
        vx: body.velocity.dot(this.right) * PLANE_DEPTH / depth, vy: body.velocity.dot(this.up) * PLANE_DEPTH / depth };
      if (active) this.stats.activeBodies++;
      entries.push(entry);
      if (previous) { previous.position.copy(body.object.position); previous.recent = recent; }
      else this.history.set(body.key, { position: body.object.position.clone(), recent });
    }
    for (const key of this.history.keys()) if (!present.has(key)) this.history.delete(key);
    this.stats.steps = steps;
    // Rewind only deliberate movement; interpolate it through the contacts so
    // a fast pointer event cannot jump straight across a small star.
    for (const entry of entries) {
      if (steps > 1) this.shift(entry, -entry.stepX, -entry.stepY);
      else { entry.stepX = 0; entry.stepY = 0; }
    }
    for (let step = 0; step < steps; step++) {
      if (steps > 1) for (const entry of entries) this.shift(entry, entry.stepX / steps, entry.stepY / steps);
      // Concave stars use the real triangulated outline. Repeated local solves
      // separate its overlapping pieces without a solid box across the notches.
      for (let pass = 0; pass < 5; pass++) {
        let any = false;
        for (let i = 0; i < entries.length; i++) for (let j = i + 1; j < entries.length; j++) {
          const a = entries[i], b = entries[j];
          if ((!a.active && !b.active) || a.maxX < b.minX || a.minX > b.maxX || a.maxY < b.minY || a.minY > b.maxY) continue;
          let maximum = 0;
          for (const partA of a.parts) for (const partB of b.parts) {
            if (overlap(partA, partB, this.mtv) && this.mtv.lengthSq() > maximum) { maximum = this.mtv.lengthSq(); this.best.copy(this.mtv); }
          }
          if (maximum <= EPSILON * EPSILON) continue;
          any = true; this.stats.contacts++;
          const length = Math.sqrt(maximum), nx = this.best.x / length, ny = this.best.y / length;
          const massA = a.body.held ? 0 : a.body.inverseMass, massB = b.body.held ? 0 : b.body.inverseMass, total = massA + massB;
          if (total <= 0) continue;
          const shareA = massA / total, shareB = massB / total;
          const moveA = this.shift(a, -this.best.x * shareA, -this.best.y * shareA);
          const moveB = this.shift(b, this.best.x * shareB, this.best.y * shareB);
          // Grounded birds cannot move below the grass. The other object takes
          // any blocked correction, even when that other object is being held.
          const residual = Math.max(0, length - ((moveB.x - moveA.x) * nx + (moveB.y - moveA.y) * ny));
          if (residual > EPSILON) {
            const blockedA = Math.abs(moveA.x + this.best.x * shareA) + Math.abs(moveA.y + this.best.y * shareA);
            if (blockedA > EPSILON) this.shift(b, nx * residual, ny * residual);
            else this.shift(a, -nx * residual, -ny * residual);
          }
          const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
          if (closing > 0) {
            const impulse = Math.min(18, closing * 1.08);
            a.vx -= nx * impulse * shareA; a.vy -= ny * impulse * shareA;
            b.vx += nx * impulse * shareB; b.vy += ny * impulse * shareB;
          }
          for (const entry of [a, b]) { entry.active = true; this.changed.add(entry.body.key); this.history.get(entry.body.key)!.recent = .35; }
        }
        if (!any) break;
      }
    }
    for (const entry of entries) {
      if (this.changed.has(entry.body.key)) {
        // Change only in-plane velocity; the object's depth and size remain its
        // own, and existing gravity/springs continue after the shared contact.
        const vx = entry.body.velocity.dot(this.right), vy = entry.body.velocity.dot(this.up);
        entry.body.velocity.addScaledVector(this.right, entry.vx * entry.depth / PLANE_DEPTH - vx)
          .addScaledVector(this.up, entry.vy * entry.depth / PLANE_DEPTH - vy).clampLength(0, 30);
      }
      this.history.get(entry.body.key)!.position.copy(entry.body.object.position);
    }
    return this.changed;
  }
}
