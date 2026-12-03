import * as THREE from "three";

function copyArtwork(source: THREE.Object3D): THREE.Object3D {
  // Physics metadata contains circular world/body references. Copy only the
  // visual hierarchy; never clone userData or create another physics target.
  const copy = source instanceof THREE.Mesh ? new THREE.Mesh(source.geometry, source.material) : new THREE.Group();
  copy.position.copy(source.position); copy.quaternion.copy(source.quaternion); copy.scale.copy(source.scale);
  copy.visible = source.visible; copy.castShadow = source.castShadow; copy.receiveShadow = source.receiveShadow;
  for (const child of source.children) copy.add(copyArtwork(child));
  return copy;
}

/** A brief world-space handoff, reusing the desk model's geometry/materials. */
export class WeaponPickup {
  object: THREE.Object3D | null = null;
  progress = 0;
  private startTime = 0;
  private duration = .65;
  private lift = .38;
  private startPosition = new THREE.Vector3();
  private startRotation = new THREE.Quaternion();
  private startScale = new THREE.Vector3();
  private endPosition = new THREE.Vector3();
  private endRotation = new THREE.Quaternion();
  private endScale = new THREE.Vector3();
  private controlA = new THREE.Vector3();
  private controlB = new THREE.Vector3();
  private decomposedDestination = new THREE.Matrix4();

  get active() { return this.object !== null; }

  begin(source: THREE.Object3D, scene: THREE.Scene, time: number, heavy: boolean) {
    this.cancel();
    source.updateWorldMatrix(true, true);
    source.matrixWorld.decompose(this.startPosition, this.startRotation, this.startScale);
    this.object = copyArtwork(source);
    this.object.name = "Weapon pickup";
    this.object.position.copy(this.startPosition);
    this.object.quaternion.copy(this.startRotation);
    this.object.scale.copy(this.startScale);
    this.object.matrixAutoUpdate = false;
    this.object.matrix.copy(source.matrixWorld); this.object.matrixWorldNeedsUpdate = true;
    this.object.visible = true;
    scene.add(this.object);
    this.startTime = time; this.duration = heavy ? .78 : .62; this.lift = heavy ? .48 : .34;
    this.progress = 0;
  }

  update(time: number, destination: THREE.Matrix4) {
    const object = this.object; if (!object) return;
    this.progress = THREE.MathUtils.clamp((time - this.startTime) / this.duration, 0, 1);
    if (this.progress === 1) { this.cancel(); return; }
    destination.decompose(this.endPosition, this.endRotation, this.endScale);
    this.endRotation.normalize();
    const t = THREE.MathUtils.smoothstep(this.progress, 0, 1), inverse = 1 - t;
    this.controlA.copy(this.startPosition); this.controlA.y += this.lift * 1.8;
    this.controlB.copy(this.endPosition); this.controlB.y += this.lift * .7;
    object.position.copy(this.startPosition).multiplyScalar(inverse ** 3)
      .addScaledVector(this.controlA, 3 * inverse * inverse * t)
      .addScaledVector(this.controlB, 3 * inverse * t * t)
      .addScaledVector(this.endPosition, t ** 3);
    // Clear the desktop before turning the barrel/hammer upright.
    const turn = THREE.MathUtils.smootherstep(this.progress, .16, 1);
    object.quaternion.slerpQuaternions(this.startRotation, this.endRotation, turn);
    object.scale.lerpVectors(this.startScale, this.endScale, t);
    object.matrix.compose(object.position, object.quaternion, object.scale);
    // Different world/FPS camera lenses introduce a small affine correction.
    // Retain that residual instead of losing it during TRS decomposition, so
    // every barrel vertex lines up with the held model at the handoff.
    this.decomposedDestination.compose(this.endPosition, this.endRotation, this.endScale);
    for (const i of [0, 1, 2, 4, 5, 6, 8, 9, 10]) {
      object.matrix.elements[i] += (destination.elements[i] - this.decomposedDestination.elements[i]) * t;
    }
    object.matrixWorldNeedsUpdate = true;
  }

  copyPose(target: THREE.Matrix4) {
    if (!this.object) return false;
    this.object.updateWorldMatrix(true, false); target.copy(this.object.matrixWorld); return true;
  }

  cancel() {
    // Clones share resources with the original models: remove, never dispose.
    this.object?.removeFromParent(); this.object = null;
  }
}
