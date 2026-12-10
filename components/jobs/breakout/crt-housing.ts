import * as THREE from "three";

export type CrtWall = "stand" | "rear" | "left" | "right" | "bottom" | "top";

/** The asset supplies the outside of the moulding. Weld the extrusion direction
 * at UV and shading seams so adjoining panels meet on the inside as well. */
function mouldedPlastic(source: THREE.BufferGeometry, thickness: number) {
  const position = source.getAttribute("position"), normal = source.getAttribute("normal");
  const outside = Array.from({ length: position.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(position, i));
  const normals = outside.map((_, i) => new THREE.Vector3().fromBufferAttribute(normal, i));
  const corners = new Map<string, { id: number; outward: THREE.Vector3 }>();
  const welds = outside.map((point, i) => {
    const key = point.toArray().map(v => Math.round(v * 1e5)).join(",");
    let corner = corners.get(key);
    if (!corner) {
      corner = { id: corners.size, outward: new THREE.Vector3() };
      corners.set(key, corner);
    }
    corner.outward.add(normals[i]);
    return corner;
  });
  for (const corner of corners.values()) corner.outward.normalize();
  const inside = outside.map((point, i) => point.clone().addScaledVector(welds[i].outward, -thickness));

  return (indices: number[]) => {
    const points: number[] = [], shading: number[] = [], colors: number[] = [];
    const borders = new Map<string, [number, number]>();
    const vertex = (p: THREE.Vector3, n: THREE.Vector3, tint: number, direction = 1) => {
      points.push(p.x, p.y, p.z);
      shading.push(n.x * direction, n.y * direction, n.z * direction);
      colors.push(tint, tint, tint);
    };
    for (let i = 0; i < indices.length; i += 3) {
      for (let j = 0; j < 3; j++) {
        const a = indices[i + j], b = indices[i + (j + 1) % 3];
        vertex(outside[a], normals[a], 1);
        const u = welds[a].id, v = welds[b].id;
        const key = u < v ? u + "," + v : v + "," + u;
        if (!borders.delete(key)) borders.set(key, [a, b]);
      }
      for (let j = 2; j >= 0; j--) {
        const k = indices[i + j];
        vertex(inside[k], normals[k], .62, -1);
      }
    }
    // Connect only the exposed perimeter. This closes the aperture lip on the
    // whole CRT and leaves a narrow, pale fracture edge on each detached wall.
    const along = new THREE.Vector3(), edgeNormal = new THREE.Vector3();
    for (const [a, b] of borders.values()) {
      along.subVectors(outside[b], outside[a]);
      edgeNormal.subVectors(inside[a], outside[a]).cross(along).normalize();
      for (const p of [outside[b], outside[a], inside[a], inside[a], inside[b], outside[b]]) {
        vertex(p, edgeNormal, .91);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(shading, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    return geometry;
  };
}

/** Separate the CRT's moulded walls along the bezel, sides, rear and stand. */
export function cutCrtHousing(mesh: THREE.Mesh, toBody: THREE.Matrix4, opening: THREE.Box3) {
  const source = mesh.geometry.clone().applyMatrix4(toBody);
  source.computeBoundingBox();
  const housing = source.boundingBox!;
  const positions = source.getAttribute("position");
  const makeShell = mouldedPlastic(source, .005);
  const material = mesh.material as THREE.MeshStandardMaterial;
  material.vertexColors = true;
  material.side = THREE.FrontSide;

  const panels = new Map<CrtWall, { indices: number[]; bands: Map<number, THREE.Box3> }>();
  const aperture = opening.getSize(new THREE.Vector3()), middle = opening.getCenter(new THREE.Vector3());
  const rear = housing.min.z + (housing.max.z - housing.min.z) * .10;
  const cuts = [(housing.min.z + housing.max.z) / 2, opening.min.z - .04];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), centroid = new THREE.Vector3();
  const crossing = new THREE.Vector3();
  const index = source.index;
  for (let i = 0; i < (index?.count ?? positions.count); i += 3) {
    const ia = index ? index.getX(i) : i, ib = index ? index.getX(i + 1) : i + 1, ic = index ? index.getX(i + 2) : i + 2;
    a.fromBufferAttribute(positions, ia); b.fromBufferAttribute(positions, ib); c.fromBufferAttribute(positions, ic);
    centroid.copy(a).add(b).add(c).divideScalar(3);
    const x = (centroid.x - middle.x) / aperture.x, y = (centroid.y - middle.y) / aperture.y;
    let wall: CrtWall;
    if (centroid.y < opening.min.y - aperture.y * .12) wall = "stand";
    else if (Math.max(a.z, b.z, c.z) < rear) wall = "rear";
    else if (Math.abs(x) > Math.abs(y)) wall = x < 0 ? "left" : "right";
    else wall = y < 0 ? "bottom" : "top";
    let panel = panels.get(wall);
    if (!panel) { panel = { indices: [], bands: new Map() }; panels.set(wall, panel); }
    panel.indices.push(ia, ib, ic);
    const bands = panel.bands;
    const include = (band: number, point: THREE.Vector3) => {
      let box = bands.get(band);
      if (!box) { box = new THREE.Box3(); bands.set(band, box); }
      box.expandByPoint(point);
    };
    const triangle = [a, b, c];
    if (wall === "rear" || wall === "stand") {
      for (const point of triangle) include(0, point);
      continue;
    }
    // Clip contact bounds at each depth change. A sloping triangle can run
    // from the lip to the back and must not fill the cavity between them.
    for (let j = 0; j < 3; j++) {
      const start = triangle[j], end = triangle[(j + 1) % 3];
      include(Number(start.z > cuts[0]) + Number(start.z > cuts[1]), start);
      for (let k = 0; k < cuts.length; k++) {
        const z = cuts[k];
        if ((start.z > z) === (end.z > z)) continue;
        crossing.lerpVectors(start, end, (z - start.z) / (end.z - start.z));
        include(k, crossing); include(k + 1, crossing);
      }
    }
  }
  const intact = makeShell(Array.from(panels.values()).flatMap(panel => panel.indices));
  mesh.geometry.copy(intact.applyMatrix4(toBody.clone().invert()));
  intact.dispose();
  const pieces = Array.from(panels, ([wall, { indices, bands }]) => {
    const geometry = makeShell(indices);
    geometry.computeBoundingBox();
    const center = geometry.boundingBox!.getCenter(new THREE.Vector3());
    geometry.translate(-center.x, -center.y, -center.z);
    const walls: THREE.Box3[] = [];
    for (const [band, bounds] of bands) {
      bounds.expandByScalar(.006);
      if (band === 2) {
        // The four bezel strips seat around the curved pane. Their corner
        // triangles must not kick the cabinet backwards as the glass comes out.
        if (wall === "left") bounds.max.x = Math.min(bounds.max.x, opening.min.x - .002);
        if (wall === "right") bounds.min.x = Math.max(bounds.min.x, opening.max.x + .002);
        if (wall === "bottom") bounds.max.y = Math.min(bounds.max.y, opening.min.y - .002);
        if (wall === "top") bounds.min.y = Math.max(bounds.min.y, opening.max.y + .002);
      }
      if (wall === "rear") bounds.min.z -= .032; // Clearance for the proud trim on the cubicle partition.
      if (!bounds.isEmpty()) walls.push(bounds);
    }
    return { wall, geometry, center, walls };
  });
  source.dispose();
  return pieces;
}
