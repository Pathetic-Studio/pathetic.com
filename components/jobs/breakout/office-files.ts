import * as THREE from "three";
import type { Resource } from "./weapons";
import type { OfficeDestruction } from "./destruction";

export const archives = ["BIG PANTS", "HAT TAX", "COFFEE DEBT"] as const;
export type DeskJob = { title: string; panelColor?: string };

// Extend the office print sheet once. Real titles and archive labels then ride
// in the same instanced draw as the photographs, post-its and call sheet.
export function addDeskLabels(source: THREE.Texture, jobs: DeskJob[]) {
  const page = document.createElement("canvas");
  page.width = 1536;
  page.height = Math.max(1024, 256 * (jobs.length + 1));
  const ctx = page.getContext("2d")!;
  ctx.drawImage(source.image as CanvasImageSource, 0, 0, 1024, 1024);
  archives.forEach((title, i) => {
    const x = 1024 + i * 160;
    ctx.fillStyle = "#f2f0df";
    ctx.fillRect(x, 0, 160, 256);
    ctx.fillStyle = "#272421";
    ctx.fillRect(x + 9, 10, 142, 38);
    ctx.fillStyle = "#fff";
    ctx.font = "bold 23px Arial";
    ctx.fillText("PATHETIC", x + 19, 37);
    ctx.fillStyle = "#242222";
    ctx.font = "900 44px Arial";
    title.split(" ").forEach((line, n) => ctx.fillText(line, x + 10, 104 + n * 45, 139));
    ctx.fillRect(x + 10, 180, 140, 3);
    ctx.font = "bold 26px monospace";
    ctx.fillText("VOL. 0" + (i + 1), x + 10, 219);
  });
  jobs.forEach(({ title, panelColor }, i) => {
    const y = (i + 1) * 256;
    ctx.fillStyle = "#fffdf3";
    ctx.fillRect(1024, y, 512, 256);
    ctx.fillStyle = panelColor || "#dbec87";
    ctx.fillRect(1024, y, 512, 67);
    ctx.fillStyle = "#171616";
    ctx.font = "bold 28px Arial";
    ctx.fillText("PATHETIC     /     JOBS      0" + (i + 1), 1048, y + 44);
    ctx.font = "bold 57px Arial";
    const words = title.toUpperCase().split(" ");
    const rows = words.length > 1 ? [words.shift()!, words.join(" ")] : words;
    rows.forEach((word, j) => ctx.fillText(word, 1046, y + 148 + j * 62, 460));
    ctx.fillRect(1048, y + 232, 464, 4);
  });
  const texture = new THREE.CanvasTexture(page);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// Paper cutouts have no contact gameplay. All three files share a bounded
// billboard pool with ballistic arcs, drag and a single batch of PNGs.
export class OfficeArchives {
  private covers: { pivot: THREE.Group; age: number }[] = [];
  private batch?: THREE.InstancedMesh;
  private pose = new THREE.Object3D();
  private refresh = false;
  private tiles = new THREE.InstancedBufferAttribute(new Float32Array(21 * 2), 2);
  private cards: { position: THREE.Vector3; velocity: THREE.Vector3; spin: number; age: number; tile: number }[] = [];

  constructor(
    private scene: THREE.Scene,
    private resources: Resource[],
  ) {}

  private prepare() {
    const map = new THREE.TextureLoader().load("/images/jobs-breakout/filing-cabinet.png");
    map.colorSpace = THREE.SRGBColorSpace;
    const geometry = new THREE.PlaneGeometry(1, 1);
    geometry.setAttribute("fileTile", this.tiles.setUsage(THREE.DynamicDrawUsage));
    const material = new THREE.MeshBasicMaterial({
      map,
      transparent: true,
      alphaTest: 0.12,
      depthWrite: false,
      toneMapped: false,
    });
    material.onBeforeCompile = (shader) => {
      shader.vertexShader =
        "attribute vec2 fileTile;\n" +
        shader.vertexShader.replace(
          "#include <uv_vertex>",
          "#include <uv_vertex>\nvMapUv=(fileTile+vMapUv)/vec2(4.,3.);",
        );
    };
    const batch = new THREE.InstancedMesh(geometry, material, 21);
    batch.name = "Pathetic filing confetti";
    batch.frustumCulled = false;
    batch.visible = false;
    batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(batch);
    this.resources.push(geometry, material, map, batch);
    return batch;
  }

  register(physics: OfficeDestruction, body: ReturnType<OfficeDestruction["addProp"]>, pivot: THREE.Group) {
    const file = { pivot, age: -1 },
      index = this.covers.push(file) - 1;
    physics.onPropImpact(
      body,
      () => {
        if (file.age >= 0) return false;
        file.age = 0;
        const origin = pivot.localToWorld(new THREE.Vector3(0, 0.33, 0.04));
        if (typeof document !== "undefined") this.batch ??= this.prepare();
        for (let i = 0; i < 7; i++) {
          this.cards.push({
            position: origin.clone(),
            age: -i * 0.036,
            tile: index * 4 + (i % 4),
            velocity: new THREE.Vector3(
              Math.sin(i * 2.4) * 1.42,
              2.7 + ((i * 3) % 7) * 0.37,
              1.45 + ((i * 5) % 7) * 0.45,
            ),
            spin: (i % 2 ? 1 : -1) * (1.3 + i * 0.46),
          });
        }
        return true;
      },
      false,
    );
  }

  update(dt: number, camera: THREE.Camera) {
    let dirty = this.refresh;
    this.refresh = false;
    for (const file of this.covers) {
      if (file.age < 0 || file.age >= 0.5) continue;
      file.age = Math.min(0.5, file.age + dt);
      const t = file.age * 2;
      file.pivot.rotation.x = 1.19 * (1 - Math.pow(1 - t, 3)) + 0.21 * Math.sin(t * 6.28) * (1 - t);
      dirty = true;
    }
    const batch = this.batch;
    if (batch && this.cards.length) {
      batch.count = 0;
      for (let i = this.cards.length - 1; i >= 0; i--) {
        const item = this.cards[i];
        item.age += dt;
        if (item.age < 0) continue;
        item.velocity.y -= dt * 6.4;
        item.velocity.z *= Math.exp(-0.9 * dt);
        item.position.addScaledVector(item.velocity, dt);
        if (item.position.y < 0 || item.age > 2.1) {
          this.cards.splice(i, 1);
          continue;
        }
        const pose = this.pose;
        pose.position.copy(item.position);
        pose.position.x += Math.sin(item.age * 7 + item.tile) * 0.07;
        pose.quaternion.copy(camera.quaternion);
        pose.rotateZ(Math.sin(item.age * item.spin) * 0.77);
        pose.rotateY(Math.sin(item.spin * item.age * 2) * 0.8);
        pose.scale.setScalar(0.196);
        pose.updateMatrix();
        this.tiles.setXY(batch.count, item.tile % 4, 2 - Math.floor(item.tile / 4));
        batch.setMatrixAt(batch.count++, pose.matrix);
      }
      batch.visible = batch.count > 0;
      batch.instanceMatrix.needsUpdate = this.tiles.needsUpdate = true;
    }
    return dirty;
  }

  reset() {
    this.cards.length = 0;
    this.refresh = true;
    for (const file of this.covers) {
      file.age = -1;
      file.pivot.rotation.x = 0;
    }
    if (this.batch) this.batch.visible = false;
  }
}
