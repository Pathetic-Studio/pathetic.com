import * as THREE from "three";
import type { DeskJob } from "./office-files";
import { loadOfficeProps } from "./office-props";
import { OfficeDestruction } from "./destruction";
import type { Resource } from "./weapons";
import { createLandscape } from "./landscape";
import { createJobStarShape } from "../office-visuals";
import { applyOfficeFinish } from "./office-finish";
import { OFFICE_LIGHT_PANELS, OFFICE_CEILING_HEIGHT } from "./lighting";
import { prepareCeilingNest } from "./ceiling-nest";
export { terrainHeight } from "./landscape";

export function buildEnvironment(scene: THREE.Scene, physics: OfficeDestruction, resources: Resource[], compact: boolean, jobs: DeskJob[],
  onDrop: (item: "plane" | "glasses" | "nest", origin: THREE.Vector3) => void) {
  const track = <T extends Resource>(resource: T) => { resources.push(resource); return resource; };
  const material = (color: number, roughness = 0.8, metalness = 0) => track(new THREE.MeshStandardMaterial({ color, roughness, metalness }));
  const boxGeometry = track(new THREE.BoxGeometry(1, 1, 1));
  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = scene) => {
    const mesh = new THREE.Mesh(boxGeometry, m); mesh.scale.set(w, h, d); mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh); return mesh;
  };
  const white = material(0xc5c1ae, .96);
  white.shadowSide = THREE.FrontSide;
  applyOfficeFinish(white, "ceiling");
  const textureLoader = new THREE.TextureLoader();
  const carpetMat = track(new THREE.MeshStandardMaterial({ color: 0x909083, roughness: 1 }));
  const carpet = track(textureLoader.load("/desktop-flow/stack-toy/carpet-floor.avif", texture => {
    carpetMat.map = texture;
    carpetMat.color.setHex(0xffffff);
    carpetMat.needsUpdate = true;
  }));
  carpet.colorSpace = THREE.SRGBColorSpace; carpet.wrapS = carpet.wrapT = THREE.RepeatWrapping; carpet.repeat.set(3.2, 3.2); carpet.anisotropy = 4;
  carpetMat.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>", `#include <map_fragment>
      float carpetValue=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(carpetValue),.84)*vec3(.92,.90,.83);
    `);
  };
  carpetMat.customProgramCacheKey = () => "office-neutral-carpet-v1";
  box(12, 0.16, 12, carpetMat, 0, -0.08, 0);
  const computerMount = new THREE.Group(); scene.add(computerMount);
  const trim = material(0x85877b, .64, .12);
  for (const z of [-5.85, 5.85]) box(12, .3, .24, trim, 0, .18, z);
  for (const x of [-5.85, 5.85]) box(.24, .3, 12, trim, x, .18, 0);
  const ceiling = new THREE.Group(); scene.add(ceiling);
  const diffuser = document.createElement("canvas"); diffuser.width = diffuser.height = 256;
  const context = diffuser.getContext("2d")!;
  context.fillStyle = "#fff9e9"; context.fillRect(0, 0, 256, 256);
  context.strokeStyle = "#d8d6ca"; context.lineWidth = .9;
  for (let coordinate = 0; coordinate <= 256; coordinate += 12) {
    context.beginPath(); context.moveTo(coordinate, 0); context.lineTo(coordinate, 256); context.stroke();
    context.beginPath(); context.moveTo(0, coordinate); context.lineTo(256, coordinate); context.stroke();
  }
  // Non-emitting box faces sample this small black corner. Keeping one material
  // lets the prepared fragments retain their correct underside emissive UVs.
  context.fillStyle = "#000";
  for (const x of [0, 252]) for (const y of [0, 252]) context.fillRect(x, y, 4, 4);
  const lightTexture = track(new THREE.CanvasTexture(diffuser)); lightTexture.colorSpace = THREE.SRGBColorSpace;
  const lightMat = track(new THREE.MeshStandardMaterial({ color: 0xc5c1ae, emissive: 0xffedcf, emissiveMap: lightTexture, emissiveIntensity: 1.4, roughness: .78 }));
  lightMat.shadowSide = THREE.FrontSide;
  const lampFrame = material(0x8e8e83, .62, .15);
  const brokenDiffuser = material(0xc9c9b7, .78);
  const fixtures: THREE.Object3D[] = new Array(OFFICE_LIGHT_PANELS.length);
  const plainTiles: THREE.Mesh[] = [];
  const lampRails: { rail: THREE.Mesh; tile: THREE.Mesh }[] = [];
  const tileProxy = track(new THREE.MeshBasicMaterial({ visible: false }));
  // Every fluorescent panel replaces a ceiling tile. Its solid top remains the
  // roof enclosure; there is no opaque tile left underneath/behind its diffuser.
  for (let x = -5; x <= 5; x += 2) for (let z = -5; z <= 5; z += 2) {
    const width = Math.abs(x) === 5 ? 2.4 : 2, depth = Math.abs(z) === 5 ? 2.4 : 2;
    const px = x + (Math.abs(x) === 5 ? Math.sign(x) * .2 : 0);
    const pz = z + (Math.abs(z) === 5 ? Math.sign(z) * .2 : 0);
    const fixtureIndex = OFFICE_LIGHT_PANELS.findIndex(([fx, fz]) => fx === x && fz === z);
    let tile: THREE.Mesh;
    if (fixtureIndex !== -1) {
      const geometry = track(new THREE.BoxGeometry(width, .1, depth));
      const uv = geometry.getAttribute("uv"), index = geometry.index!;
      // Box face3 is the downward face. Only that face receives the diffuser.
      for (const group of geometry.groups) if (group.materialIndex !== 3) {
        for (let i = group.start; i < group.start + group.count; i++) uv.setXY(index.getX(i), .005, .005);
      }
      tile = new THREE.Mesh(geometry, lightMat); tile.position.set(px, OFFICE_CEILING_HEIGHT, pz);
      tile.castShadow = tile.receiveShadow = true; ceiling.add(tile);
      tile.name = `Fluorescent ${x},${z}`; fixtures[fixtureIndex] = tile;
      // The shallow rim is flush with the lower grid face and travels with its
      // tile's fragments. Front fixtures retain the exterior roof-cap overhang.
      for (const dz of [-1, 1]) lampRails.push({ tile, rail: box(width, .018, .035, lampFrame, 0, -.05, dz * (depth / 2 - .0175), tile) });
      for (const dx of [-1, 1]) lampRails.push({ tile, rail: box(.035, .018, depth - .07, lampFrame, dx * (width / 2 - .0175), -.05, 0, tile) });
    } else {
      tile = box(width, .1, depth, white, px, OFFICE_CEILING_HEIGHT, pz, ceiling);
      tile.name = `Ceiling ${x},${z}`;
    }
    const body = physics.addStaticBox(new THREE.Vector3(px, OFFICE_CEILING_HEIGHT, pz), new THREE.Vector3(width / 2, .05, depth / 2));
    const lit = fixtureIndex !== -1;
    const spillNest = x === 3 && z === -5 ? prepareCeilingNest(physics, body, resources) : undefined;
    // Both front lights remain in the starting view, even in portrait.
    const prize = spillNest ? "nest" : x === -3 && z === -5 ? "glasses" : x === 1 && z === -5 ? "plane" : null;
    const onOpen = prize ? () => {
      spillNest?.();
      onDrop(prize, new THREE.Vector3(px, OFFICE_CEILING_HEIGHT - .23, pz));
    } : undefined;
    physics.addFracturableMesh(tile, {
      kind: lit ? "metal" : "plaster", body, strength: 2, pieces: lit ? 4 : 6,
      suspendedTile: { brokenMaterial: lit ? brokenDiffuser : undefined, onOpen },
    });
    if (fixtureIndex === -1) {
      // The original tile remains pickable; its prepared fragments already
      // own the visible plaster material and take over when it breaks.
      plainTiles.push(tile); tile.material = tileProxy; tile.castShadow = false;
    }
  }
  const tiles = track(new THREE.InstancedMesh(boxGeometry, white, plainTiles.length));
  tiles.name = "Intact ceiling tiles"; tiles.castShadow = tiles.receiveShadow = true;
  const rails = track(new THREE.InstancedMesh(boxGeometry, lampFrame, lampRails.length));
  rails.name = "Intact fluorescent rims"; rails.castShadow = rails.receiveShadow = true;
  const railMatrix = new THREE.Matrix4();
  ceiling.add(tiles, rails);
  let lastCeilingRevision = -1;
  const updateCeiling = () => {
    if (physics.broken === lastCeilingRevision) return;
    lastCeilingRevision = physics.broken;
    let count = 0;
    for (const tile of plainTiles) if (tile.visible) tiles.setMatrixAt(count++, tile.matrix);
    tiles.count = count; tiles.instanceMatrix.needsUpdate = true;
    let railCount = 0;
    for (const { rail, tile } of lampRails) {
      // A fractured tile reparents each original rail to its own falling shard.
      const attached = rail.parent === tile;
      rail.material = attached ? tileProxy : lampFrame;
      rail.castShadow = !attached;
      if (attached && tile.visible) {
        rail.updateMatrix();
        rails.setMatrixAt(railCount++, railMatrix.multiplyMatrices(tile.matrix, rail.matrix));
      }
    }
    rails.count = railCount; rails.instanceMatrix.needsUpdate = true;
  };
  updateCeiling();
  const office = loadOfficeProps(scene, physics, resources, compact, jobs);
  const landscape = createLandscape(scene, resources, compact);
  return { ceiling, fixtures, computerMount, landscape, office, updateCeiling };
}

export function createStarGeometry() {
  const geometry = new THREE.ExtrudeGeometry(createJobStarShape(), {
    depth: .12, bevelEnabled: true, bevelSize: .035, bevelThickness: .035,
    bevelSegments: 2, curveSegments: 2, steps: 1,
  });
  geometry.translate(0, 0, -.06);
  return geometry;
}
