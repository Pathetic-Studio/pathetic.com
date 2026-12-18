import * as THREE from "three";
import type { Body } from "cannon-es";
import type { OfficeDestruction } from "./destruction";
import type { Resource } from "./weapons";

const CAPACITY = 5;
const ART_COUNT = 8; // Columns in copier-prints.png, in printing order.
const INTERVAL = 4.1;
const SHEET_WIDTH = .39;
const SHEET_LENGTH = .55;
const FEED_TIME = 1.72;
const SETTLE_TIME = .34;
const SLOT_Z = -.135;
const SLOT_Y = .833;
const segments = 16;

type Page = { mesh: THREE.Mesh<THREE.PlaneGeometry>; body?: Body; advance: number };

/** Only the page in the rollers animates. Completed sheets rest in the tray without bodies. */
export class CopierPrintRun {
  private pages: Page[] = [];
  private elapsed = 0;
  private airborne = 0;
  private normal = new THREE.Vector3();
  private count = 0;
  private feeding = false;
  private nextArt = 0;
  get printedCount() { return this.count; }
  get isFeeding() { return this.feeding; }

  constructor(private copier: THREE.Mesh, private center: THREE.Vector3, private scene: THREE.Scene,
    private physics: OfficeDestruction, resources: Resource[]) {
    const paper = new THREE.MeshStandardMaterial({ color: 0xfdfbf7, roughness: .95, side: THREE.DoubleSide });
    if (typeof document !== "undefined") {
      const map = new THREE.TextureLoader().load("/images/jobs-breakout/copier-prints.png");
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 4;
      paper.map = map;
      // Unprinted backs become visible when a copy tumbles out of the machine.
      paper.onBeforeCompile = shader => {
        shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>",
          "if (gl_FrontFacing) {\n#include <map_fragment>\n}");
      };
      resources.push(map);
    }
    resources.push(paper);
    for (let i = 0; i < CAPACITY; i++) {
      const geometry = new THREE.PlaneGeometry(SHEET_WIDTH, SHEET_LENGTH, 1, segments);
      geometry.rotateX(-Math.PI / 2);
      const positions = geometry.getAttribute("position");
      if (positions instanceof THREE.BufferAttribute) positions.setUsage(THREE.DynamicDrawUsage);
      resources.push(geometry);
      const mesh = new THREE.Mesh(geometry, paper);
      mesh.name = "Printed sheet " + (i + 1);
      mesh.receiveShadow = true;
      this.pages.push({ mesh, advance: 0 });
    }
    this.reset();
  }

  private feed(index: number, advance: number, settle: number, detached = false) {
    const page = this.pages[index], mesh = page.mesh;
    page.advance = advance;
    if (mesh.parent !== this.copier) this.copier.add(mesh);
    mesh.visible = true;
    // At full extension the trailing edge leaves the nip. Each row's UV stays
    // tied to its position on the physical page. The image never scales in.
    const tail = advance - SHEET_LENGTH;
    const midpoint = tail + SHEET_LENGTH / 2;
    mesh.position.set(-.024 + index * .004, SLOT_Y, SLOT_Z + midpoint).sub(this.center);
    const pos = mesh.geometry.getAttribute("position"), uv = mesh.geometry.getAttribute("uv");
    const start = detached ? tail : Math.max(tail, 0);
    for (let row = 0; row <= segments; row++) {
      const distance = THREE.MathUtils.lerp(start, advance, row / segments);
      const portion = THREE.MathUtils.clamp((distance - tail) / SHEET_LENGTH, 0, 1);
      const bend = THREE.MathUtils.smoothstep(distance, 0, .24);
      const stack = index * .0025;
      const trayY = .787 + .08 * (SLOT_Z + distance) + stack;
      const stroke = Math.sin(portion * Math.PI);
      const curl = (1 - settle) * (.018 * stroke + .015 * bend) * Math.min(1, advance / .1);
      const overhang = Math.max(0, SLOT_Z + distance - .378);
      const y = THREE.MathUtils.lerp(SLOT_Y, trayY, bend) + curl - overhang * overhang * 3;
      for (let side = 0; side <= 1; side++) {
        const j = 2 * row + side;
        const skew = Math.sin(index * 2.8) * .011 * distance / SHEET_LENGTH;
        pos.setXYZ(j, (side - .5) * SHEET_WIDTH + skew, y - SLOT_Y, distance - midpoint);
        uv.setY(j, 1 - portion);
      }
    }
    pos.needsUpdate = uv.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
    mesh.geometry.computeBoundingSphere();
    mesh.geometry.computeBoundingBox();
  }

  update(dt: number) {
    if (this.count === CAPACITY && !this.feeding) return;
    this.elapsed += dt;
    if (!this.feeding) {
      if (this.elapsed < INTERVAL) return;
      this.elapsed -= INTERVAL;
      this.feeding = true;
      // The tray resets with the room. Continue the playlist from the previous
      // print so that even short visits can reveal the rest of the collection.
      const uv = this.pages[this.count].mesh.geometry.getAttribute("uv");
      for (let row = 0; row <= segments; row++) {
        uv.setX(2 * row, this.nextArt / ART_COUNT);
        uv.setX(2 * row + 1, (this.nextArt + 1) / ART_COUNT);
      }
      this.nextArt = (this.nextArt + 1) % ART_COUNT;
      this.count++;
    }
    const t = Math.min(this.elapsed / FEED_TIME, 1);
    // Rollers get up to speed quickly and let the trailing edge slide onto the tray.
    const drive = t - .045 * Math.sin(2 * Math.PI * t);
    const settle = THREE.MathUtils.smoothstep(this.elapsed, FEED_TIME - .12, FEED_TIME + SETTLE_TIME);
    this.feed(this.count - 1, drive * (SHEET_LENGTH + .026), settle);
    if (settle === 1) { this.feeding = false; this.elapsed = 0; }
  }

  release(forward: THREE.Vector3, inherited: THREE.Vector3) {
    this.airborne = this.count ? 1.25 : 0;
    this.copier.updateWorldMatrix(true, true);
    for (let i = 0; i < this.count; i++) {
      const page = this.pages[i], mesh = page.mesh;
      this.feed(i, page.advance, 1, true);
      this.scene.attach(mesh);
      page.body ??= this.physics.addProp(mesh, new THREE.Vector3(SHEET_WIDTH / 2, .006, SHEET_LENGTH / 2), .028, undefined, "paper");
      mesh.userData.propBody = page.body;
      page.body.collisionFilterGroup = 2;
      page.body.collisionFilterMask = ~2;
      const fan = i - (this.count - 1) / 2;
      const velocity = inherited.clone().addScaledVector(forward, 1.18 + i * .19);
      velocity.x += forward.z * fan * .34;
      velocity.z -= forward.x * fan * .34;
      velocity.y += .56 + i * .14;
      this.physics.releaseProp(page.body, mesh.position.clone(), mesh.quaternion.clone(), 1, velocity);
      page.body.angularVelocity.set(-1.2+i*.34, Math.sin(i)*.87, Math.cos(i)*1.9);
    }
  }

  // Air resists a loose copy most strongly when broadside to its motion.
  // Apply drag only during the initial spill so settled sheets stay asleep.
  drift(dt: number) {
    if (this.airborne <= 0) return;
    this.airborne -= dt;
    for (let i = 0; i < this.count; i++) {
      const { body, mesh } = this.pages[i];
      if (!body?.world || body.position.y < .08 || body.velocity.lengthSquared() < .3) continue;
      const n = this.normal.set(0,1,0).applyQuaternion(mesh.quaternion);
      const v = body.velocity;
      const speed = n.x*v.x + n.y*v.y + n.z*v.z;
      const brake = speed * (1 - Math.exp(-1.85*Math.abs(speed)*dt));
      v.x -= n.x*brake;
      v.y -= n.y*brake;
      v.z -= n.z*brake;
    }
  }

  reset() {
    this.airborne = 0;
    this.elapsed = INTERVAL - .9;
    this.count = 0;
    this.feeding = false;
    for (const page of this.pages) {
      if (page.body) this.physics.setPropEnabled(page.body, false);
      page.mesh.removeFromParent();
      page.mesh.visible = false;
      page.mesh.userData.propBody = this.copier.userData.propBody;
    }
  }
}
