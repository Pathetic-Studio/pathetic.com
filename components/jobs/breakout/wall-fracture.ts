import * as THREE from "three";
import * as CANNON from "cannon-es";

export type WallPiece = {
  geometry: THREE.BufferGeometry;
  shape: CANNON.ConvexPolyhedron;
  center: THREE.Vector3;
  rotation: THREE.Quaternion;
  size: THREE.Vector3;
};
export type WallCell = WallPiece & { fragments: WallPiece[]; outline: THREE.Vector2[] };
type Random = () => number;

function clip(polygon: THREE.Vector2[], normal: THREE.Vector2, limit: number) {
  const result: THREE.Vector2[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    const da = normal.dot(a) - limit, db = normal.dot(b) - limit;
    if (da <= 1e-8) result.push(a);
    if ((da < 0) !== (db < 0)) result.push(a.clone().lerp(b, da / (da - db)));
  }
  return result;
}

function cells(boundary: THREE.Vector2[], seeds: THREE.Vector2[]) {
  return seeds.map((seed, index) => {
    let polygon = boundary;
    for (let i = 0; i < seeds.length && polygon.length; i++) {
      if (i === index) continue;
      const normal = seeds[i].clone().sub(seed);
      polygon = clip(polygon, normal, normal.dot(seeds[i].clone().add(seed)) * .5);
    }
    return polygon;
  }).filter(polygon => polygon.length >= 3);
}

function prism(polygon: THREE.Vector2[], side: number, half: number, thickness: number): WallPiece {
  const centre = polygon.reduce((p, v) => p.add(v), new THREE.Vector2()).divideScalar(polygon.length);
  const points = polygon.map(p => p.clone().sub(centre));
  const n = points.length, vertices: CANNON.Vec3[] = [];
  for (const z of [-thickness / 2, thickness / 2]) for (const p of points) vertices.push(new CANNON.Vec3(p.x, p.y, z));
  const faces: number[][] = [Array.from({ length: n }, (_, i) => n - 1 - i), Array.from({ length: n }, (_, i) => n + i)];
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; faces.push([i, j, j + n, i + n]); }
  const positions: number[] = [], colors: number[] = [];
  faces.forEach((face, faceIndex) => {
    for (let i = 1; i + 1 < face.length; i++) for (const index of [face[0], face[i], face[i + 1]]) {
      const v = vertices[index]; positions.push(v.x, v.y, v.z);
      colors.push(...(faceIndex < 2 ? [1, 1, 1] : [.72, .69, .62]));
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals(); geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  const rotation = new THREE.Quaternion();
  const center = new THREE.Vector3(centre.x, centre.y, side === 0 ? -half : half);
  if (side >= 2) { rotation.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2); center.set(side === 2 ? -half : half, centre.y, -centre.x); }
  return { geometry, shape: new CANNON.ConvexPolyhedron({ vertices, faces }), center, rotation, size: geometry.boundingBox!.getSize(new THREE.Vector3()) };
}

/** A chipped plaster flake, shared by the bounded rear-wall crumble batch. */
export function createWallChipGeometry() {
  return prism([
    new THREE.Vector2(-.92, -.48), new THREE.Vector2(.12, -.9),
    new THREE.Vector2(.94, -.12), new THREE.Vector2(.51, .72), new THREE.Vector2(-.38, .86),
  ], 0, 0, .24).geometry;
}

/** Voronoi cells span a complete wall; no rectangular tile boundary survives impact. */
export function createWallCells(side: number, half: number, height: number, thickness: number): WallCell[] {
  let state = 8237 + side * 104729;
  const random: Random = () => { state = (Math.imul(state, 1664525) + 1013904223) | 0; return (state >>> 0) / 4294967296; };
  const boundary = [new THREE.Vector2(-half, 0), new THREE.Vector2(half, 0), new THREE.Vector2(half, height), new THREE.Vector2(-half, height)];
  const seeds: THREE.Vector2[] = [];
  // Best-candidate scattering avoids both grid-aligned seams and tiny sliver cells.
  for (let i = 0; i < (side === 0 ? 56 : 44); i++) {
    let best = new THREE.Vector2(), spacing = -1;
    for (let trial = 0; trial < 10; trial++) {
      const candidate = new THREE.Vector2(-half + random() * half * 2, random() * height);
      const distance = seeds.length ? Math.min(...seeds.map(seed => candidate.distanceToSquared(seed))) : 1;
      if (distance > spacing) { spacing = distance; best = candidate; }
    }
    seeds.push(best);
  }
  return cells(boundary, seeds).map(polygon => {
    const cell = prism(polygon, side, half, thickness);
    const centre = polygon.reduce((p, v) => p.add(v), new THREE.Vector2()).divideScalar(polygon.length);
    const fragmentSeeds: THREE.Vector2[] = [];
    // An uneven radial split gives several differently sized plaster shards.
    const count = side === 0 ? 5 : 4;
    for (let i = 0; i < count; i++) {
      const a = i * polygon.length / count, edge = Math.floor(a);
      const rim = polygon[edge].clone().lerp(polygon[(edge + 1) % polygon.length], a - edge);
      fragmentSeeds.push(centre.clone().lerp(rim, .3 + random() * .35));
    }
    if (side === 0) fragmentSeeds.push(fragmentSeeds[0].clone().lerp(polygon[0], .82));
    const fragments = cells(polygon, fragmentSeeds).map(piece => prism(piece, side, half, thickness));
    return { ...cell, fragments, outline: polygon };
  });
}
