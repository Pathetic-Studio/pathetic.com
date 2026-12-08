import * as THREE from "three";
import { Box, Vec3, type Body } from "cannon-es";
import { createMonitorTexture } from "../office-visuals";
import type { OfficeDestruction, PropShard } from "./destruction";
import { fractureGeometry } from "./fracture-geometry";
import { cutCrtHousing } from "./crt-housing";
import type { Resource } from "./weapons";

export class OfficeMonitor {
  readonly body: Body;
  readonly home: THREE.Vector3;
  broken = false;
  private video = document.createElement("video");
  private screen: THREE.MeshBasicMaterial;
  private texture: THREE.VideoTexture;
  private poster: THREE.Texture;
  private frontGlass?: { mesh: THREE.Mesh; parent: THREE.Object3D; shape: Box; offset: Vec3 };

  constructor(model: THREE.Group, mount: THREE.Group, layout: { tableY: number; monitorZ: number }, physics: OfficeDestruction, resources: Resource[]) {
    const video = this.video;
    video.defaultMuted = video.muted = video.playsInline = video.loop = true;
    video.preload = "metadata";
    this.texture = new THREE.VideoTexture(video);
    this.texture.flipY = false;
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.poster = createMonitorTexture(resources);
    this.screen = new THREE.MeshBasicMaterial({ map: this.poster, side: THREE.DoubleSide, toneMapped: false });
    resources.push(this.texture, this.screen);
    video.addEventListener("loadeddata", this.showReel);
    video.addEventListener("error", this.showPoster);
    video.src = "/media/work/sizzle-crt.mp4";

    model.rotation.y = -Math.PI / 2;
    const bounds = new THREE.Box3().setFromObject(model);
    const size = bounds.getSize(new THREE.Vector3());
    model.scale.setScalar(1.25 / Math.max(size.x, size.y, size.z));
    bounds.setFromObject(model).getSize(size);
    model.position.sub(bounds.getCenter(new THREE.Vector3()));
    mount.name = "Office CRT monitor";
    mount.position.set(0, layout.tableY + size.y / 2 + .01, layout.monitorZ);
    mount.add(model);
    mount.updateWorldMatrix(true, true);
    this.home = mount.position.clone();

    const surfaces: THREE.Mesh<THREE.BufferGeometry, THREE.Material>[] = [];
    model.traverse(child => { if (child instanceof THREE.Mesh) surfaces.push(child); });
    const pane = surfaces.find(child => child.material.name.replace(/\.\d+$/, "").toLowerCase() === "screen_hey");
    const local = mount.matrixWorld.clone().invert();
    const toBody = (mesh: THREE.Mesh) => new THREE.Matrix4().multiplyMatrices(local, mesh.matrixWorld);
    const opening = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(0, size.y * .08, size.z / 2), new THREE.Vector3(size.x * .9, size.y * .74, .04));
    if (pane) {
      pane.geometry.computeBoundingBox();
      opening.copy(pane.geometry.boundingBox!).applyMatrix4(toBody(pane));
    }
    const glass = new THREE.MeshStandardMaterial({ color: 0x21323a, roughness: .2, metalness: .22, side: THREE.DoubleSide });
    resources.push(glass);
    const splinters: PropShard[] = [], panels: PropShard[] = [], walls: THREE.Box3[] = [];
    for (const child of surfaces) {
      const original: THREE.Material = child.material;
      resources.push(child.geometry, original);
      for (const value of Object.values(original)) if (value instanceof THREE.Texture) resources.push(value);
      child.userData.tabletopMelee = true;
      child.castShadow = child.receiveShadow = child !== pane;
      if (child === pane) {
        child.userData.impactMaterial = "glass";
        child.material = this.screen;
        const surface = new THREE.Mesh(child.geometry, original);
        surface.matrixAutoUpdate = false;
        surface.matrix.copy(toBody(child)); surface.matrixWorldNeedsUpdate = true;
        const pieces = fractureGeometry(surface, 6, true);
        for (const piece of pieces) {
          const mesh = new THREE.Mesh(piece.geometry, glass);
          mesh.name = "CRT glass shard"; mesh.castShadow = mesh.receiveShadow = true;
          piece.hull.dispose(); resources.push(piece.geometry);
          const outOfBezel = new THREE.Vector3(piece.center.x * .32, .18, 2.7);
          splinters.push(physics.preparePropShard(mesh, piece.center, piece.shape, 1.6 / pieces.length, outOfBezel, "glass"));
        }
      } else {
        const pieces = cutCrtHousing(child, toBody(child), opening);
        for (const piece of pieces) {
          const mesh = new THREE.Mesh(piece.geometry, original);
          mesh.name = "CRT casing shard"; mesh.castShadow = mesh.receiveShadow = true;
          walls.push(...piece.walls);
          const offset = piece.center.clone().negate();
          const contacts = piece.walls.map(box => box.clone().translate(offset));
          resources.push(piece.geometry);
          panels.push(physics.preparePropShard(mesh, piece.center, contacts, 6.4 / pieces.length));
        }
      }
    }
    this.body = physics.addProp(mount, size.multiplyScalar(.5), 8, walls);
    if (pane?.parent) {
      const center = opening.getCenter(new THREE.Vector3()), half = opening.getSize(new THREE.Vector3()).multiplyScalar(.5);
      const shape = new Box(new Vec3(half.x, half.y, half.z)), offset = new Vec3(center.x, center.y, center.z);
      this.frontGlass = { mesh: pane, parent: pane.parent, shape, offset };
      this.body.addShape(shape, offset);
    }
    const wholeMonitor = [...splinters, ...panels];
    physics.onPropImpact(this.body, (point, direction, power, surface) => {
      const intact = !this.broken, pane = this.frontGlass;
      if (!intact && surface === pane?.mesh) return false;
      if (intact) {
        this.broken = true;
        this.pause();
        if (pane) { pane.mesh.removeFromParent(); this.body.removeShape(pane.shape); }
      }
      if (surface === pane?.mesh) {
        physics.shatterProp(this.body, splinters, point, direction, power, { keepSource: true });
      } else {
        physics.shatterProp(this.body, intact ? wholeMonitor : panels, point, direction, power);
      }
      return intact;
    });
  }

  private showReel = () => { this.screen.map = this.texture; this.screen.needsUpdate = true; };
  private showPoster = () => { this.screen.map = this.poster; this.screen.needsUpdate = true; };

  play() {
    if (!this.broken && this.video.paused && !this.video.error) void this.video.play().catch(() => {});
  }

  pause() { this.video.pause(); }

  reset() {
    this.broken = false;
    const pane = this.frontGlass;
    if (pane && !pane.mesh.parent) {
      pane.parent.add(pane.mesh);
      this.body.addShape(pane.shape, pane.offset);
      pane.mesh.updateWorldMatrix(true, false);
    }
    if (this.video.currentTime) this.video.currentTime = 0;
  }

  disposeMedia() {
    this.pause();
    this.video.removeEventListener("loadeddata", this.showReel);
    this.video.removeEventListener("error", this.showPoster);
    this.video.removeAttribute("src");
    this.video.load();
  }
}
