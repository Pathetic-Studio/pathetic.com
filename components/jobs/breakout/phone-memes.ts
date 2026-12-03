import * as THREE from "three";
import type { OfficeDestruction } from "./destruction";
import { MEME_PHONE, type Resource } from "./weapons";

/** Camera-facing homepage cutouts share one texture, one draw and a bounded pool. */
export class PhoneMemes {
  readonly ready: Promise<void>;
  readonly mesh: THREE.InstancedMesh;
  launched = 0;
  hits = 0;
  private next = 0;
  private tiles = new THREE.InstancedBufferAttribute(new Float32Array(8 * 2), 2);
  private cards = Array.from({ length: 8 }, () => ({
    position: new THREE.Vector3(), direction: new THREE.Vector3(), remaining: 0, tile: 0, angle: 0, spin: 0,
  }));
  private pose = new THREE.Object3D();
  private ray = new THREE.Raycaster();

  constructor(scene: THREE.Scene, resources: Resource[]) {
    const manager = new THREE.LoadingManager();
    this.ready = new Promise((resolve, reject) => { manager.onLoad = resolve; manager.onError = url => reject(new Error(url)); });
    const map = new THREE.TextureLoader(manager).load("/images/jobs-breakout/phone-memes.webp");
    map.colorSpace = THREE.SRGBColorSpace;
    const geometry = new THREE.PlaneGeometry(1, 1);
    geometry.setAttribute("memeTile", this.tiles.setUsage(THREE.DynamicDrawUsage));
    const material = new THREE.MeshBasicMaterial({ map, alphaTest: .22, toneMapped: false, fog: false });
    material.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 memeTile;")
        .replace("#include <uv_vertex>", "#include <uv_vertex>\nvMapUv = (memeTile + vMapUv) * .25;");
    };
    this.mesh = new THREE.InstancedMesh(geometry, material, this.cards.length);
    this.mesh.name = "Flying homepage memes"; this.mesh.count = 0; this.mesh.visible = false;
    this.mesh.frustumCulled = false; this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.mesh); resources.push(map, geometry, material, this.mesh);
  }

  launch(start: THREE.Vector3, target: THREE.Vector3, range: number) {
    const card = this.cards[this.next];
    this.next = (this.next + 1) % this.cards.length;
    card.position.copy(start); card.direction.subVectors(target, start).normalize();
    card.remaining = range; this.mesh.visible = true;
    // A coprime stride shows all sixteen different cutouts before any repeat.
    card.tile = this.launched++ * 7 % 16;
    card.angle = (Math.random() - .5) * .35; card.spin = (Math.random() - .5) * 3;
  }

  update(dt: number, camera: THREE.Camera, physics: OfficeDestruction, onHit: () => void) {
    if (!this.mesh.visible) return;
    let count = 0, impact = false;
    for (const card of this.cards) {
      if (card.remaining <= 0) continue;
      const travel = Math.min(card.remaining, dt * 34);
      this.ray.set(card.position, card.direction);
      const hit = physics.projectileHit(this.ray, travel);
      if (hit) {
        physics.hit(hit.object, hit.point, card.direction, MEME_PHONE.power, MEME_PHONE.radius);
        card.remaining = 0; this.hits++; impact = true; continue;
      }
      card.position.addScaledVector(card.direction, travel); card.remaining -= travel;
      card.angle += card.spin * dt;
      this.pose.position.copy(card.position); this.pose.quaternion.copy(camera.quaternion);
      this.pose.rotateZ(card.angle); this.pose.scale.setScalar(.35); this.pose.updateMatrix();
      this.mesh.setMatrixAt(count, this.pose.matrix);
      this.tiles.setXY(count++, card.tile % 4, 3 - Math.floor(card.tile / 4));
    }
    this.mesh.count = count; this.mesh.visible = count > 0;
    if (count) { this.mesh.instanceMatrix.needsUpdate = true; this.tiles.needsUpdate = true; }
    if (impact) onHit();
  }

  clear() {
    this.cards.forEach(card => { card.remaining = 0; });
    this.mesh.count = 0; this.mesh.visible = false; this.launched = this.hits = this.next = 0;
  }
}
