import * as THREE from "three";
import type { Body } from "cannon-es";
import { OfficeDestruction, ROOM } from "./destruction";

/** Choose a visible patch of desk or carpet where the whole tool can settle and be picked up. */
export function findToolLanding(physics: OfficeDestruction, camera: THREE.PerspectiveCamera, body: Body, preferred?: THREE.Vector3) {
  const prop = physics.props.find((item) => item.body === body)!;
  camera.updateMatrixWorld(true);
  const eye = camera.position,
    forward = camera.getWorldDirection(new THREE.Vector3());
  const yaw = Math.atan2(-forward.x, -forward.z);
  const half = prop.half,
    probe = new THREE.Vector3(),
    projected = new THREE.Vector3();
  const box = new THREE.Box3(),
    ray = new THREE.Raycaster();
  const extent = new THREE.Vector3(half.x + 0.025, half.y + 0.008, half.z + 0.025);
  let bestCost = Infinity,
    best: THREE.Vector3 | undefined;
  const consider = (x: number, z: number) => {
    if (Math.abs(x) + extent.x > ROOM.half - 0.2 || Math.abs(z) + extent.z > ROOM.half - 0.2) return;
    const { height } = physics.surfaceBelow(x, eye.y + 0.05, z);
    probe.set(x, height + extent.y + 0.015, z);
    box.min.copy(probe).sub(extent);
    box.max.copy(probe).add(extent);
    box.max.y += 0.24;
    if (!physics.dropSpaceFree(box, body)) return;
    projected.copy(probe).project(camera);
    const distance = eye.distanceTo(probe);
    if (distance >= 7 || distance < 0.9) return;
    const angle = forward.angleTo(ray.ray.direction.subVectors(probe, eye).normalize());
    const onScreen = projected.z >= -1 && projected.z <= 1 &&
      Math.abs(projected.x) <= .94 && Math.abs(projected.y) <= .94;
    const cost =
      (onScreen ? 0 : 5) + angle + Math.min(2, Math.abs(projected.x)) * 0.28 + Math.abs(distance - 4) * 0.024;
    if (cost >= bestCost) return;
    ray.ray.origin.copy(eye);
    if (physics.closestHit(ray, distance - 0.025, true)) return;
    // A long handle must not hang over a broken desktop or a narrow partition.
    for (const [dx, dz] of [
      [-0.82, -0.82],
      [0.82, -0.82],
      [-0.82, 0.82],
      [0.82, 0.82],
    ]) {
      if (
        Math.abs(physics.surfaceBelow(x + dx * half.x, height + 0.1, z + dz * half.z).height - height) > 0.06
      )
        return;
    }
    bestCost = cost;
    best = probe.clone();
  };
  // The display sits in a real gap, often between the monitor and radio.
  // Nearby furniture can overhang that exact spot. Probe around it as well.
  if (preferred) {
    for (const dx of [0, .28, -.28]) for (const dz of [0, -.22, .22]) {
      consider(preferred.x + dx, preferred.z + dz);
    }
    if (best) return { landing: best, rotation: prop.rotation.clone() };
  }
  const previous = prop.object.position;
  consider(previous.x, previous.z);
  for (const dx of [0, -.22, .22]) for (const dz of [0, -.22, .22]) {
    consider(prop.home.x + dx, prop.home.z + dz);
  }
  for (const turn of [0, -0.8, 0.8, -1.65, 1.65, Math.PI]) {
    const sin = Math.sin(yaw + turn),
      cos = Math.cos(yaw + turn);
    for (const range of [4.15, 3.4, 2.55, 1.6, 5.1, 1])
      for (const lateral of [0, -0.78, 0.78, -1.4, 1.4]) {
        consider(eye.x - sin * range + cos * lateral, eye.z - cos * range - sin * lateral);
      }
    if (best && bestCost < 0.55) break;
  }
  // The home position also provides a recovery point in a fully obstructed corner.
  if (!best) {
    const home = preferred ?? prop.home;
    best = new THREE.Vector3(
      home.x,
      physics.surfaceBelow(home.x, eye.y + 0.05, home.z).height + half.y + 0.02,
      home.z,
    );
  }
  return { landing: best, rotation: prop.rotation.clone() };
}
