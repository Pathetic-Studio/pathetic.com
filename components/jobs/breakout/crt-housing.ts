import * as THREE from "three";

/** Separate the CRT's moulded walls along the bezel, sides, rear and stand. */
export function cutCrtHousing(mesh: THREE.Mesh, toBody: THREE.Matrix4, opening: THREE.Box3) {
  const source = mesh.geometry.clone().applyMatrix4(toBody);
  source.computeBoundingBox();
  const housing = source.boundingBox!;
  const positions = source.getAttribute("position");
  const depth = Array.from({ length: positions.count }, (_, i) =>
    THREE.MathUtils.inverseLerp(housing.min.z, housing.max.z, positions.getZ(i)));
  const attribute = new THREE.Float32BufferAttribute(depth, 1);
  mesh.geometry.setAttribute("cavityDepth", attribute);
  source.setAttribute("cavityDepth", attribute);
  // The two sides share one surface. Light reaching the inside falls off
  // from the lip to the rear of the cabinet, including after a wall detaches.
  const material = mesh.material as THREE.MeshStandardMaterial;
  material.side = THREE.DoubleSide;
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float cavityDepth; varying float vCavityDepth;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvCavityDepth = cavityDepth;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vCavityDepth;")
      .replace("#include <color_fragment>", "#include <color_fragment>\nif (!gl_FrontFacing) diffuseColor.rgb *= mix(.085, .42, vCavityDepth * vCavityDepth);");
  };
  material.customProgramCacheKey = () => "crt-hollow-plastic";

  const panels = new Map<string, { indices: number[]; bands: Map<number, THREE.Box3> }>();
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
    let wall: string;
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
  const pieces = Array.from(panels, ([wall, { indices, bands }]) => {
    source.setIndex(indices);
    const geometry = source.toNonIndexed();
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
    return { geometry, center, walls };
  });
  source.dispose();
  return pieces;
}
