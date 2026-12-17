import * as THREE from "three";
import { Box, Vec3, type Body, type ContactEquation } from "cannon-es";
import { createMonitorTexture } from "../office-visuals";
import type { OfficeDestruction, PropShard } from "./destruction";
import { fractureGeometry } from "./fracture-geometry";
import { cutCrtHousing, type CrtWall } from "./crt-housing";
import { MonitorWorkshop, type RatSound } from "./monitor-workshop";
import { CrtContents } from "./crt-contents";
import { CrtCore } from "./crt-core";
import type { Resource } from "./weapons";

// Let the moulded walls open away from the tray. The heavy foot stays low
// while the top clears the exposed workstation towards the back of the desk.
const shellRelease: Record<CrtWall, [number, number, number]> = {
  left: [-1.6, .15, -.25], right: [1.6, .15, -.25], top: [.35, 1.1, -1.6],
  rear: [0, .15, -1.2], bottom: [-.70, 0, .45], stand: [.45, 0, .18],
};

export class OfficeMonitor {
  readonly body: Body;
  readonly home: THREE.Vector3;
  broken = false;
  private video = document.createElement("video");
  private screen: THREE.MeshBasicMaterial;
  private texture: THREE.VideoTexture;
  private poster: THREE.Texture;
  private workshop: MonitorWorkshop;
  private contents: CrtContents;
  private core: CrtCore;
  // A single detached piece is enough to precompile the shared glass material.
  readonly glassShard?: THREE.Mesh;
  private frontGlass?: { mesh: THREE.Mesh; parent: THREE.Object3D; shape: Box; offset: Vec3 };

  constructor(model: THREE.Group, mount: THREE.Group, layout: { tableY: number; monitorZ: number }, physics: OfficeDestruction, resources: Resource[], ratSound?: RatSound, compact = false) {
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
    video.src = compact ? "/media/work/sizzle-crt-mobile.mp4" : "/media/work/sizzle-crt.mp4";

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
    const glass = new THREE.MeshStandardMaterial({
      color: 0x839c9a, emissive: 0x182225, roughness: .13, metalness: .32, side: THREE.DoubleSide,
      transparent: true, opacity: .54, depthWrite: false, forceSinglePass: true,
    });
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
        const pieces = fractureGeometry(surface, 9, true);
        for (const piece of pieces) {
          const mesh = new THREE.Mesh(piece.geometry, glass);
          mesh.name = "CRT glass shard"; mesh.castShadow = mesh.receiveShadow = true;
          piece.hull.dispose(); resources.push(piece.geometry);
          const outOfBezel = new THREE.Vector3(piece.center.x * 1.5, .23, 3.1);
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
          panels.push(physics.preparePropShard(mesh, piece.center, contacts, 6.4 / pieces.length,
            new THREE.Vector3(...shellRelease[piece.wall]), "casing"));
        }
      }
    }
    this.body = physics.addProp(mount, size.multiplyScalar(.5), 8, walls, "casing");
    if (pane?.parent) {
      const center = opening.getCenter(new THREE.Vector3()), half = opening.getSize(new THREE.Vector3()).multiplyScalar(.5);
      const shape = new Box(new Vec3(half.x, half.y, half.z)), offset = new Vec3(center.x, center.y, center.z);
      this.frontGlass = { mesh: pane, parent: pane.parent, shape, offset };
      this.body.addShape(shape, offset);
    }
    this.glassShard = splinters[0]?.mesh;
    this.workshop = new MonitorWorkshop(opening, resources, ratSound);
    // The cabinet receives the second blow through the opening. Loose pieces
    // acquire their own pickable meshes once they leave the monitor.
    this.workshop.root.raycast = () => false;
    mount.add(this.workshop.root);
    this.contents = new CrtContents(mount, this.workshop.root, physics, this.body, splinters, resources);
    this.core = new CrtCore(mount, this.workshop, physics, resources);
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
        this.workshop.reveal();
        this.body.addEventListener("collide", this.knock);
        this.contents.openScreen(point, direction, power);
        physics.shatterProp(this.body, splinters, point, direction, power, { keepSource: true });
      } else {
        this.contents.emptyLedge(point, direction, power);
        this.body.removeEventListener("collide", this.knock);
        this.core.uncover(this.body, point, direction, power);
        physics.shatterProp(this.body, intact ? wholeMonitor : panels, point, direction, power);
      }
      return intact;
    }, true, this.scare);
  }

  private scare = () => {
    this.body.removeEventListener("collide", this.knock);
    this.workshop.teleport();
  };

  private knock = ({ body, contact }: { body: Body; contact: ContactEquation }) => {
    // A dropped object can also rattle the open cabinet. Disregard resting
    // contacts and the light glass/desk trinkets ejected by the reveal itself.
    if (body.mass >= .2 && contact.getImpactVelocityAlongNormal() > 1.4) this.scare();
  };

  private showReel = () => { this.screen.map = this.texture; this.screen.needsUpdate = true; };
  private showPoster = () => { this.screen.map = this.poster; this.screen.needsUpdate = true; };

  get reelFrame() {
    if (this.screen.map !== this.texture) return -1;
    return typeof this.video.requestVideoFrameCallback === "function" ? this.texture.version : this.video.currentTime;
  }

  play() {
    if (!this.broken && this.video.paused && !this.video.error) void this.video.play().catch(() => {});
  }

  pause() { this.video.pause(); }

  update(dt: number, camera: THREE.Camera, reducedMotion: boolean, pointer: THREE.Vector2 | null = null) {
    if (this.broken) {
      this.workshop.update(dt, camera, reducedMotion, pointer);
      this.contents.update(dt);
    }
  }

  reset() {
    this.broken = false;
    this.body.removeEventListener("collide", this.knock);
    this.contents.reset();
    this.core.reset();
    this.workshop.reset();
    const pane = this.frontGlass;
    if (pane && !pane.mesh.parent) {
      pane.parent.add(pane.mesh);
      this.body.addShape(pane.shape, pane.offset);
      pane.mesh.updateWorldMatrix(true, false);
    }
    if (this.video.currentTime) this.video.currentTime = 0;
  }

  disposeMedia() {
    this.body.removeEventListener("collide", this.knock);
    this.core.reset();
    this.workshop.reset();
    this.pause();
    this.video.removeEventListener("loadeddata", this.showReel);
    this.video.removeEventListener("error", this.showPoster);
    this.video.removeAttribute("src");
    this.video.load();
  }
}
