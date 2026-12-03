import * as THREE from "three";
import * as CANNON from "cannon-es";
import { ConvexGeometry } from "three/examples/jsm/geometries/ConvexGeometry.js";

type Vertex = { p: THREE.Vector3; n: THREE.Vector3; uv: THREE.Vector2 };
export type FracturePiece = { geometry: THREE.BufferGeometry; hull: THREE.BufferGeometry; shape: CANNON.ConvexPolyhedron; center: THREE.Vector3; size: THREE.Vector3 };

/** Keep the same convex hull, but remove triangulation-only SAT axes. */
function collisionShape(vertices: CANNON.Vec3[], triangles: number[][]) {
  const scale = Math.max(1, ...vertices.map(vertex => vertex.length()));
  const planeTolerance = scale * 1e-7;
  const groups: { normal: CANNON.Vec3; offset: number; faces: number[][] }[] = [];
  for (const face of triangles) {
    const a = vertices[face[0]], b = vertices[face[1]], c = vertices[face[2]];
    const normal = b.vsub(a).cross(c.vsub(a)); normal.normalize();
    const group = groups.find(group => group.normal.dot(normal) > 1 - 1e-10
      && face.every(index => Math.abs(group.normal.dot(vertices[index]) - group.offset) <= planeTolerance));
    if (group) group.faces.push(face);
    else groups.push({ normal, offset: normal.dot(a), faces: [face] });
  }
  const faces: number[][] = [];
  for (const group of groups) {
    if (group.faces.length === 1) { faces.push(group.faces[0]); continue; }
    // Every interior diagonal appears twice in opposite directions. The
    // remaining directed edges preserve the original outward winding.
    const edges = new Map<string, [number, number]>();
    for (const face of group.faces) for (let i = 0; i < face.length; i++) {
      const a = face[i], b = face[(i + 1) % face.length], reverse = `${b},${a}`;
      if (edges.has(reverse)) edges.delete(reverse); else edges.set(`${a},${b}`, [a, b]);
    }
    const next = new Map<number, number>();
    for (const [a, b] of edges.values()) next.set(a, b);
    const first = edges.values().next().value?.[0], polygon: number[] = [];
    let current = first;
    while (current !== undefined && !polygon.includes(current) && polygon.length <= edges.size) {
      polygon.push(current); current = next.get(current);
    }
    // Keep the existing triangles if coplanar numerical fragments do not
    // form one manifold polygon; never guess an edge or change the hull.
    if (first !== undefined && current === first && polygon.length === edges.size && next.size === edges.size && polygon.length >= 3) faces.push(polygon);
    else faces.push(...group.faces);
  }
  const axes: CANNON.Vec3[] = [];
  for (const group of groups) if (!axes.some(axis => Math.abs(axis.dot(group.normal)) > 1 - 1e-10)) axes.push(group.normal.clone());
  // Keep Cannon's established triangle contact clipping unchanged. The
  // coplanar boundaries above only remove redundant separating axes.
  const shape = new CANNON.ConvexPolyhedron({ vertices, faces: triangles, axes });
  // SAT treats an edge and its reverse as the same axis. Cannon's edge
  // collector retains both; keep one representative of each direction.
  const edges: CANNON.Vec3[] = [];
  for (const face of faces) for (let i = 0; i < face.length; i++) {
    const edge = vertices[face[i]].vsub(vertices[face[(i + 1) % face.length]]); edge.normalize();
    if (!edges.some(other => Math.abs(other.dot(edge)) > 1 - 1e-10)) edges.push(edge);
  }
  shape.uniqueEdges = edges;
  return shape;
}

