// node scripts/prepare-breakout-glasses.mjs
// Bake the site's moving glasses into two small static meshes. No reflection
// maps or text shader in this version. We only need the silhouette and jewellery.
import fs from "node:fs/promises";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { MeshoptSimplifier } from "three/addons/libs/meshopt_simplifier.module.js";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend();
  }
};
const models = new URL("../public/models/", import.meta.url);
const bytes = new Uint8Array(await fs.readFile(new URL("pathetic-goggles-smooth.glb", models)));
const { scene } = await new GLTFLoader().parseAsync(bytes.buffer, "");
await MeshoptSimplifier.ready;
const frame = [],
  lenses = [];
scene.children[0].quaternion.identity();
scene.updateMatrixWorld(true);
const box = new THREE.Box3().setFromObject(scene, true);
const center = box.getCenter(new THREE.Vector3());
const scale = 0.61 / (box.max.x - box.min.x);
scene.traverse((part) => {
  if (!part.isMesh) return;
  const geo = part.geometry.clone().applyMatrix4(part.matrixWorld);
  geo.translate(-center.x, -center.y, -center.z).scale(scale, scale, scale);
  const lens = part.name === "lenses";
  for (const key in geo.attributes) if (key !== "position") geo.deleteAttribute(key);
  const welded = mergeVertices(geo, 0.00001);
  const budget = lens ? 540 : part.name.includes("goggles") ? 1200 : 88;
  const [index] = MeshoptSimplifier.simplify(
    welded.index.array,
    welded.attributes.position.array,
    3,
    budget * 3,
    0.06,
    ["Prune"],
  );
  welded.setIndex(Array.from(index));
  const compact = mergeVertices(welded, 0.00001);
  compact.computeVertexNormals();
  (lens ? lenses : frame).push(compact);
});
const prop = new THREE.Group();
for (const [pieces, name, color, roughness, metalness] of [
  [frame, "Chrome", 0xd9e3ed, 0.19, 0.81],
  [lenses, "Smoke", 0x111528, 0.13, 0.44],
]) {
  const mesh = new THREE.Mesh(
    mergeGeometries(pieces),
    new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      side: THREE.DoubleSide,
    }),
  );
  mesh.name = name;
  prop.add(mesh);
  console.log(name, mesh.geometry.index.count / 3, "triangles");
}
const data = await new GLTFExporter().parseAsync(prop, { binary: true });
await fs.writeFile(new URL("jobs-breakout/glasses.glb", models), new Uint8Array(data));