/** Clip the real mesh into irregular cells, preserving its silhouette and UVs. */
export function fractureGeometry(mesh: THREE.Mesh, requested = 9, simplifyCollider = false): FracturePiece[] {
  mesh.updateWorldMatrix(true, false);
  const source = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
  source.computeBoundingBox();
  const box = source.boundingBox!, size = box.getSize(new THREE.Vector3());
  const axes = ([...(["x", "y", "z"] as const)]).sort((a, b) => size[b] - size[a]);
  const [u, v, depth] = axes;
  const cols = Math.max(2, Math.round(Math.sqrt(requested * size[u] / Math.max(.01, size[v]))));
  const rows = Math.max(1, Math.round(requested / cols));
  let seed = 17 + Math.round(size.x * 937 + size.y * 2389 + size.z * 331);
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return (seed >>> 0) / 4294967296; };
  const seeds: THREE.Vector2[] = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) seeds.push(new THREE.Vector2(box.min[u] + (x + .25 + random() * .5) / cols * size[u], box.min[v] + (y + .25 + random() * .5) / rows * size[v]));
  const positions = source.getAttribute("position"), normals = source.getAttribute("normal"), uv = source.getAttribute("uv"), index = source.index;
  const triangles: Vertex[][] = [];
  for (let i = 0; i < (index?.count ?? positions.count); i += 3) {
    triangles.push([0, 1, 2].map(j => {
      const k = index ? index.getX(i + j) : i + j;
      return { p: new THREE.Vector3().fromBufferAttribute(positions, k), n: normals ? new THREE.Vector3().fromBufferAttribute(normals, k) : new THREE.Vector3(0, 1, 0), uv: uv ? new THREE.Vector2(uv.getX(k), uv.getY(k)) : new THREE.Vector2() };
    }));
  }
  const triangleBounds = triangles.map(triangle => ({ minU: Math.min(...triangle.map(v => v.p[u])), maxU: Math.max(...triangle.map(v => v.p[u])), minV: Math.min(...triangle.map(vertex => vertex.p[v])), maxV: Math.max(...triangle.map(vertex => vertex.p[v])) }));
  const pieces: FracturePiece[] = [];
  for (let cell = 0; cell < seeds.length; cell++) {
    const planes = seeds.flatMap((other, j) => {
      if (j === cell) return [];
      const a = seeds[cell], normal = other.clone().sub(a).normalize();
      return [{ normal, limit: normal.dot(other.clone().add(a).multiplyScalar(.5)) }];
    });
    let polygon2d = [new THREE.Vector2(box.min[u], box.min[v]), new THREE.Vector2(box.max[u], box.min[v]), new THREE.Vector2(box.max[u], box.max[v]), new THREE.Vector2(box.min[u], box.max[v])];
    for (const plane of planes) {
      const next: THREE.Vector2[] = [];
      for (let i = 0; i < polygon2d.length; i++) {
        const a = polygon2d[i], b = polygon2d[(i + 1) % polygon2d.length], da = plane.normal.dot(a) - plane.limit, db = plane.normal.dot(b) - plane.limit;
        if (da <= 1e-6) next.push(a);
        if ((da < 0) !== (db < 0)) next.push(a.clone().lerp(b, da / (da - db)));
      }
      polygon2d = next;
    }
    const cellBounds = new THREE.Box2().setFromPoints(polygon2d);
    const clipped: Vertex[] = [];
    for (let triangleIndex = 0; triangleIndex < triangles.length; triangleIndex++) {
      const triangle = triangles[triangleIndex], tb = triangleBounds[triangleIndex];
      if (tb.maxU < cellBounds.min.x || tb.minU > cellBounds.max.x || tb.maxV < cellBounds.min.y || tb.minV > cellBounds.max.y) continue;
      let polygon = triangle;
      for (const plane of planes) {
        const output: Vertex[] = [];
        for (let i = 0; i < polygon.length; i++) {
          const a = polygon[i], b = polygon[(i + 1) % polygon.length];
          const da = plane.normal.x * a.p[u] + plane.normal.y * a.p[v] - plane.limit;
          const db = plane.normal.x * b.p[u] + plane.normal.y * b.p[v] - plane.limit;
          if (da <= 1e-6) output.push(a);
          if ((da < 0) !== (db < 0)) { const t = da / (da - db); output.push({ p: a.p.clone().lerp(b.p, t), n: a.n.clone().lerp(b.n, t).normalize(), uv: a.uv.clone().lerp(b.uv, t) }); }
        }
        polygon = output; if (polygon.length < 3) break;
      }
      for (let i = 1; i + 1 < polygon.length; i++) clipped.push(polygon[0], polygon[i], polygon[i + 1]);
    }
    if (!clipped.length) continue;
    const bounds = new THREE.Box3().setFromPoints(clipped.map(vertex => vertex.p));
    const center = clipped.reduce((sum, vertex) => sum.add(vertex.p), new THREE.Vector3()).divideScalar(clipped.length), span = bounds.getSize(new THREE.Vector3());
    const unique = new Map<string, THREE.Vector3>();
    for (const { p } of clipped) {
      const local = p.clone().sub(center), key = `${local.x.toFixed(4)},${local.y.toFixed(4)},${local.z.toFixed(4)}`;
      if (!unique.has(key)) unique.set(key, local);
    }
    const points = [...unique.values()];
    if (span[depth] < .008) {
      for (const p of [...points]) { p[depth] -= .015; const back = p.clone(); back[depth] += .03; points.push(back); }
    }
    if (points.length < 4) continue;
    const hull = new ConvexGeometry(points);
    const collisionPoints = new Map<string, THREE.Vector3>();
    for (const point of points) {
      const p = point.clone().multiplyScalar(500).round().divideScalar(500);
      collisionPoints.set(`${p.x},${p.y},${p.z}`, p);
    }
    let collisionVertices = [...collisionPoints.values()];
    if (simplifyCollider && collisionVertices.length > 14) {
      // Keep the six extremities and eight diagonal supports of a curved CRT
      // shard. The detailed visible glass never enters the contact solver.
      const supports = new Set<THREE.Vector3>();
      for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) {
        const axes = Math.abs(x) + Math.abs(y) + Math.abs(z);
        if (axes !== 1 && axes !== 3) continue;
        const axis = new THREE.Vector3(x, y, z);
        supports.add(collisionVertices.reduce((a, b) => a.dot(axis) >= b.dot(axis) ? a : b));
      }
      if (supports.size >= 4) collisionVertices = [...supports];
    }
    const collisionHull = new ConvexGeometry(collisionVertices);
    const hp = collisionHull.getAttribute("position"), vertices: CANNON.Vec3[] = [], faces: number[][] = [], lookup = new Map<string, number>();
    for (let i = 0; i < hp.count; i += 3) {
      const face: number[] = [];
      for (let j = 0; j < 3; j++) {
        const x = hp.getX(i + j), y = hp.getY(i + j), z = hp.getZ(i + j), key = `${x},${y},${z}`;
        if (!lookup.has(key)) { lookup.set(key, vertices.length); vertices.push(new CANNON.Vec3(x, y, z)); }
        face.push(lookup.get(key)!);
      }
      if (new Set(face).size === 3) {
        const a = vertices[face[0]], b = vertices[face[1]], c = vertices[face[2]];
        const normal = b.vsub(a).cross(c.vsub(a));
        if (normal.lengthSquared() > 1e-16) { if (normal.dot(a) < 0) face.reverse(); faces.push(face); }
      }
    }
    collisionHull.dispose();
    const p: number[] = [], n: number[] = [], t: number[] = [];
    for (const vertex of clipped) { p.push(vertex.p.x - center.x, vertex.p.y - center.y, vertex.p.z - center.z); n.push(vertex.n.x, vertex.n.y, vertex.n.z); t.push(vertex.uv.x, vertex.uv.y); }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); geometry.setAttribute("normal", new THREE.Float32BufferAttribute(n, 3)); geometry.setAttribute("uv", new THREE.Float32BufferAttribute(t, 2));
    pieces.push({ geometry, hull, shape: collisionShape(vertices, faces), center, size: span });
  }
  source.dispose();
  return pieces;
}
