import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'jobs-physics-'));
const failures = [];
const originalError = console.error;
const originalRandom = Math.random;
// Repeat the same fracture impulses so collision regressions are reproducible.
let impulseSeed = 0x5eeda11;
Math.random = () => { impulseSeed = (Math.imul(1664525, impulseSeed) + 1013904223) >>> 0; return impulseSeed / 4294967296; };
console.error = (...args) => failures.push(args.join(' '));
const start = performance.now();
try {
  await fs.symlink(path.join(root, 'node_modules'), path.join(temporary, 'node_modules'), 'dir');
  for (const name of ['fracture-geometry', 'wall-fracture', 'office-finish', 'destruction', 'weapon-options', 'star-beam', 'office-files', 'office-props', 'stereo-waves', 'copier-print-run', 'paper-plane', 'printer-pizza', 'equipment-parts', 'stereo-model', 'office-equipment', 'ceiling-nest', 'crt-housing', 'crt-contents', 'crt-core', 'workshop-tube', 'workshop-rat-eyes', 'workshop-rat', 'workshop-electricity', 'workshop-light', 'workshop-chassis', 'workshop-circuit-board', 'workshop-terminal', 'monitor-workshop', 'office-monitor', '../office-visuals']) {
    const source = await fs.readFile(path.join(root, 'components/jobs/breakout', `${name}.ts`), 'utf8');
    const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText.replace(/from "\.\/([^"]+)"/g, 'from "./$1.mjs"');
    await fs.writeFile(path.join(temporary, `${path.basename(name)}.mjs`), output.replace('from "../office-visuals"', 'from "./office-visuals.mjs"'));
  }
  const { OfficeDestruction } = await import(pathToFileURL(path.join(temporary, 'destruction.mjs')));
  const { loadOfficeProps } = await import(pathToFileURL(path.join(temporary, 'office-props.mjs')));
  const impacts = {
    listening: true, hits: 0, material: null, isBreak: false, drops: [], pours: [], tick: 0,
    strike(material, _point, _power, isBreak) { this.hits++; this.material = material; this.isBreak = isBreak; },
    rubble(point, strength) { this.pours.push({ at: this.tick, point: point.clone(), strength }); },
    land(material, point, speed, mass, carpet, support) {
      if (this.recordDrops) this.drops.push({ material, x: point.x, y: point.y, speed, mass, carpet, support });
    },
  };
  const scene = new THREE.Scene(), physics = new OfficeDestruction(scene, 80, impacts), resources = [];
  for (const [index, panel] of physics.panels.entries()) {
    for (const shape of [panel.body.shapes[0], ...panel.fragments.map(piece => piece.shape)]) {
      const reference = new CANNON.ConvexPolyhedron({ vertices: shape.vertices, faces: shape.faces });
      assert(shape.uniqueAxes.length < reference.faceNormals.length && shape.uniqueEdges.length < reference.uniqueEdges.length, 'Wall prisms should discard only duplicate SAT directions');
      assert(shape.vertices === reference.vertices && shape.faces === reference.faces, 'Wall contact geometry must remain unchanged');
      if (index % 20 === 0) for (const distance of [.25, 1.2]) {
        const qa = new CANNON.Quaternion(), qb = new CANNON.Quaternion(); qb.setFromEuler(.17, .43, -.29);
        const pa = new CANNON.Vec3(), pb = new CANNON.Vec3(distance, .1, .05);
        assert.equal(shape.findSeparatingAxis(shape, pa, qa, pb, qb, new CANNON.Vec3()), reference.findSeparatingAxis(reference, pa, qa, pb, qb, new CANNON.Vec3()), 'Wall SAT must match its unoptimized hull at rotated poses');
      }
    }
  }
  const jobs = [{title:"Creative Producer"}, {title:"Account Director"}];
  const { layout, updateDecorations, files } = loadOfficeProps(scene, physics, resources, false, jobs);
  const decorationBatch = scene.getObjectByName('Office metal details');
  const decorationProxies = [];
  layout.desk.traverse(object => {
    if (object instanceof THREE.Mesh && object.material.name === 'Office detail collision proxy') decorationProxies.push(object);
  });
  assert(decorationBatch instanceof THREE.InstancedMesh && decorationProxies.length >= 30);
  assert(decorationBatch.castShadow && decorationBatch.receiveShadow, 'Batched decorations must preserve lighting and shadows');
  const checkDecorations = () => {
    updateDecorations();
    const expected = decorationProxies.filter(object => {
      let parent = object;
      while (parent && parent !== scene) { if (!parent.visible) return false; parent = parent.parent; }
      return parent === scene;
    });
    assert.equal(decorationBatch.count, expected.length, 'Only visible, attached decorations may render');
    for (const [index, object] of expected.entries()) {
      const matrix = new THREE.Matrix4(); decorationBatch.getMatrixAt(index, matrix);
      const rendered = new THREE.Box3().setFromBufferAttribute(decorationBatch.geometry.getAttribute('position')).applyMatrix4(matrix);
      const original = new THREE.Box3().setFromObject(object);
      assert(rendered.min.distanceTo(original.min) < 1e-5 && rendered.max.distanceTo(original.max) < 1e-5, 'Every batched rail/handle must retain its exact visible world geometry');
    }
    const version = decorationBatch.instanceMatrix.version;
    updateDecorations();
    assert.equal(decorationBatch.instanceMatrix.version, version, 'Unchanged decoration transforms must not upload instance buffers again');
  };
  checkDecorations();
  const smallBatches = ['Office small objects', 'Office round details'].map(name => scene.getObjectByName(name)), smallProxies = [];
  scene.traverse(object => { if (object instanceof THREE.Mesh && object.material.name === 'Office object collision proxy') smallProxies.push(object); });
  assert(smallBatches.every(batch => batch instanceof THREE.InstancedMesh), 'All small office details must share just the box and round instance batches');
  assert(smallProxies.every(object => smallBatches.some(batch => object.geometry === batch.geometry)), 'Small office objects must reuse the two shared geometries');
  const detailTriangles = smallBatches.reduce((sum, batch) => sum + batch.count * batch.geometry.index.count / 3, 0);
  assert(detailTriangles < 2200, 'Paper edges, binder covers and round eyelets must retain a small geometry budget');
  assert.equal(physics.props.length, 5+jobs.length, 'The clipped stack, phone, three binders and each job folder have their own body');
  for (const job of jobs) assert(scene.getObjectByName(job.title+" folder"));
  assert(physics.props.every(prop => prop.body.shapes.length === 1 && prop.body.sleepState === CANNON.Body.SLEEPING), 'Extra desk props must use simple sleeping box colliders');
  const phone = scene.getObjectByName('Office desk phone'), phoneMeshes = [];
  phone.traverse(object => { if (object instanceof THREE.Mesh) phoneMeshes.push(object); });
  assert(phoneMeshes.length <= 3 && phone.getObjectByName('Cracked Network screen'), 'The iPhone uses a thin rail, bezel and the real cracked Network screen');
  const phoneTriangles = phoneMeshes.reduce((n, mesh) => n + (mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position').count) / 3, 0);
  assert(phoneTriangles < 900);
  for (const mesh of phoneMeshes) assert([mesh.geometry,mesh.material].every(resource => resources.includes(resource)));
  assert(resources.includes(phone.getObjectByName('Cracked Network screen').material.map));
  const printBatch = scene.getObjectByName('Office project prints');
  assert(printBatch.isInstancedMesh && printBatch.count >= 10, 'The photographs, project notes and job files share a single draw');
  assert.equal(physics.wallSides.filter(side => side.body.world).length, 4);
  assert(physics.panels.every(p => !p.body.world), 'Intact wall cells are excluded from the broadphase');
  for (const prop of physics.props) {
    prop.object.updateWorldMatrix(true, true);
    const inverse = prop.object.matrixWorld.clone().invert(), bounds = new THREE.Box3();
    prop.object.traverse(object => {
      if (object instanceof THREE.Mesh) {
        const local = inverse.clone().multiply(object.matrixWorld);
        bounds.union(new THREE.Box3().setFromBufferAttribute(object.geometry.getAttribute('position')).applyMatrix4(local));
      }
    });
    assert(['x', 'y', 'z'].every(axis => bounds.min[axis] >= -prop.half[axis] - .001 && bounds.max[axis] <= prop.half[axis] + .001), 'Detailed covers, sheets and keys must stay within the existing safe collider footprint');
  }
  const checkSmallObjects = () => {
    updateDecorations();
    const visible = smallProxies.filter(object => {
      let parent = object;
      while (parent && parent !== scene) { if (!parent.visible) return false; parent = parent.parent; }
      return parent === scene;
    });
    for (const smallBatch of smallBatches) {
      const expected = visible.filter(object => object.geometry === smallBatch.geometry).map(object => new THREE.Box3().setFromBufferAttribute(object.geometry.getAttribute('position')).applyMatrix4(object.matrixWorld));
      assert.equal(smallBatch.count, expected.length, 'Small-object batches must follow fracture visibility and reset');
      for (let i = 0; i < smallBatch.count; i++) {
        const matrix = new THREE.Matrix4(); smallBatch.getMatrixAt(i, matrix);
        const rendered = new THREE.Box3().setFromBufferAttribute(smallBatch.geometry.getAttribute('position')).applyMatrix4(matrix);
        assert(expected.some(bounds => rendered.min.distanceTo(bounds.min) < 1e-5 && rendered.max.distanceTo(bounds.max) < 1e-5), 'Batched props must match their real hit geometry');
      }
    }
    const versions = smallBatches.map(batch => [batch.instanceMatrix.version, batch.instanceColor.version]);
    updateDecorations();
    for (const [index, batch] of smallBatches.entries()) {
      assert.equal(batch.instanceMatrix.version, versions[index][0], 'Idle small objects must not upload transforms');
      assert.equal(batch.instanceColor.version, versions[index][1], 'Idle small objects must not upload colors');
    }
  };
  checkSmallObjects();
  for (const object of decorationProxies) {
    const center = new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3());
    const normal = new THREE.Vector3(0, 0, 1).transformDirection(object.matrixWorld);
    const ray = new THREE.Raycaster(center.clone().addScaledVector(normal, 1), normal.negate());
    assert(ray.intersectObject(object, false).length > 0, 'Invisible render proxies must retain their original raycast geometry');
  }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(2, .1, 2), new THREE.MeshStandardMaterial());
  roof.name = 'Visibility test ceiling'; roof.position.set(3, 4.85, 1); scene.add(roof);
  resources.push(roof.geometry, roof.material);
  physics.addFracturableMesh(roof, {
    kind: 'plaster', strength: 2, pieces: 2,
    body: physics.addStaticBox(roof.position, new THREE.Vector3(1, .05, 1)),
  });
  const fixture = new THREE.Mesh(new THREE.BoxGeometry(2, .1, 2), roof.material);
  fixture.name = 'Visibility test fluorescent'; fixture.position.set(-3, 4.85, 1); scene.add(fixture);
  resources.push(fixture.geometry);
  physics.addFracturableMesh(fixture, {
    kind: 'metal', strength: 2, pieces: 2,
    body: physics.addStaticBox(fixture.position, new THREE.Vector3(1, .05, 1)),
  });
  scene.updateMatrixWorld(true);
  const prepared = [...new Set(physics.targets.flatMap(object => object.userData.fracturable?.chunks ?? []))];
  assert(prepared.length > 0);
  let triangleFaces = 0, polygonFaces = 0, faceAxes = 0, oldEdgeAxes = 0, newEdgeAxes = 0;
  const volume = shape => shape.faces.reduce((sum, face) => {
    const a = shape.vertices[face[0]];
    for (let i = 1; i + 1 < face.length; i++) sum += a.dot(shape.vertices[face[i]].cross(shape.vertices[face[i + 1]])) / 6;
    return sum;
  }, 0);
  for (const [pieceIndex, chunk] of prepared.entries()) {
    const shape = chunk.piece.shape;
    const vertices = shape.vertices.map(vertex => new THREE.Vector3(vertex.x, vertex.y, vertex.z));
    const hull = new ConvexGeometry(vertices), positions = hull.getAttribute('position');
    const indices = new Map(shape.vertices.map((vertex, index) => [`${vertex.x},${vertex.y},${vertex.z}`, index]));
    const triangles = [];
    for (let i = 0; i < positions.count; i += 3) triangles.push([0, 1, 2].map(j => indices.get(`${positions.getX(i + j)},${positions.getY(i + j)},${positions.getZ(i + j)}`)));
    assert(triangles.every(face => face.every(index => index !== undefined)), 'Optimizing faces must preserve every hull vertex');
    const reference = new CANNON.ConvexPolyhedron({ vertices: shape.vertices, faces: triangles });
    assert(Math.abs(volume(shape) - volume(reference)) < Math.max(1e-8, Math.abs(volume(reference)) * 1e-6), 'Merged hull volume must equal its triangulated hull');
    hull.computeBoundingBox();
    const bounds = new THREE.Box3().setFromPoints(vertices);
    assert(bounds.min.distanceTo(hull.boundingBox.min) < 1e-7 && bounds.max.distanceTo(hull.boundingBox.max) < 1e-7, 'Merged hull bounds must remain exact');
    const edges = new Map();
    for (const face of shape.faces) for (let i = 0; i < face.length; i++) {
      const a = face[i], b = face[(i + 1) % face.length], key = a < b ? `${a},${b}` : `${b},${a}`;
      const edge = edges.get(key) ?? { count: 0, direction: 0 }; edge.count++; edge.direction += a < b ? 1 : -1; edges.set(key, edge);
    }
    assert([...edges.values()].every(edge => edge.count === 2 && edge.direction === 0), 'Merged collision faces must remain a closed outward-wound manifold');
    assert(shape.faceNormals.every(normal => Math.abs(normal.length() - 1) < 1e-6), 'Merged faces need valid non-collinear normals');
    if (pieceIndex % Math.max(1, Math.floor(prepared.length / 6)) === 0) {
      for (const distance of [.2, .8, 1.5]) {
        const qa = new CANNON.Quaternion(), qb = new CANNON.Quaternion(); qb.setFromEuler(.17, .43, -.29);
        const pa = new CANNON.Vec3(), pb = new CANNON.Vec3(chunk.piece.size.x * distance, chunk.piece.size.y * .15, chunk.piece.size.z * .1);
        assert.equal(shape.findSeparatingAxis(shape, pa, qa, pb, qb, new CANNON.Vec3()), reference.findSeparatingAxis(reference, pa, qa, pb, qb, new CANNON.Vec3()), 'Reduced SAT axes must agree with the original hull at rotated contact/separation poses');
      }
    }
    triangleFaces += reference.faces.length; polygonFaces += shape.faces.length;
    faceAxes += shape.uniqueAxes.length;
    oldEdgeAxes += reference.uniqueEdges.length; newEdgeAxes += shape.uniqueEdges.length;
    hull.dispose();
  }
  assert(prepared.every(chunk => chunk.piece.shape.faces.every(face => face.length === 3)), 'Contact clipping must retain triangle faces');
  assert(faceAxes < triangleFaces && newEdgeAxes < oldEdgeAxes, 'Collision optimization must remove redundant separating axes');
  assert(prepared.every(chunk => !chunk.mesh.parent), 'Prepared fracture meshes should not remain in the live scene');
  physics.setFracturePrewarm(true);
  assert(prepared.every(chunk => chunk.mesh.parent === scene && chunk.mesh.visible), 'Prewarm must include every prepared fracture material');
  physics.setFracturePrewarm(false);
  assert(prepared.every(chunk => !chunk.mesh.parent), 'Finishing prewarm must detach inactive fracture meshes again');
  const part = name => layout.desk.children.find(object => object.name === name);
  const cabinetTop = part('Drawer pedestal top');
  for (const x of [1.28, 1.65, 2.04]) for (const z of [-2.2, -1.91, -1.53]) {
    const ray = new THREE.Raycaster(new THREE.Vector3(x, 1.5, z), new THREE.Vector3(0, -1, 0));
    const hit = ray.intersectObject(cabinetTop, false)[0];
    assert(hit && Math.abs(hit.point.y - 1.36) < 1e-6, 'A continuous thin top must cover the formerly open drawer cabinet');
  }
  const cabinetTopBounds = new THREE.Box3().setFromObject(cabinetTop), drawerBounds = new THREE.Box3().setFromObject(part('Upper drawer'));
  assert(cabinetTopBounds.min.y - drawerBounds.max.y < .006, 'The upper drawer front must meet the cap with only a normal drawer reveal');
  const destroy = name => {
    const mesh = part(name);
    physics.hit(mesh, new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3()), new THREE.Vector3(0, -1, 0), 5, 0);
    for (const chunk of [...physics.targets]) if (chunk.userData.fractureChunk?.surface.original === mesh) physics.hit(chunk, chunk.position.clone(), new THREE.Vector3(0, -1, 0), 5, 0);
  };
  assert.equal(physics.supportSnapshot().filter(chunk => !chunk.supported).length, 0, 'All initial desk parts must connect to actual anchors');
  assert.equal(physics.blockedAt(0, 0), false, 'The L-shaped desk must preserve its open centre');
  assert.equal(physics.blockedAt(-1.5, 0), true);
  assert.equal(physics.exteriorOpen, false, 'An intact office must keep the outdoor scene hidden');

  const half = new THREE.Vector3(.48, .55, .43);
  const monitor = new THREE.Mesh(new THREE.BoxGeometry(half.x * 2, half.y * 2, half.z * 2), new THREE.MeshBasicMaterial());
  monitor.position.set(0, layout.tableY + half.y + .015, -2.12); scene.add(monitor);
  const body = physics.addProp(monitor, half, 8), baseBodies = physics.world.bodies.length;
  const probe = physics.props.find(prop => prop.body === body), down = new THREE.Raycaster(), normal = new THREE.Vector3(0, -1, 0);
  assert.equal(physics.shadowsMoving, false, 'Sleeping desk props must allow cached office shadows');
  physics.setPropEnabled(body, true);
  assert.equal(physics.shadowsMoving, false, 'Re-enabling an unchanged desk tool must leave it asleep');
  body.wakeUp();
  assert.equal(physics.shadowsMoving, true, 'An awake prop must refresh its moving shadow');
  body.sleep();
  assert.equal(physics.shadowsMoving, false, 'A settled prop must stop refreshing shadows');
  const idleTime = physics.world.time;
  physics.step(1 / 60);
  assert.equal(physics.world.time, idleTime, 'A fully sleeping room needs no physics integration');
  const query = center => new THREE.Box3().setFromCenterAndSize(center, new THREE.Vector3(.05, .05, .05));
  const monitorHome = monitor.position.clone(), movedHome = new THREE.Vector3(3, 2.5, -1);
  assert(physics.collisionCandidates(query(monitorHome)).includes(monitor), 'Tool broadphase must include a visible prop');
  assert(!physics.collisionCandidates(query(movedHome)).includes(monitor), 'Tool broadphase must reject distant props');
  physics.moveProp(body, movedHome);
  assert(physics.collisionCandidates(query(movedHome)).includes(monitor), 'Moving a prop must invalidate its broadphase bounds immediately');
  assert(!physics.collisionCandidates(query(monitorHome)).includes(monitor), 'Moved props must not leave stale broadphase bounds');
  physics.reset();
  assert(physics.collisionCandidates(query(monitorHome)).includes(monitor), 'Reset must restore the prop broadphase bounds');

  // Quantized RAF timestamps must not add an extra full collision pass, while
  // both the prop and debris-only rates still advance by the complete frame.
  const schedulerProbe = new CANNON.Body({ mass: 1, shape: new CANNON.Sphere(.1) });
  const integrate = physics.world.step;
  let scheduled = [];
  physics.world.step = function(dt, ...args) { scheduled.push(dt); return integrate.call(this, dt, ...args); };
  try {
    for (const movingProp of [true, false]) {
      for (const [dt, propSteps, debrisSteps] of [[.0166, 2, 1], [.0167, 2, 1], [.0334, 4, 2], [.05, 6, 3]]) {
        physics.reset(); scheduled = [];
        if (movingProp) body.wakeUp();
        else {
          schedulerProbe.position.set(0, 3, 2); schedulerProbe.velocity.setZero(); schedulerProbe.wakeUp();
          physics.world.addBody(schedulerProbe);
        }
        const before = physics.world.time;
        physics.step(dt);
        assert.equal(scheduled.length, movingProp ? propSteps : debrisSteps, `${movingProp ? 'Props' : 'Debris'} at ${dt * 1000}ms must stay at the configured integration rate`);
        assert(Math.abs(scheduled.reduce((sum, step) => sum + step, 0) - dt) < 1e-10, 'Scheduling tolerance must not discard elapsed time');
        assert(Math.abs(physics.world.time - before - dt) < 1e-10, 'Cannon must advance by the full frame duration');
        if (!movingProp) physics.world.removeBody(schedulerProbe);
      }
    }
  } finally {
    physics.world.step = integrate;
    if (schedulerProbe.world) physics.world.removeBody(schedulerProbe);
    physics.reset();
  }
  for (const dt of [.0167, .0334, .05]) {
    physics.reset();
    physics.moveProp(body, monitorHome.clone().add(new THREE.Vector3(0, .55, 0)));
    let rebound = false, peak = 0;
    for (let elapsed = 0; elapsed < 3; elapsed += dt) {
      physics.step(dt);
      if (body.velocity.y > .1) rebound = true;
      if (rebound) peak = Math.max(peak, monitor.position.y - half.y - layout.tableY);
      assert(Math.hypot(monitor.position.x - monitorHome.x, monitor.position.z - monitorHome.z) < .001, 'Landing rebound must not launch the monitor sideways');
      assert(monitor.position.y - half.y > layout.tableY - .001, 'A bouncing monitor must stay above the desktop');
    }
    assert(peak > .012 && peak < .075, `Monitor landing rebound must remain small: ${peak.toFixed(3)}m`);
    assert.equal(body.sleepState, CANNON.Body.SLEEPING, 'The monitor must settle quickly after its landing bounce');
  }
  physics.reset();
  const originalInertia = body.inertia.clone();
  const releasedPosition = new THREE.Vector3(3, 3, 1);
  const releasedRotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(.1, .3, -.2));
  const releasedVelocity = new THREE.Vector3(.2, -.1, .3);
  physics.setPropEnabled(body, false);
  body.force.set(100, 100, 100); body.torque.set(100, 100, 100);
  physics.releaseProp(body, releasedPosition, releasedRotation, 1.4, releasedVelocity);
  assert.equal(body.world, physics.world, 'Releasing a held prop must restore its physical body');
  assert(monitor.visible && physics.collisionTargets.includes(monitor), 'Released props must become visible and hittable');
  assert(monitor.position.distanceTo(releasedPosition) < 1e-8 && monitor.quaternion.angleTo(releasedRotation) < 1e-6, 'Release must preserve the held world pose');
  assert.equal(monitor.scale.x, 1.4);
  assert(Math.abs(body.shapes[0].halfExtents.x - half.x * 1.4) < 1e-8, 'The released collider must match the visible scale');
  assert(Math.abs(body.inertia.x - originalInertia.x * 1.4 ** 2) < 1e-8, 'Scaled local inertia must not depend on the released rotation');
  assert(Math.abs(Math.max(...probe.probes.map(point => point.x)) - half.x * 1.4) < 1e-8, 'Continuous collision probes must follow the released scale');
  assert(body.velocity.almostEquals(new CANNON.Vec3(...releasedVelocity.toArray())) && body.force.isZero() && body.torque.isZero(), 'Release must use only the requested velocity, without stale forces');
  assert.equal(body.sleepState, CANNON.Body.AWAKE);
  assert(physics.collisionCandidates(query(releasedPosition)).includes(monitor), 'Release must refresh broadphase bounds immediately');
  physics.moveProp(body, monitorHome);
  assert.equal(monitor.scale.x, 1);
  assert(Math.abs(body.shapes[0].halfExtents.x - half.x) < 1e-8, 'Moving home must restore the original collider scale');
  assert(monitor.quaternion.angleTo(probe.rotation) < 1e-6, 'Moving home must restore the original orientation');
  physics.releaseProp(body, releasedPosition, releasedRotation, .65, releasedVelocity);
  physics.reset();
  assert(monitor.position.distanceTo(monitorHome) < 1e-8 && monitor.scale.equals(probe.scale), 'Reset must restore the original display pose and scale');
  assert(Math.abs(body.shapes[0].halfExtents.x - half.x) < 1e-8 && Math.abs(Math.max(...probe.probes.map(point => point.x)) - half.x) < 1e-8, 'Reset must restore the original collider and sweep geometry');
  assert(body.inertia.almostEquals(originalInertia), 'Reset must restore the original local inertia');
  assert.equal(body.sleepState, CANNON.Body.SLEEPING);
  let worstPenetration = 0;
  // Fast impacts and large angular motion at 20/30/60fps must not cross a
  // 55mm tabletop, including quantized RAF deltas. Sample the visible rotated
  // box against the actual meshes.
  const impactDeltas = [1 / 60, 1 / 30, 1 / 20, .0166, .0167, .0334];
  for (let test = 0; test < impactDeltas.length * 2; test++) {
    physics.reset();
    physics.moveProp(body, new THREE.Vector3(0, layout.tableY + 1.2, -2.12));
    body.quaternion.setFromEuler(.15 * test, .2 * test, -.1 * test);
    body.velocity.set(0, -35, 0); body.angularVelocity.set(test ? 5 + test : 0, test ? 4 : 0, test ? 3 : 0); body.wakeUp();
    const dt = impactDeltas[test % impactDeltas.length];
    for (let frame = 0; frame < Math.ceil(2.2 / dt); frame++) {
      physics.step(dt);
      for (const local of probe.probes) {
        const point = local.clone().applyQuaternion(monitor.quaternion).add(monitor.position);
        down.set(new THREE.Vector3(point.x, 3, point.z), normal); down.far = 2;
        const hit = down.intersectObjects(layout.desk.children.filter(object => object.name.startsWith('Desktop')), false)[0];
        if (hit && point.y < hit.point.y && point.y > hit.point.y - .4) worstPenetration = Math.max(worstPenetration, hit.point.y - point.y);
      }
      if (test === 0) assert(body.position.y > layout.tableY, "A straight high-speed impact must stay above the intact desktop");
    }
  }
  assert(worstPenetration < .018, `Visible monitor penetration ${worstPenetration.toFixed(4)}m`);

  physics.reset();
  const partial = part('Cubicle back 1');
  const rail = partial.children.find(child => child.userData.impactMaterial === 'metal');
  assert(rail);
  physics.hit(rail, rail.getWorldPosition(new THREE.Vector3()), new THREE.Vector3(0, 0, -1), .3, 0);
  assert.equal(impacts.material, 'metal', 'A tap on the cubicle rail sounds metallic');
  physics.hit(partial, new THREE.Vector3(-2, 1.7, -2.78), new THREE.Vector3(0, 0, -1), 5, 0);
  assert.equal(impacts.material, 'partition', 'Cubicle panels use their padded-core and frame recording');
  const partialState = physics.fractureSnapshot().find(surface => surface.name === 'Cubicle back 1');
  assert(partialState.released > 0 && partialState.released < partialState.total, 'A local hit should retain the other anchored half');
  assert(physics.supportSnapshot().every(chunk => !chunk.remaining || chunk.supported), 'No disconnected static fragment may remain suspended');
  assert(!physics.fractureSnapshot().find(surface => surface.name === 'Desktop return 3').activated, 'Unrelated supported desk sections should remain intact');
  assert.equal(physics.exteriorOpen, false, 'Breaking an interior cubicle partition must not reveal the landscape');
  assert(partial.userData.fracturable.chunks.every(chunk => chunk.mesh.parent === scene), 'Impact must attach all visible fragments before transferring decoration');
  checkDecorations();

  for (let repeat = 0; repeat < 2; repeat++) {
    physics.reset();
    const handles = ['Upper drawer', 'Lower drawer'].map(name => {
      const drawer = part(name), handle = drawer.children[0];
      assert.equal(drawer.children.length, 1, 'Each drawer handle must be one attachment');
      assert.equal(handle.children.length, 3, 'The complete handle must retain its grip and two mounts');
      return { drawer, handle, components: [...handle.children], local: handle.children.map(child => child.matrix.clone()), originalWorld: handle.matrixWorld.clone() };
    });
    destroy('Drawer pedestal bottom');
    for (const name of ['Drawer pedestal left', 'Drawer pedestal right', 'Drawer pedestal back', 'Drawer pedestal top', 'Upper drawer', 'Lower drawer']) {
      const state = physics.fractureSnapshot().find(surface => surface.name === name);
      assert.equal(state.released, state.total, `${name} is unsupported but remains static`);
    }
    for (const { handle, components, originalWorld } of handles) {
      assert.equal(handle.parent, scene, 'A broken drawer must release its whole handle into the room');
      assert(components.every(child => child.parent === handle && !child.userData.fractureChunk), 'Handle pieces must never be assigned to separate drawer shards');
      assert(handle.matrixWorld.elements.every((value, index) => Math.abs(value - originalWorld.elements[index]) < 1e-8), 'Detachment must preserve the handle world pose');
      const rigid = handle.userData.detachedBody;
      assert(rigid && rigid.world === physics.world && rigid.shapes.length === 3, 'One compound body must collide for the entire three-part handle');
      assert.equal(physics.debris.filter(piece => piece.mesh === handle).length, 1, 'A detached handle must be only one physical object');
      assert(physics.collisionTargets.includes(handle), 'The unified handle must remain hittable');
    }
    checkDecorations();
    checkSmallObjects();
    destroy('Cubicle back 2');
    const top = physics.fractureSnapshot().find(surface => surface.name === 'Desktop back 2');
    assert.equal(top.released, top.total, 'Removing back supports must release the dependent desktop');
    for (let frame = 0; frame < 180; frame++) {
      physics.step(1 / 60);
      for (const { handle, components, local } of handles) {
        assert(components.every((child, index) => child.parent === handle && child.matrix.equals(local[index])), 'Falling and collisions must not separate a handle grip from its mounts');
      }
    }
    for (const { handle, components } of handles) {
      assert(handle.position.y < .2, 'Detached handles must fall onto the floor independently of the drawer');
      assert(components.every(child => new THREE.Box3().setFromObject(child).min.y > -.015), 'Every handle component must collide with the floor as part of its compound body');
    }
    checkDecorations();
    checkSmallObjects();
    checkDecorations();
    checkSmallObjects();
    assert(body.position.y < layout.tableY - .3, 'Monitor should fall through the real opening after support collapse');
    assert(physics.debris.length <= 80, 'Debris must stay bounded');
    assert(physics.debris.every(piece => physics.collisionTargets.includes(piece.mesh)), 'Remaining debris must block tools');
    physics.reset();
    assert.equal(physics.world.bodies.length, baseBodies, 'Reset should restore the original collider count');
    assert(handles.every(({ handle, drawer, components }) => handle.parent === drawer && !handle.userData.detachedBody && components.every(child => child.parent === handle && child.userData.fracturable === drawer.userData.fracturable)), 'Reset must restore each complete handle and its original drawer hit target');
    checkDecorations();
    assert.equal(physics.supportSnapshot().filter(chunk => !chunk.supported).length, 0);
    assert.equal(physics.fractureSnapshot().filter(surface => surface.activated).length, 0);
    assert(prepared.every(chunk => !chunk.mesh.parent), 'Reset must detach inactive fragments without losing their prepared state');
    checkDecorations();
  }
  // Extra crumble belongs only to rear-wall plaster. It is a small batched
  // detail layer, so the existing large fracture/solver budgets stay intact.
  const chipBatch = scene.getObjectByName('Rear wall plaster chips');
  assert(chipBatch instanceof THREE.InstancedMesh && chipBatch.receiveShadow && !chipBatch.castShadow);
  assert(chipBatch.geometry.getAttribute('position').count * physics.crumbleSnapshot().limit / 3 <= 600, 'Crumble must stay within one small geometry batch');
  for (const fps of [30, 60, 120]) {
    physics.reset();
    const panel = physics.panels.filter(item => item.front).sort((a, b) => a.mesh.position.distanceToSquared(new THREE.Vector3(0, 2.4, -6)) - b.mesh.position.distanceToSquared(new THREE.Vector3(0, 2.4, -6)))[0];
    const contact = panel.mesh.position.clone(), timeBefore = physics.world.time;
    impacts.pours.length = 0;
    physics.hit(panel.mesh, contact, new THREE.Vector3(0, 0, -1), .5, 0);
    assert(panel.broken && physics.crumbleSnapshot().active > 0, 'A light rear-wall contact breaks the plaster and sheds grit together');
    // Isolate the grit after confirming both layers were released. The large
    // pieces have their own tumble, contact and rubble-sound checks below.
    assert.equal(physics.debris.length, panel.fragments.length);
    for (const shard of physics.debris) shard.body.sleep();
    const chips = physics.wallCrumbs.filter(crumb => crumb.age < 3.1);
    assert(chips.every(crumb => Math.abs(crumb.position.x - contact.x) <= .1 && Math.abs(crumb.position.y - contact.y) <= .09 && crumb.position.z > -5.9), 'Chips must start at the actual wall impact, on the room-facing surface');
    const initial = chips.map(crumb => crumb.position.clone());
    for (let frame = 0; frame < Math.ceil(2.7 * fps); frame++) {
      impacts.tick = frame / fps;
      physics.step(1 / fps);
      for (let index = 0; index < chipBatch.count; index++) {
        const matrix = new THREE.Matrix4(); chipBatch.getMatrixAt(index, matrix);
        const bounds = new THREE.Box3().setFromBufferAttribute(chipBatch.geometry.getAttribute('position')).applyMatrix4(matrix);
        // Check real vertices rather than the rotated bounding-box corners.
        const point = new THREE.Vector3(), position = chipBatch.geometry.getAttribute('position');
        for (let vertex = 0; vertex < position.count; vertex++) assert(point.fromBufferAttribute(position, vertex).applyMatrix4(matrix).y >= -.001, 'Actual plaster geometry must stay above the floor');
        assert(Number.isFinite(bounds.min.x + bounds.min.y + bounds.min.z), 'Chip motion must remain finite');
      }
    }
    assert(chips.every((crumb, index) => crumb.settled && crumb.grounded && crumb.position.y < .1 && crumb.position.distanceTo(initial[index]) > 1), 'Chips must fall, bounce and settle on the floor');
    assert.equal(physics.world.time, timeBefore, 'Small crumble must not wake the main room solver');
    assert(impacts.pours.length > 0 && impacts.pours.length <= 3, 'A sprinkle of chips has a few landing sounds even with Cannon asleep');
    assert(impacts.pours.every((pour, i, pours) =>
      pour.at > .3 && pour.at < 1.7 && pour.point.y < .09 && pour.point.z < -4 &&
      pour.strength > 0 && pour.strength < 1 && (!i || pour.at - pours[i - 1].at >= .14)),
    'The grit tail follows actual floor contacts at a bounded cadence and dies away');
    assert.equal(physics.crumbleSnapshot().drawCalls, 1);
    for (let frame = 0; frame < fps; frame++) physics.step(1 / fps);
    assert.equal(physics.crumbleSnapshot().active, 0); assert(!chipBatch.visible);
    const uploaded = chipBatch.instanceMatrix.version;
    physics.step(.05); assert.equal(chipBatch.instanceMatrix.version, uploaded, 'Expired crumble must cost no idle buffer uploads');
  }
  physics.reset();
  const repeatedAim = new THREE.Raycaster(new THREE.Vector3(.27, 3.24, -3), new THREE.Vector3(0, 0, -1));
  const firstImpact = physics.projectileHit(repeatedAim, 6);
  assert(firstImpact?.object.userData.panel?.front);
  physics.hit(firstImpact.object, firstImpact.point, repeatedAim.ray.direction, 2, 0);
  assert.equal(physics.broken, 1);
  const loosePlaster = physics.debris.find(({ mesh }) => mesh.userData.rearShard);
  assert(loosePlaster);
  assert(physics.beginGrab(loosePlaster.mesh, loosePlaster.mesh.position));
  physics.hit(loosePlaster.mesh, loosePlaster.mesh.position, repeatedAim.ray.direction, 2, 0);
  assert(!loosePlaster.body.world && !loosePlaster.mesh.parent, 'A hit on loose rear plaster must crumble that actual flying shard');
  assert.equal(physics.world.constraints.length, 0, 'Crumbling a held shard releases its grab constraint');
  physics.clearWallDebris();
  for (let shot = 0; shot < 8; shot++) {
    const nextHit = physics.projectileHit(repeatedAim, 6);
    if (!nextHit) break;
    assert(nextHit.object.userData.panel?.front, 'Follow-up hits on this exposed rim must find real neighbouring plaster');
    physics.hit(nextHit.object, nextHit.point, repeatedAim.ray.direction, 2, 0);
    physics.clearWallDebris();
  }
  assert(physics.broken > 1, 'Consecutive shots at the same ragged opening must widen it');
  assert(!physics.projectileHit(repeatedAim, 6), 'A shot through the centre of a clear hole must pass through');
  for (let side = 0; side < 4; side++) {
    physics.reset();
    const island = physics.panels.find(p => p.side === side && !p.support.framed);
    assert(island && island.support.neighbours.length >= 3);
    const direction = new THREE.Vector3(side === 2 ? -1 : side === 3 ? 1 : 0, 0, side === 0 ? -1 : side === 1 ? 1 : 0);
    const ray = new THREE.Raycaster(island.mesh.position.clone().addScaledVector(direction, -.5), direction);
    const contact = physics.projectileHit(ray, 1);
    assert(contact?.object === island.mesh, `The projectile must directly hit the selected wall cell on side ${side}.`);
    physics.hit(contact.object, contact.point, direction, 0, 0);
    assert(!island.broken, 'A zero-energy contact leaves the wall in place');
    physics.hit(contact.object, contact.point, direction, .1, 0);
    const wall = physics.wallGeometry.getAttribute('position').array;
    assert(wall.subarray(3 * island.start, 3 * (island.start + island.count)).every(value => value === 0),
      'Even the lightest direct hit must open the painted wall geometry on this frame');
    assert(island.broken && !island.body.world && !physics.collisionTargets.includes(island.mesh));
    assert(island.fragments.length > 1 && island.fragments.every(piece => physics.debris.some(shard =>
      shard.mesh.geometry === piece.geometry && shard.mesh.visible && shard.mesh.parent === scene &&
      shard.body.world === physics.world && shard.body.velocity.length() > 0)),
      'The struck cell splits into visible, moving pieces on all four walls');
    physics.reset();
    for (const neighbour of island.support.neighbours) {
      if (!neighbour.broken) physics.hit(neighbour.mesh, neighbour.mesh.position, repeatedAim.ray.direction, 2, 0);
    }
    assert(island.broken && !island.body.world, 'Plaster isolated from the frame must fall without a direct hit');
  }
  physics.reset();
  const sidePanel = physics.panels.find(panel => !panel.front);
  physics.hit(sidePanel.mesh, sidePanel.mesh.position.clone(), new THREE.Vector3(0, 0, 1), .5, 0);
  physics.hit(partial, partial.position.clone(), new THREE.Vector3(0, 0, -1), .1, 0);
  assert.equal(physics.crumbleSnapshot().active, 0, 'Side walls and desk impacts must not gain generic weapon particles');
  physics.reset();
  const largeCountBefore = physics.world.bodies.length, rearPanels = physics.panels.filter(panel => panel.front).slice(0, 10);
  for (const panel of rearPanels) physics.hit(panel.mesh, panel.mesh.position.clone(), new THREE.Vector3(0, 0, -1), 3, 0);
  assert.equal(physics.crumbleSnapshot().active, physics.crumbleSnapshot().limit, 'Repeated hits must reuse the bounded chip pool');
  assert.equal(physics.debris.length, rearPanels.reduce((sum, panel) => sum + panel.fragments.length, 0), 'Crumble must preserve every existing large irregular shard');
  assert.equal(physics.world.bodies.length, largeCountBefore - 1 + physics.panels.filter(p => p.front && !p.broken).length + physics.debris.length, 'Only the original large shards may consume physics bodies');
  impacts.pours.length = 0;
  for (let i = 0; i < 150; i++) { impacts.tick = i / 60; physics.step(1 / 60); }
  assert(impacts.pours.some(p => p.strength > .5), 'A wall collapse produces a heavier shower than a small chip');
  assert(impacts.pours.every((p, i, pours) => !i || p.at - pours[i - 1].at >= .14));
  physics.clearWallDebris(); assert.equal(physics.crumbleSnapshot().active, 0, 'Outdoor wall cleanup must remove lingering crumble too');
  physics.reset(); assert.equal(physics.world.bodies.length, baseBodies);

  physics.reset();
  const beforePedestal = impacts.hits;
  destroy('Drawer pedestal bottom');
  assert.equal(impacts.hits, beforePedestal + 1, 'Hear the initial pedestal strike at contact');
  for (let i = 0; i < 18; i++) physics.step(1 / 60);
  assert.equal(impacts.hits, beforePedestal + 2, 'The falling shelves must make one separate structural break when they sag');
  assert.equal(physics.exteriorOpen, false, 'Collapsing furniture must not reveal the landscape');
  const earlierDebris = [...physics.debris];
  const opening = physics.panels.filter(panel => panel.front && panel.mesh.position.x + panel.mesh.geometry.boundingBox.min.x < 1.5 && panel.mesh.position.x + panel.mesh.geometry.boundingBox.max.x > -1.5);
  physics.openExit(1.5, 20);
  assert.equal(physics.exteriorOpen, true, 'A wall breach must reveal the outdoor scene');
  assert(opening.every(panel => panel.broken && !panel.body.world && !physics.targets.includes(panel.mesh)), 'The whole travel opening must be cleared');
  assert.equal(physics.debris.length - earlierDebris.length, 20, 'The breach must respect its representative-shard budget');
  assert(physics.crumbleSnapshot().active > 0 && physics.crumbleSnapshot().active <= physics.crumbleSnapshot().limit, 'The opening should include a bounded sprinkle of plaster');
  assert(earlierDebris.every(piece => physics.debris.includes(piece)), 'Opening the exit must preserve earlier falling desk pieces');
  const afterOpening = physics.debris.length; physics.openExit(1.5, 20);
  assert.equal(physics.debris.length, afterOpening, 'Opening an already open exit must be idempotent');
  physics.reset();
  assert.equal(physics.exteriorOpen, false, 'Resetting the breach must hide the outdoor scene again');
  assert.equal(physics.shadowsMoving, false, 'Reset must restore the settled shadow cache state');

  // Manual hammer damage can propel wall shards into the meadow. Keep those
  // fragments for the escape, then retire only walls at outdoor arrival.
  for (let replay = 0; replay < 2; replay++) {
    physics.reset();
    physics.hit(partial, new THREE.Vector3(-2, 1.7, -2.78), new THREE.Vector3(0, 0, -1), 5, 0);
    const furnitureDebris = [...physics.debris];
    assert(furnitureDebris.length > 0, 'Cleanup regression needs independent falling desk pieces');
    for (const point of [new THREE.Vector3(-2, 2.8, -6), new THREE.Vector3(0, 2.8, -6)]) {
      const wall = physics.panels.filter(panel => panel.front && !panel.broken).sort((a, b) => a.mesh.position.distanceToSquared(point) - b.mesh.position.distanceToSquared(point))[0];
      physics.hit(wall.mesh, point, new THREE.Vector3(0, 0, -1), 5, .62);
    }
    physics.openExit();
    const walls = physics.debris.filter(piece => piece.wall), intactWalls = physics.panels.filter(panel => !panel.broken);
    assert(walls.length > 0 && intactWalls.length > 0, 'The escape must leave both loose wall shards and intact office walls');
    for (let frame = 0; frame < 159; frame++) physics.step(1 / 60);
    assert(walls.every(piece => piece.mesh.parent === scene && piece.body.world === physics.world), 'Wall destruction must remain visible throughout the normal escape');
    assert(walls.every(piece => physics.collisionTargets.includes(piece.mesh)), 'The collision cache should contain wall shards before arrival');
    physics.clearWallDebris();
    assert.equal(physics.crumbleSnapshot().active, 0);
    assert(physics.debris.every(piece => !piece.wall), 'No loose wall shard may remain after outdoor arrival');
    assert(walls.every(piece => !piece.mesh.parent && !piece.body.world && !physics.collisionTargets.includes(piece.mesh)), 'Outdoor cleanup must remove visible wall shards, bodies and cached tool targets');
    assert(furnitureDebris.every(piece => physics.debris.includes(piece) && piece.mesh.parent === scene && piece.body.world === physics.world), 'Outdoor cleanup must preserve falling desk fragments');
    assert(intactWalls.every(panel => panel.mesh.parent === scene && (panel.body.world || physics.wallSides[panel.side].body.world) === physics.world), 'Outdoor cleanup must preserve the intact office');
    assert(monitor.parent === scene && body.world === physics.world, 'Outdoor cleanup must preserve loose desk props');
    const retained = physics.debris.length;
    physics.clearWallDebris();
    assert.equal(physics.debris.length, retained, 'Outdoor cleanup must be idempotent');
    physics.reset();
    assert.equal(physics.world.bodies.length, baseBodies, 'Reset after cleanup must restore the original colliders for replay');
    assert(physics.panels.every(panel => !panel.broken && panel.mesh.visible && !panel.body.world && physics.wallSides[panel.side].body.world === physics.world), 'Reset must restore every wall after its loose fragments were cleared');
  }

  for (const panel of [roof, fixture]) {
    physics.hit(panel, panel.position.clone().add(new THREE.Vector3(0, -.05, 0)), new THREE.Vector3(0, 1, 0), 5, 0);
    assert(physics.panels.every(wall => !wall.broken), 'The roof visibility check must leave every wall intact');
    assert.equal(physics.exteriorOpen, true, `${panel.name} must reveal daylight independently of its material`);
    assert.equal(physics.shadowsMoving, true, 'Falling roof fragments must refresh shadows');
    physics.reset();
    assert.equal(physics.exteriorOpen, false, 'Resetting a roof-only opening must enclose the office again');
    assert.equal(physics.shadowsMoving, false, 'Resetting roof debris must allow cached shadows');
  }

  // Held display bodies never collide; returning/resetting them restores the body.
  physics.setPropEnabled(body, false); assert.equal(body.world, null); assert(!physics.collisionTargets.includes(monitor));
  physics.setPropEnabled(body, true); assert.equal(body.world, physics.world);
  physics.reset(); assert.equal(physics.world.bodies.length, baseBodies);
  physics.openExit(1.5, 8);
  const sleepingDebris = [...physics.debris];
  physics.world.bodies.forEach(body => { body.velocity.setZero(); body.angularVelocity.setZero(); body.sleep(); });
  const settledTime = physics.world.time;
  const sizes = sleepingDebris.map(piece => piece.mesh.scale.clone());
  for (let frame = 0; frame < 215; frame++) physics.step(.05);
  assert(sleepingDebris.every((piece, i) => piece.mesh.scale.equals(sizes[i])), 'Rubble retains its physical size through the cleanup window');
  for (let frame = 215; frame < 225; frame++) physics.step(.05);
  assert.equal(physics.world.time, settledTime, 'Sleeping debris must not restart integration during its removal timer');
  assert(sleepingDebris.every(piece => !piece.mesh.parent && !piece.body.world), 'Sleeping debris must still release its meshes and bodies');
  checkDecorations();
  physics.reset();
  const prints = physics.hangingObjects;
  const doodle = prints.find(({ object }) => object.name === 'Shark doodle Post-it').object;
  const campaignNote = prints.find(({ object }) => object.name === 'Legally Global doodle Post-it').object;
  const campaignSupport = campaignNote.parent;
  const photo = prints.find(({ object }) => object.name.startsWith('Framed')).object;
  const noteSupport = doodle.parent, photoSupport = photo.parent;
  const photoPose = photo.matrixWorld.clone(), notePose = doodle.matrixWorld.clone();
  const hitPoint = doodle.localToWorld(new THREE.Vector3(.08, .06, .001));
  assert.equal(prints.length, 10);
  assert(prints.every(p => p.pinned) && physics.world.constraints.length === 0, 'Mounted prints need no live bodies or joints');
  const notice = prints.find(({ object }) => object.name === 'Break Free notice').object;
  const noticeWall = notice.parent;
  assert(noticeWall.userData.panel.front, 'The notice must be attached to the actual rear wall');
  physics.hit(noticeWall, noticeWall.position, new THREE.Vector3(0, 0, -1), 5, 0);
  assert.equal(notice.parent, scene, 'Destroying its wall releases the notice');
  physics.reset();
  assert.equal(notice.parent, noticeWall, 'Reset rehanges the notice');
  assert(physics.beginGrab(campaignNote.children[0], campaignNote.getWorldPosition(new THREE.Vector3())));
  assert.equal(campaignNote.parent, scene);
  physics.reset();
  assert.equal(campaignNote.parent, campaignSupport, 'Reset must repin the Legally Global note');
  assert(physics.beginGrab(doodle.children[0], hitPoint));
  let held = physics.world.constraints[0];
  assert.equal(doodle.parent, scene);
  assert(held.bodyA.pointToWorldFrame(held.pivotA).distanceTo(held.bodyB.position) < 1e-6, 'Grabbing a corner must pivot at that exact point');
  physics.moveGrab(hitPoint.clone().add(new THREE.Vector3(.45, .25, .8)));
  for (let i = 0; i < 24; i++) physics.step(1 / 60);
  assert(doodle.getWorldPosition(new THREE.Vector3()).distanceTo(hitPoint) > .35);
  assert.equal(physics.grabbedOnSupport, false, 'A note suspended by the pointer has no landing sound on release');
  physics.endGrab(); assert.equal(physics.world.constraints.length, 0);
  assert.equal(physics.broken, 0, 'Peeling a Post-it should leave the cubicle intact');
  physics.hit(photo.children[0], photo.getWorldPosition(new THREE.Vector3()), new THREE.Vector3(0, 0, -1), 2, 0);
  assert.equal(photo.parent, scene); assert.equal(physics.broken, 0, 'A direct hit frees only the photograph');
  const loosePhotoBody = photo.userData.propBody, startHeight = photo.position.y;
  for (let i = 0; i < 30; i++) physics.step(1 / 60);
  assert(photo.position.y < startHeight - .1, 'A dislodged frame falls under gravity');
  physics.reset(); scene.updateMatrixWorld(true);
  assert(doodle.parent === noteSupport && photo.parent === photoSupport);
  assert(doodle.matrixWorld.equals(notePose) && photo.matrixWorld.equals(photoPose));
  assert(!loosePhotoBody.world && physics.world.bodies.length === baseBodies);
  physics.hit(photoSupport, photoSupport.position, new THREE.Vector3(0, 0, -1), 3, 0);
  assert(photo.parent === scene && photo.userData.propBody === loosePhotoBody, 'The broken wall releases the same independent photograph on replay');
  physics.hit(noteSupport, noteSupport.position, new THREE.Vector3(0, 0, -1), 3, 0);
  assert.equal(doodle.parent, scene, 'Breaking a cubicle panel releases its attached notes');
  physics.reset();
  const binder = scene.getObjectByName('BIG PANTS binder'), nextBinder = scene.getObjectByName('HAT TAX binder');
  for (const folder of [binder,nextBinder,scene.getObjectByName("COFFEE DEBT binder")]) {
    for(let i=0; i<2; i++) physics.hit(folder.children[0],folder.position,new THREE.Vector3(0,0,-1),2,0);
  }
  files.update(.35, new THREE.PerspectiveCamera());
  assert.equal(files.cards.length,21,"Only one burst per file");
  assert(files.covers.every(({pivot})=>pivot.rotation.x > 1));
  files.reset();
  assert(files.covers.every(({pivot})=>pivot.rotation.x===0) && !files.cards.length);
  assert(binder.userData.propBody !== nextBinder.userData.propBody, 'Binders can be picked up independently');
  assert(physics.beginGrab(binder.children[0], binder.getWorldPosition(new THREE.Vector3())));
  physics.reset();
  assert(physics.world.constraints.length === 0 && physics.world.bodies.length === baseBodies, 'Reset mid-grab removes the pointer body and restores every mount');
  const { OfficeEquipment } = await import(pathToFileURL(path.join(temporary, 'office-equipment.mjs')));
  let radioStops = 0, radioRelease, pizzaReveals = 0, revealedSlice;
  const equipment = new OfficeEquipment(scene, physics, resources, layout.tableY, (point, rotation, velocity) => {
    radioStops++;
    radioRelease = { point, rotation: rotation.clone(), velocity };
  }, (point, rotation, velocity) => {
    pizzaReveals++;
    revealedSlice?.reveal(point, rotation, velocity);
  });
  const printer = scene.getObjectByName('Office copier'), radio = scene.getObjectByName('Desk radio');
  assert(!Array.isArray(printer.material) && printer.geometry.groups.length === 0, 'All intact copier details share one draw');
  const copierUV = printer.geometry.getAttribute('uv');
  assert(copierUV?.count === printer.geometry.getAttribute('position').count, 'Printed features have coordinates on both molded and printed surfaces');
  const chair = scene.getObjectByName('Office swivel chair');
  chair.updateMatrixWorld(true);
  const seat = new THREE.Raycaster(new THREE.Vector3(chair.position.x, 2.5, chair.position.z + .02), new THREE.Vector3(0, -1, 0)).intersectObject(chair)[0];
  const chairBounds = new THREE.Box3().setFromObject(chair);
  assert(seat.point.y > layout.tableY * .55 && seat.point.y < layout.tableY * .7, 'Seat sits at working height relative to the desk');
  assert(chairBounds.max.y > layout.tableY * 1.15 && Math.abs(chairBounds.min.y) < .012, 'Back rises over the desk while the casters meet the carpet');
  assert(physics.canGrab(chair), 'The swivel chair picks up at the hit point');
  const chairHome = chair.position.clone();
  assert(physics.beginGrab(chair, chairHome.clone().add(new THREE.Vector3(0, .23, .05))));
  for (let i = 0; i < 15; i++) physics.step(1 / 60);
  assert.equal(physics.grabbedOnSupport, true, 'Releasing the grounded chair can make one quiet placement sound');
  physics.endGrab();
  for (let frame = 0; frame < 240; frame++) physics.step(1 / 60);
  assert(chair.position.distanceTo(chairHome) < .4, 'A tap on the chair must leave it grounded: '+chair.position.toArray());
  physics.reset(); equipment.reset();
  const fullyEquipped = physics.world.bodies.length;
  assert.equal(fullyEquipped - baseBodies, 3, 'Intact equipment needs just three sleeping bodies');
  let fragmentPoolSize = 0, cassetteBody;
  for (let round = 0; round < 2; round++) {
    const stops = radioStops;
    const direction = new THREE.Vector3(0, -.1, -1).normalize();
    assert.equal(printer.children.filter(m => m.name.startsWith("Printed sheet")).length, 0);
    const initialBodies = physics.world.bodies.length;
    for (let frame = 0; frame < 40; frame++) equipment.updatePrinter(1 / 30);
    const feeding = printer.getObjectByName('Printed sheet 1');
    const visibleLength = () => feeding.geometry.boundingBox.max.z - feeding.geometry.boundingBox.min.z;
    const firstLength = visibleLength();
    const firstTrailingEdge = feeding.position.z + feeding.geometry.boundingBox.min.z;
    const uv = feeding.geometry.getAttribute('uv');
    assert(firstLength > 0 && firstLength < .4 && uv.getY(0) < 1 && uv.getY(1) === uv.getY(0));
    for (let frame = 0; frame < 9; frame++) equipment.updatePrinter(1 / 30);
    assert(visibleLength() > firstLength && Math.abs(feeding.position.z + feeding.geometry.boundingBox.min.z - firstTrailingEdge) < 1e-6,
      'The image uncovers from a fixed roller nip at its native scale');
    for (let frame = 0; frame < 35 * 30; frame++) equipment.updatePrinter(1 / 30);
    const printed = printer.children.filter(m => m.name.startsWith("Printed sheet"));
    assert.equal(printed.length, 5, 'The printer stops after filling its bounded tray');
    const printColumns = printed.map(sheet => {
      const uvs = sheet.geometry.getAttribute('uv');
      const left = uvs.getX(0), right = uvs.getX(1);
      assert.equal(right - left, 1 / 8, 'The photo fills exactly one artwork cell throughout the feed');
      return left * 8;
    });
    assert.deepEqual(printColumns, round ? [5,6,7,0,1] : [0,1,2,3,4],
      'The tray mixes pants and meme objects and continues the print run after reset');
    assert.equal(physics.world.bodies.length, initialBodies, 'Printing an intact page needs no physics body');
    const beforeCopier = impacts.hits;
    physics.hit(printer, printer.position, direction, 5, 0);
    physics.hit(printer, printer.position, direction, 5, 0);
    assert.equal(impacts.hits, beforeCopier + 1, 'A retired copier cannot repeat its breaking sound');
    assert(impacts.material === 'plastic' && impacts.isBreak);
    assert.equal(physics.broken, 1, 'Repeated hits on a retired printer cannot duplicate debris');
    assert.equal(physics.world.constraints.filter(j => j instanceof CANNON.HingeConstraint).length, 1,
      'The lid stays attached by one rear hinge during the first part of the break');
    const sheets = physics.props.filter(p => p.enabled && p.object.name.startsWith('Printed sheet'));
    assert.equal(sheets.length, 5);
    assert.notEqual(sheets[0].body.velocity.x, sheets[4].body.velocity.x, 'The loose printouts fan apart');
    assert(sheets.every(p => printed.includes(p.object) && p.object.material === printed[0].material),
      'Breaking the tray releases the actual printouts, with their original art');
    assert.equal(pizzaReveals, round + 1, 'The copier releases its hidden slice once per reset');
    assert(sheets.every(p => p.body.velocity.y > 0), 'Pages leave the output tray on impact');
    assert(sheets.every(p => !(p.body.collisionFilterGroup & p.body.collisionFilterMask) && (p.body.collisionFilterMask & 1)),
      'Stacked sheets can fan out and still land on the furniture');
    assert.equal(radioStops, stops, 'Breaking the copier leaves the music on');
    equipment.updateRadioWaves(true, 2.3);
    const waves = scene.getObjectByName('Stereo sound waves');
    assert(waves.visible && !physics.collisionTargets.includes(waves) && waves.material.uniforms.playhead.value === 2.3);
    const positions = waves.geometry.getAttribute('position');
    for (const side of [-1, 1]) {
      const ring = Array.from({ length: positions.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(positions, i)).filter(p => p.z === side);
      assert([0, Math.PI / 2, Math.PI, -Math.PI / 2].every(a => ring.some(p => Math.hypot(p.x - Math.cos(a), p.y - Math.sin(a)) < .001)), 'Each grille emits complete circular rings');
    }
    physics.hit(radio, radio.position, direction, 2, 0);
    equipment.updateRadioWaves(true, 2.4); assert(!waves.visible, 'Late media events cannot illuminate a smashed radio');
    assert.equal(radioStops, stops + 1);
    assert(radio.worldToLocal(radioRelease.point.clone()).z > .2 && radioRelease.velocity.y > 0,
      'Breaking the radio ejects its hidden star out of the front with upward momentum');
    assert(radioRelease.rotation.angleTo(radio.quaternion) < .0001);
    for (const name of ['Radio left fascia','Radio right fascia','Radio cassette','Radio circuit board','Radio speaker left','Radio speaker right','Radio battery A','Radio battery B']) {
      const shard = scene.getObjectByName(name);
      assert(shard && physics.canGrab(shard) && physics.collisionTargets.includes(shard), name + ' detaches on the first impact');
    }
    const cassette = scene.getObjectByName('Radio cassette');
    const door = scene.getObjectByName('Radio tape door');
    assert(physics.canGrab(door) && door.userData.detachedBody !== cassette.userData.detachedBody,
      'The door and tape can tumble independently');
    for (const name of ['Radio speaker left','Radio speaker right','Radio battery A','Radio battery B']) {
      const part = scene.getObjectByName(name).userData.detachedBody;
      assert(part.shapes[0] instanceof CANNON.Cylinder && part.angularVelocity.length() > 0,
        name + ' has a round collider and spins on release');
    }
    if (round) assert.equal(cassette.userData.detachedBody, cassetteBody, 'A second smash reuses the prepared cassette body');
    cassetteBody = cassette.userData.detachedBody;
    assert(cassette.userData.detachedBody.velocity.z > 0, 'The cassette ejects from the front of the machine');
    assert.equal(equipment.radioIntact, false);
    assert(!physics.collisionTargets.includes(printer) && !physics.collisionTargets.includes(radio));
    const cabinet = scene.getObjectByName('Copier cabinet');
    assert(cabinet.userData.propBody.shapes.length >= 4, 'The wheelbase and walls leave room inside the cabinet');
    const orientation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
    const lifted = new THREE.Vector3(-1.2, 2.5, 1.2);
    physics.releaseProp(cabinet.userData.propBody, lifted, orientation, 1, new THREE.Vector3(.5, 0, 0));
    physics.hit(cabinet, lifted, direction, 2, 0);
    const side = scene.getObjectByName('Copier vented panel');
    assert(side.visible && !cabinet.visible && side.position.distanceTo(lifted) < .7);
    assert(side.position.z < lifted.z - .35 && side.quaternion.angleTo(orientation) < 1e-6,
      'Loose panels break away at the angle and position of the moved cabinet');
    physics.hit(side, side.position, direction, 2, 0);
    assert(scene.getObjectByName('Copier vented panel upper shell').visible &&
      scene.getObjectByName('Copier vented panel lower shell').visible && !side.visible,
      'A direct blow splits the side casing along its molded fracture');
    for (const [parent, contents] of [
      ['Scanner deck and controls', ['Scanner bed', 'Copier keypad', 'Scanner glass']],
      ['Copier document feeder', ['Scanner lid', 'Feeder cover', 'Feeder paper guide']],
    ]) {
      const group = scene.getObjectByName(parent);
      physics.hit(group, group.position, direction, 2, 0);
      physics.hit(group, group.position, direction, 2, 0);
      assert(!group.visible && contents.every(name => physics.collisionTargets.includes(scene.getObjectByName(name))));
    }
    assert.equal(physics.broken, 2, 'Hitting loose parts does not advance to the landscape early');
    assert.equal(radioStops, stops + 1, 'Loose radio parts cannot restart or stop playback again');
    if (round) assert.equal(physics.props.length, fragmentPoolSize, 'A replay reuses the same fragments');
    fragmentPoolSize = physics.props.length;
    physics.reset(); equipment.reset();
    assert(!physics.world.constraints.some(j => j instanceof CANNON.HingeConstraint),
      'A reset mid-break leaves no detached hinges in the world');
    assert(equipment.isRadio(radio) && printer.visible && chair.visible);
    assert.equal(physics.world.bodies.length, fullyEquipped);
  }
  // Exercise the shipped CRT mesh and its material UVs at room scale.
  // The earlier tabletop sweep fixture also used the CRT's exact desk spot.
  // Park it for these runs so two overlapping 8 kg monitors can't launch each other.
  physics.moveProp(body, new THREE.Vector3(-4, half.y, 4), true);
  body.sleep();
  const { OfficeMonitor } = await import(pathToFileURL(path.join(temporary, 'office-monitor.mjs')));
  const glb = await fs.readFile(path.join(root, 'public/desktop-flow/stack-toy/computer.glb'));
  const model = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length), '');
  const mount = new THREE.Group(); scene.add(mount);
  const video = Object.assign(new EventTarget(), {
    paused: true, currentTime: 8,
    play() { this.paused = false; return Promise.resolve(); },
    pause() { this.paused = true; }, load() {}, removeAttribute(name) { delete this[name]; },
  });
  globalThis.document = { createElement: tag => tag === 'video' ? video : { getContext: () => null } };
  globalThis.Image = class {};
  let crt;
  const ratSounds = [];
  try { crt = new OfficeMonitor(model.scene, mount, layout, physics, resources, (cue, point) => ratSounds.push({ cue, point: point.clone() })); }
  finally { delete globalThis.document; delete globalThis.Image; }
  assert.equal(physics.world.bodies.length, fullyEquipped + 1, 'The intact CRT adds one rigid body');
  const direction = new THREE.Vector3(0, 0, -1);
  const allShapes = crt.body.shapes.length;
  for (const yaw of [0, -.6]) {
    ratSounds.length = 0;
    physics.releaseProp(crt.body, new THREE.Vector3(0, 3, 1), new THREE.Quaternion().setFromEuler(new THREE.Euler(.12, yaw, .1)), 1, new THREE.Vector3());
    const from = mount.localToWorld(new THREE.Vector3(0, .12, 1.4)), to = mount.localToWorld(new THREE.Vector3(0, .12, -1));
    const aim = new THREE.Raycaster(from, to.clone().sub(from).normalize());
    const glass = aim.intersectObject(mount, true)[0];
    assert(glass.object.material.isMeshBasicMaterial, 'The intact opening is covered by the reel glass');
    crt.play(); physics.hit(glass.object, glass.point, aim.ray.direction, 2, 0);
    assert(impacts.material === 'glass' && impacts.isBreak, 'The screen must sound like glass at the moment it breaks');
    assert(crt.broken && video.paused && mount.visible && crt.body.world && !glass.object.parent);
    assert.equal(crt.body.shapes.length, allShapes - 1, 'Smashing the screen removes its contact plate');
    assert(physics.debris.some(d => d.mesh.name === 'CRT glass shard') && !physics.debris.some(d => d.mesh.name === 'CRT casing shard'), 'Opening the front leaves the outer casing on the desk');
    const observer = new THREE.PerspectiveCamera(62, 1.6, .05, 100); observer.position.copy(from);
    observer.lookAt(to); observer.updateMatrixWorld();
    assert(!physics.debris.some(d=>d.mesh.name === 'Mini floppy disk'), 'Let the glass leave the opening before spilling the ledge');
    for (let i = 0; i < 14; i++) crt.update(1/60,observer,false);
    const extras = physics.debris.filter(d => d.mesh.name === 'Mini floppy disk' || d.mesh.name === 'Mini pencil');
    assert.equal(extras.length,2);
    const floppyHeading = new THREE.Vector3(0,0,1).applyQuaternion(mount.quaternion);
    assert(extras.every(d=>physics.canGrab(d.mesh) && floppyHeading.dot(new THREE.Vector3(...d.body.velocity.toArray())) > .6), 'The ledge contents tumble out of a rotated cabinet with the glass');
    const mug = physics.props.find(p=>p.enabled && p.object.name === "Rat's coffee mug")?.object;
    assert(mug?.visible, 'The complete cup can be picked up before it lands');
    assert(!physics.debris.some(d=>d.mesh.name === 'Miniature keyboard'), 'The terminal remains mounted for the rat');
    const interior = mount.getObjectByName('Inside the CRT');
    const circuitBoard = interior.getObjectByName('CRT circuit board');
    assert(circuitBoard?.isMesh && !physics.debris.some(piece => piece.mesh.name === circuitBoard.name),
      'Breaking the glass exposes the mounted circuit board');
    const operator = interior.getObjectByName('Rat operator');
    assert(interior.visible && operator.visible);
    const head = operator.getObjectByName('Rat head');
    assert(head.getObjectByName('Pink baseball cap'), 'The cap follows the skull');
    const lids = head.getObjectByName('Rat eyelids'), eyes = head.getObjectByName('Rat eyes');
    const tail = operator.getObjectByName('Rat tail');
    assert(eyes?.isMesh && !eyes.morphTargetInfluences && lids?.morphTargetInfluences.length, 'Only the eyelids move over the eyes');
    const rootAtRest = tail.getVertexPosition(0, new THREE.Vector3());
    const tipIndex = tail.geometry.getAttribute('position').count - 1;
    const tipAtRest = tail.getVertexPosition(tipIndex, new THREE.Vector3());
    const desk = interior.getObjectByName('Steel work desk');
    const screen = interior.getObjectByName('Bowed phosphor display');
    const keyboard = interior.getObjectByName('Miniature keyboard');
    const cabinetAxes = interior.getWorldQuaternion(new THREE.Quaternion()).invert();
    for (const part of [desk, screen]) {
      const facing = part.getWorldDirection(new THREE.Vector3()).applyQuaternion(cabinetAxes);
      assert(facing.x < -.9999, 'The desk and display face left in profile relative to the CRT opening, including after reset');
    }
    const inCabinet = part => interior.worldToLocal(part.getWorldPosition(new THREE.Vector3()));
    const ratAt = inCabinet(operator), deskAt = inCabinet(desk);
    assert(Math.abs(ratAt.z - deskAt.z) < .02, 'The rat sits directly across from its workstation');
    assert(ratAt.x < inCabinet(keyboard).x && inCabinet(keyboard).x < inCabinet(screen).x,
      'The keyboard sits between the operator and its screen');
    const zap = interior.getObjectByName('Electrical discharge');
    const roomCamera = observer.clone();
    roomCamera.position.copy(mount.localToWorld(new THREE.Vector3(0,.45,5)));
    roomCamera.lookAt(to); roomCamera.updateMatrixWorld();
    const skull = interior.worldToLocal(head.getWorldPosition(new THREE.Vector3()));
    const overGlass = (x, y) => {
      const p = interior.localToWorld(skull.clone().add(new THREE.Vector3(x,y,0))).project(roomCamera);
      return new THREE.Vector2(p.x,p.y);
    };
    const follow = (pointer, frames = 90) => {
      for (let i = 0; i < frames; i++) crt.update(1/60, roomCamera, false, pointer);
      const neck = head.getWorldPosition(new THREE.Vector3()).project(roomCamera);
      const nose = head.localToWorld(new THREE.Vector3(0,8,259)).project(roomCamera);
      return { yaw: head.rotation.y, pitch: head.rotation.x, muzzleX: (nose.x-neck.x)*640, muzzleY: (nose.y-neck.y)*400 };
    };
    const left = follow(overGlass(-.24,0)), next = follow(overGlass(.24,0),1), right = follow(overGlass(.24,0));
    assert(next.yaw > left.yaw && next.yaw-left.yaw < (right.yaw-left.yaw)*.25, 'A quick cursor reversal eases through the neck');
    assert(right.muzzleX - left.muzzleX > 2.5, 'Mouse movement within the CRT visibly changes the muzzle silhouette at 1280×800');
    const up = follow(overGlass(0,.14)), down = follow(overGlass(0,-.14));
    assert(up.muzzleY - down.muzzleY > 1.5, 'A vertical sweep over the opening raises and lowers the nose');
    const farLeft = follow(new THREE.Vector2(-1,1)), farRight = follow(new THREE.Vector2(1,-1));
    assert(farRight.yaw - farLeft.yaw < .75 && farRight.pitch - farLeft.pitch < .43,
      'Going to the viewport corners stays within the neck limits');
    let blinks = 0, shut = false, tipTravel = 0;
    const vertex = new THREE.Vector3();
    for (let i = 0; i < 660; i++) {
      crt.update(1/60, observer, false);
      const weights = lids.morphTargetInfluences;
      const closure = weights.reduce((sum, weight, k) => sum + weight * (k + 1) / weights.length, 0);
      if (closure > .99) shut = true;
      if (shut && closure < .01) { blinks++; shut = false; }
      assert(tail.getVertexPosition(0, vertex).distanceTo(rootAtRest) < 1e-5, 'The tail stays attached while its tip moves');
      tipTravel = Math.max(tipTravel, tail.getVertexPosition(tipIndex, vertex).distanceTo(tipAtRest));
    }
    assert(blinks >= 2 && tipTravel > 10, 'The revealed rat completes natural blinks and moves the free end of its tail');
    crt.update(1/60, observer, true);
    assert.equal(tail.morphTargetInfluences[0], 0, 'Reduced motion rests the tail');
    assert(operator.visible && !zap.visible && operator.scale.equals(new THREE.Vector3(1,1,1)), 'A quiet revealed rat stays indefinitely at physical size');
    assert.deepEqual(ratSounds.map(event => event.cue), ['reveal']);
    if (yaw === 0) {
      const near = mount.position.clone().add(new THREE.Vector3(.45, 0, .2));
      physics.hit(new THREE.Object3D(), near, direction, 2, 0);
      assert.equal(ratSounds.length, 1, 'A point hit on a different object cannot scare the rat');
      physics.hit(new THREE.Object3D(), near, direction, 2, .62);
      crt.update(.10, observer, false);
      assert(zap.visible && operator.visible, 'A swing that physically knocks the cabinet triggers the flash');
    }
    const rear = aim.intersectObject(mount, true)[0];
    const ray = new CANNON.Ray(new CANNON.Vec3(...from.toArray()), new CANNON.Vec3(...to.toArray()));
    const physical = new CANNON.RaycastResult(); ray.mode = CANNON.Ray.CLOSEST; ray.intersectBody(crt.body, physical);
    assert(rear.distance - glass.distance > .65 && physical.hasHit && physical.distance - glass.distance > .55,
      `Recess depth from the glass should match the cabinet. Rendered ${rear.distance - glass.distance}, physical ${physical.distance - glass.distance}`);
    assert(physics.canGrab(rear.object));
    const count = physics.debris.length;
    const beforeStaleGlass = impacts.hits;
    physics.hit(glass.object, glass.point, aim.ray.direction, 2, 0);
    assert.equal(impacts.hits, beforeStaleGlass);
    assert.equal(physics.debris.length, count, 'A stale hit on the ejected glass cannot demolish the shell');
    const boardBeforeBreak = circuitBoard.matrixWorld.clone();
    physics.hit(rear.object, rear.point, aim.ray.direction, 2, 0);
    const core = scene.getObjectByName('Exposed CRT chassis'), coreBody = core.userData.propBody;
    assert(core.visible && coreBody.world && core.children.includes(interior), 'The original workshop stays mounted in the exposed steel tray');
    core.updateMatrixWorld(true);
    assert(circuitBoard.matrixWorld.elements.every((n, i) => Math.abs(n - boardBeforeBreak.elements[i]) < 1e-6),
      'Tearing the case off a rotated monitor preserves the board at its previous pose');
    assert(physics.canGrab(core));
    const looseCovers = physics.debris.filter(p => /^Chassis (roof|left|right)/.test(p.mesh.name));
    assert.equal(looseCovers.length, 3, 'The roof and vent sheets separate into their own rigid panels');
    assert(looseCovers.every(p => p.body.shapes[0] instanceof CANNON.ConvexPolyhedron && p.body.shapes[0].vertices.length === 8));
    assert(!physics.debris.some(p => p.mesh.name === circuitBoard.name), 'The electronics stay in the tray when the outer housing breaks');
    assert(!mount.visible && !crt.body.world && physics.debris.some(d => d.mesh.name === 'CRT casing shard'));
    assert.equal(impacts.material, 'casing', 'A hit on the monitor shell uses a hollow plastic break');
    crt.update(.11, observer, false);
    assert(zap.visible && core.getObjectByName('Electrical discharge') === zap, 'The discharge follows the exposed tray while the rat leaves');
    crt.update(.46, observer, false);
    assert(!operator.visible && !zap.visible, 'The rat disappears on the discharge');
    assert.deepEqual(ratSounds.map(event => event.cue), ['reveal','teleport'], 'Each cue fires exactly once per reveal');
    assert(ratSounds.every(event => event.point.distanceTo(mount.position) < 1.3), 'The sounds originate at the actual relocated cabinet');
    const coreHit = aim.intersectObject(core, true)[0];
    assert(coreHit && coreHit.object.userData.propBody === coreBody, 'The hardware exposed through the glass receives the next blow');
    const fittings = ['Chassis floor tray','Chassis rear bulkhead','Workshop task lamp','Woven work mat','CRT tube and deflection yoke','CRT power supply'];
    const installed = fittings.map(name => {
      const meshes = [];
      interior.getObjectByName(name).traverse(o => { if (o.isMesh) meshes.push(o); });
      return { name, meshes };
    });
    physics.hit(coreHit.object, coreHit.point, aim.ray.direction, 2, 0);
    assert(!core.visible && !coreBody.world);
    for (const { name, meshes } of installed) {
      const piece = physics.debris.find(p => p.mesh.name === name);
      assert(piece?.body.world && meshes.every(mesh => piece.mesh.children.some(child =>
        child.geometry === mesh.geometry && child.material === mesh.material &&
        child.matrixWorld.elements.every((v,i) => Math.abs(v - mesh.matrixWorld.elements[i]) < 1e-6))),
        name + ' enters physics at the same pose with its mounted geometry and materials');
    }
    const terminalParts = ['Monitor casing','Miniature keyboard','Phosphor tube','Steel work desk'];
    assert.equal(physics.debris.filter(d => terminalParts.includes(d.mesh.name)).length,4,'The desk, terminal and tube become separate grab targets');
    const boards = physics.debris.filter(piece => piece.mesh.name === circuitBoard.name);
    assert.equal(boards.length, 1, 'The populated board comes loose as one piece when the case breaks');
    const releasedBoard = boards[0].mesh.children.find(piece => piece.geometry === circuitBoard.geometry);
    assert(releasedBoard && physics.canGrab(releasedBoard), 'The actual electronics remain on the loose, grabbable board');
    physics.hit(mug.children[0],mug.position,direction,1.4,0);
    assert(!mug.visible && physics.debris.filter(d=>d.mesh.name.startsWith('Mini mug ceramic piece')).length === 3,'The mug breaks along its irregular joins');
    assert.equal(physics.broken,1,'Breaking the miniature contents does not count as another office prop');
    assert.equal(physics.broken, 1, 'Opening and then breaking the case counts as one monitor');
    physics.reset(); equipment.reset(); crt.reset();
    assert(lids.morphTargetInfluences.every(w => w === 0) && tail.morphTargetInfluences[0] === 0,
      'Reset restores open eyes and a resting tail for the next visit');
    assert.equal(crt.body.shapes.length, allShapes); assert(glass.object.parent);
  }
  for (const z of [2.6, 4]) {
    const origin = new THREE.Vector3(0, 2.85, z);
    const aim = () => new THREE.Raycaster(origin, mount.localToWorld(new THREE.Vector3(0, .1, 0)).sub(origin).normalize());
    const glass = physics.closestHit(aim(), 12);
    assert(glass.object.material.isMeshBasicMaterial);
    physics.hit(glass.object, glass.point, aim().ray.direction, 2, 0);
    const observer = new THREE.PerspectiveCamera(); observer.position.copy(origin);
    for (let i = 0; i < 120; i++) { physics.step(1/60); crt.update(1/60,observer,false); }
    assert(physics.debris.some(d=>d.mesh.name.startsWith('Mini mug ceramic piece')), 'The falling mug shatters on contact with the desk or carpet');
    const behindGlass = physics.closestHit(aim(), 12);
    assert(behindGlass?.object.userData.propBody === crt.body,
      `Cubicle trim must stay behind the open monitor when the shards settle. Hit ${behindGlass?.object.name}`);
    const beforeKnock = ratSounds.length;
    const contact = new CANNON.ContactEquation(body, crt.body);
    contact.ni.set(1,0,0); body.velocity.set(.12,0,0);
    crt.body.dispatchEvent({ type: 'collide', body, contact });
    assert.equal(ratSounds.length, beforeKnock, 'A resting or slow desk contact leaves the rat at work');
    body.velocity.set(3,0,0); crt.body.dispatchEvent({ type: 'collide', body, contact });
    assert.equal(ratSounds.length, beforeKnock + 1, 'A moving prop striking the open cabinet triggers the discharge');
    physics.reset(); equipment.reset(); crt.reset();
  }
  for (const angle of [.7, -1.25]) {
    const drop = new THREE.Vector3(1, 3, 1);
    const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(.4, angle, -.2));
    physics.releaseProp(crt.body, drop, rotation, 1, new THREE.Vector3(.4, 0, -.2));
    const intact = new THREE.Box3().setFromObject(mount, true);
    crt.play(); assert(!video.paused);
    assert(physics.beginGrab(mount, drop));
    physics.hit(mount, drop, direction, 2, 0);
    assert(crt.broken && video.paused && !mount.visible && !crt.body.world && physics.world.constraints.length === 0);
    assert(physics.debris.some(d => d.mesh.name === 'CRT glass shard') && physics.debris.some(d => d.mesh.name === 'CRT casing shard'));
    const shards = new THREE.Box3();
    for (const { mesh, body } of physics.debris) {
      assert(body.shapes.length > 0 && body.shapes.length <= 3 && body.shapes.every(shape => shape instanceof CANNON.Box || shape.vertices.length <= 14), 'CRT debris uses small surface colliders');
      if (mesh.name !== 'CRT glass shard' && mesh.name !== 'CRT casing shard') continue;
      // Only count the original shell surfaces, excluding the inset cut faces.
      const positions = mesh.geometry.getAttribute('position');
      for (let i = 0; i < positions.count; i++) shards.expandByPoint(new THREE.Vector3().fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld));
      assert(mesh.quaternion.angleTo(rotation) < 1e-6 && physics.canGrab(mesh));
    }
    const core = scene.getObjectByName('Exposed CRT chassis');
    assert(core.visible && physics.canGrab(core) && core.getObjectByName('CRT power supply'),
      'A direct blow to the closed case also uncovers the populated tray');
    assert(shards.min.distanceTo(intact.min) < 1e-5 && shards.max.distanceTo(intact.max) < 1e-5, 'The broken screen and housing must occupy the intact silhouette at the point of impact');
    crt.play(); assert(video.paused, 'A gesture after smashing the monitor cannot restart the decoder');
    physics.hit(mount, drop, direction, 2, 0);
    assert.equal(physics.broken, 1);
    physics.reset(); equipment.reset(); crt.reset();
    assert(!crt.broken && mount.visible && crt.body.world && !physics.debris.length && video.currentTime === 0);
    assert(!core.visible && !core.userData.propBody.world && mount.getObjectByName('Mounted CRT chassis').visible,
      'Resetting an exposed tray restores the closed monitor');
    assert.equal(physics.world.bodies.length, fullyEquipped + 1);
  }
  crt.disposeMedia(); assert(!video.src && video.paused);
  // Exercise a real floor contact and the swept tabletop with the same object.
  impacts.recordDrops = true;
  const dropPhone = (x, y, z) => {
    impacts.drops.length = 0;
    physics.releaseProp(phone.userData.propBody, new THREE.Vector3(x, y, z), new THREE.Quaternion(), 1, new THREE.Vector3());
    for (let frame = 0; frame < 150; frame++) physics.step(1 / 60);
    return impacts.drops.filter(hit => hit.material === 'metal' && hit.mass === .22);
  };
  const low = dropPhone(4, .4, 2.7), high = dropPhone(4, 2.6, 2.7);
  assert(low[0]?.carpet && high[0]?.carpet && high[0].speed > 2 * low[0].speed);
  assert(Math.abs(high[0].x - 4) < .2 && Math.abs(high[0].y) < .08, 'Pan and damping must use the actual floor contact');
  const deskLandings = dropPhone(-1.54, layout.tableY + .65, -.9);
  assert(deskLandings.some(hit => hit.support === 'wood' && hit.y > layout.tableY - .09), 'The swept tabletop reports its wood contact at the drop point');
  impacts.drops.length = 0;
  for (let frame = 0; frame < 120; frame++) physics.step(1 / 60);
  assert.equal(impacts.drops.length, 0, 'Settled contact manifolds are silent');
  const wall = physics.panels.find(panel => panel.front && !panel.broken);
  const soundsBeforeFood = impacts.hits;
  physics.hit(wall.mesh, wall.mesh.position, direction, .1, 0, 'fractures-only');
  assert.equal(impacts.hits, soundsBeforeFood + 1, 'Food adds one plaster break when it opens the wall');
  assert(impacts.material === 'plaster' && impacts.isBreak && wall.broken);
  physics.hit(wall.mesh, wall.mesh.position, direction, 2, 0);
  assert.equal(impacts.hits, soundsBeforeFood + 1, 'The removed cell cannot make a second crack');
  const top = scene.getObjectByName('Desktop back 1');
  physics.hit(top, top.getWorldPosition(new THREE.Vector3()), direction, 3, 0);
  assert(impacts.material === 'wood' && impacts.isBreak);
  const beforeBreach = impacts.hits;
  physics.openExit();
  assert.equal(impacts.hits, beforeBreach + 1, 'Opening many wall panels together produces one main crack');
  console.log('Office impact checks passed for CRT glass, copier, desk landings, carpet, drop energy and sleeping bodies.');
  {
    const { PrinterPizza } = await import(pathToFileURL(path.join(temporary, 'printer-pizza.mjs')));
    const foodContacts = [];
    const pizza = new PrinterPizza(scene, physics, resources, (kind, point) => foodContacts.push({ kind, point: point.clone() }));
    const target = new THREE.Vector3(0, 2, -3), pose = new THREE.Matrix4().makeTranslation(0, 2, 1);
    assert.equal(pizza.launch(pose, target), undefined, 'Pizza stays hidden in the copier');
    revealedSlice = pizza;
    physics.hit(printer, printer.localToWorld(new THREE.Vector3(.11,.36,.28)), direction, 3, 0);
    assert(pizza.available && pizza.body.world && pizza.root.position.y > .5);
    const lid = scene.getObjectByName('Scanner lid'), bed = scene.getObjectByName('Scanner bed');
    let opening = 0;
    for (let i = 0; i < 120; i++) {
      equipment.updatePrinter(1 / 60);
      physics.step(1 / 60);
      if (physics.world.constraints.some(j => j instanceof CANNON.HingeConstraint)) {
        opening = Math.max(opening, lid.quaternion.angleTo(bed.quaternion));
      }
    }
    assert(opening > .05 && !physics.world.constraints.some(j => j instanceof CANNON.HingeConstraint),
      'The lid pivots away from the scanner before the hinge lets go');
    const cover = scene.getObjectByName('Feeder cover');
    assert.equal(cover.userData.propBody.collisionFilterMask, -1,
      'The feeder re-enables all contacts after the initial split');
    assert(cover.visible && !scene.getObjectByName('Copier cabinet').visible && cover.position.y < 1.05,
      'Breaking the scanner unclips its supports and lets the feeder fall');
    assert(pizza.root.position.y < .12 && physics.canGrab(pizza.root),
      'The slice falls from the machine onto the carpet and stays available for pickup');
    physics.setPropEnabled(pizza.body, false); // pickup
    for (let i = 6; i > 0; i--) {
      assert.equal(pizza.pepperoniLeft, i);
      assert.equal(pizza.launch(pose, target), 'pepperoni');
      assert.equal(pizza.held.children.filter(m => m.visible).length, i);
    }
    assert.equal(pizza.launch(pose, target), 'slice');
    assert.equal(pizza.launch(pose, target), undefined, 'The empty hand cannot throw another slice');
    for(let i = 0; i < 75; i++) pizza.update(1/60, () => {});
    assert(pizza.body.world && pizza.root.visible && !pizza.root.userData.weapon,
      'The bare slice lands as a movable prop after its last throw');
    pizza.reset();
    assert(!pizza.root.visible && !pizza.body.world && pizza.held.children.every(m => m.visible));
    foodContacts.length = 0;
    const floorTarget = new THREE.Vector3(4.15, 0, 2.5);
    pizza.reveal(new THREE.Vector3(4.15, 1.4, 3.5), new THREE.Quaternion(), new THREE.Vector3());
    physics.setPropEnabled(pizza.body, false);
    const hand = new THREE.Matrix4().makeTranslation(4.15, 1.4, 3.5);
    for (let i = 0; i < 7; i++) pizza.launch(hand, floorTarget);
    assert.equal(foodContacts.length, 0, 'The food contact is silent while airborne');
    for (let i = 0; i < 40; i++) pizza.update(1/60, () => {});
    assert.deepEqual(foodContacts.map(hit => hit.kind).sort(), [...Array(6).fill('pepperoni'), 'slice']);
    assert(foodContacts.every(hit => Math.abs(hit.point.y) < 1e-6 && hit.point.distanceTo(floorTarget) < .12),
      'Each wet impact uses the actual intersection with the office carpet');
    pizza.reset();
    pizza.reveal(new THREE.Vector3(0, 15, 0), new THREE.Quaternion(), new THREE.Vector3());
    physics.setPropEnabled(pizza.body, false);
    pizza.launch(new THREE.Matrix4().makeTranslation(0, 15, 0), new THREE.Vector3(0, 30, 0));
    for (let i = 0; i < 150; i++) pizza.update(1/60, () => {});
    assert.equal(foodContacts.length, 7, 'A projectile expiring in empty space makes no contact sound');
    pizza.reset();

    const emptyRoom = new THREE.Scene(), shell = new OfficeDestruction(emptyRoom, 36);
    const impacts = [], slice = new PrinterPizza(emptyRoom, shell, resources, (_, p) => impacts.push(p.clone()));
    const origin = new THREE.Vector3(.1, 2.3, 2), heldPose = new THREE.Matrix4().makeTranslation(...origin.toArray());
    const pick = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, 0, -1));
    for (const fps of [24, 120]) {
      shell.reset(); slice.reset(); impacts.length = 0;
      slice.reveal(origin, new THREE.Quaternion(), new THREE.Vector3()); shell.setPropEnabled(slice.body, false);
      const center = shell.panels.find(p => p.front && !p.support.framed);
      const [a, b] = center.support.outline;
      const middle = a.clone().lerp(b, .5);
      const inward = new THREE.Vector2(center.mesh.position.x, center.mesh.position.y).sub(middle).normalize();
      const aimAt = (x, y) => {
        pick.ray.origin.set(x, y, origin.z);
        return shell.closestHit(pick, 15).point;
      };
      const withinEdge = middle.clone().addScaledVector(inward, .14);
      const target = aimAt(withinEdge.x, withinEdge.y);
      const throwAt = target => {
        const shot = slice.launch(heldPose, target);
        for (let i = 0; i < Math.ceil(1.5 * fps); i++) slice.update(1 / fps, () => {});
        return shot;
      };
      assert.equal(throwAt(target), 'pepperoni');
      assert(center.broken && !center.mesh.visible && !center.body.world && shell.broken === 1,
        'A single topping must remove the plaster at its contact from both the rendered wall and collision wall');
      const vertices = shell.wallGeometry.getAttribute('position').array;
      assert(vertices.subarray(3 * center.start, 3 * (center.start + center.count)).every(v => v === 0));
      assert(impacts.length === 1 && impacts[0].distanceTo(target) < .003, 'The topping must reach the aimed point across frame rates');
      shell.clearWallDebris();
      throwAt(target);
      assert.equal(impacts.length, 1, 'A topping fits through an opening with clearance and cannot damage a distant edge');
      assert.equal(shell.broken, 1);
      const graze = middle.clone().addScaledVector(inward, .008);
      throwAt(new THREE.Vector3(graze.x, graze.y, target.z));
      assert.equal(shell.broken, 2, 'A topping that actually grazes the opening must dislodge the adjacent panel');
      shell.clearWallDebris();
      while (slice.pepperoniLeft) throwAt(target);
      const intact = shell.panels.find(p => p.front && !p.broken && p.mesh.position.distanceTo(center.mesh.position) > 3);
      const lastTarget = aimAt(intact.mesh.position.x, intact.mesh.position.y);
      assert.equal(throwAt(lastTarget), 'slice');
      assert(intact.broken && !intact.body.world && shell.broken === 3 && slice.body.world);
      assert(impacts.at(-1).distanceTo(lastTarget) < .003, 'The slower, heavier slice still hits the selected spot');
    }
    shell.dispose();
  }
  {
    const { paperPlane, PlaneBlast } = await import(pathToFileURL(path.join(temporary, 'paper-plane.mjs')));
    const office = new THREE.Scene(), physics = new OfficeDestruction(office, 24);
    const plane = paperPlane(office, physics, resources);
    assert.equal(plane.hit.userData.weapon, 'plane');
    const fx = new PlaneBlast(office, resources);
    const camera = new THREE.PerspectiveCamera();
    const pose = new THREE.Matrix4().makeTranslation(0, 0, -1);
    const smoke = office.getObjectByName('Pink smoke and embers');
    const spark = smoke.geometry.getAttribute('spark'), card = new THREE.Matrix4();
    for (const distance of [1, 4, 9]) {
      fx.fire(new THREE.Vector3(0, 0, -distance), true, new THREE.Vector3(0, 0, 1));
      let glints = 0;
      for (let frame = 0; frame < 100; frame++) {
        fx.update(1 / 60, pose, camera, false);
        for (let i = 0; i < smoke.count; i++) {
          if (spark.getZ(i) !== 5) continue; // Four-point glints
          smoke.getMatrixAt(i, card);
          const width = card.elements[0], depth = -card.elements[14];
          assert(width > 0 && width < .16 && width < .03 * depth, 'Glints stay small even on point-blank impacts');
          glints++;
        }
      }
      assert(glints > 0 && !smoke.visible, 'Every burst sparkles and dissipates while the plane is held');
      fx.reset();
    }
    for (let i = 0; i < 8; i++) {
      fx.fire(new THREE.Vector3(1, 2, -5), true);
      fx.update(.02, pose, camera, false);
      assert(smoke.visible && smoke.count <= 160, 'Consecutive shots use a fixed particle budget');
    }
    fx.reset();
    fx.update(.02, null, camera, false);
    assert(!smoke.visible && smoke.count === 0, 'Reset cancels smoke and fire immediately');
    fx.fire(new THREE.Vector3(1, 2, -5), false);
    fx.update(.02, pose, camera, false);
    assert(!smoke.visible, 'A shot through a hole has beams but no mid-air explosion');
    fx.fire(new THREE.Vector3(1, 2, -5), true);
    fx.update(.02, pose, camera, true);
    assert(smoke.visible && smoke.count <= 14);
    for (let i = 0; i < 120; i++) fx.update(.02, null, camera, false);
    assert(!smoke.visible, 'Dropping the plane lets the last fire die out');
  }

  {
    const { prepareCeilingNest } = await import(pathToFileURL(path.join(temporary, 'ceiling-nest.mjs')));
    const office = new THREE.Scene(), physics = new OfficeDestruction(office, 24);
    const light = new THREE.MeshStandardMaterial({ emissive: 0xffffe8 }), unlit = new THREE.MeshStandardMaterial();
    const geometry = new THREE.BoxGeometry(2, .1, 2.4); resources.push(geometry, light, unlit);
    for (const x of [-3, 3]) {
      const tile = new THREE.Mesh(geometry, light); tile.position.set(x, 4.85, -5.2); office.add(tile);
      const support = physics.addStaticBox(tile.position, new THREE.Vector3(1, .05, 1.2));
      physics.addFracturableMesh(tile, { kind: 'metal', pieces: 4, body: support,
        suspendedTile: { brokenMaterial: unlit, onOpen: x > 0 ? prepareCeilingNest(physics, support, resources) : undefined } });
    }
    const cast = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
    const names = ['Pigeon nest','Pigeon egg 1','Pigeon egg 2'];
    const idle = physics.world.bodies.length;
    for (const x of [-3, 3, 3]) {
      cast.ray.origin.set(x, 4.4, -5.2);
      const contact = physics.projectileHit(cast, 2); assert(contact);
      physics.hit(contact.object, contact.point, cast.ray.direction, 2, 0);
      const part = contact.object.userData.fracturable;
      assert.equal(physics.broken, 1);
      assert(part.chunks.length && part.chunks.every(chunk => chunk.dynamic && chunk.body.velocity.y < 0 && chunk.mesh.material === unlit),
        'A diffuser shot from below releases the whole tile into the room and switches its fragments off');
      const contents = names.map(name => office.getObjectByName(name));
      if (x < 0) assert(contents.every(piece => !piece), 'The other lamp cannot spill the nest');
      else {
        assert(contents.every(piece => piece?.position.y > 4.9 && piece.userData.detachedBody.world === physics.world));
        assert.equal(physics.debris.length, part.chunks.length + 3);
      }
      for (let i = 0; i < 90; i++) physics.step(1 / 60);
      assert(!physics.projectileHit(cast, 3), 'A clear opening must exist all the way through the fixture');
      if (x > 0) assert(contents.every(piece => piece.position.y < .45 && piece.position.y >= 0),
        'The nest and its two eggs must clear the hole and collide with the ground');
      physics.reset();
      assert(names.every(name => !office.getObjectByName(name)) && physics.world.bodies.length === idle);
    }
    physics.dispose();
  }
  {
    const { StarBeam } = await import(pathToFileURL(path.join(temporary, 'star-beam.mjs')));
    const office = new THREE.Scene(), field = new OfficeDestruction(office, 16);
    const cube = new THREE.BoxGeometry(.2, .2, .2), material = new THREE.MeshBasicMaterial();
    const prop = (x, z, mass = .5) => {
      const mesh = new THREE.Mesh(cube, material);
      mesh.position.set(x, .8, z); office.add(mesh); mesh.updateMatrixWorld();
      return field.addProp(mesh, new THREE.Vector3(.1, .1, .1), mass);
    };
    const first = prop(0, -2, 8), nearby = prop(.31, -1.35), occluded = prop(0, -2.75);
    const camera = new THREE.PerspectiveCamera(); camera.position.set(0, .8, 0); camera.updateMatrixWorld();
    const ray = new THREE.Raycaster(camera.position, new THREE.Vector3(0, 0, -1));
    const tip = new THREE.Vector3(.12, .75, -.2);
    const beam = new StarBeam(office, resources, '#D8FF56');
    const buffer = beam.mesh.geometry.getAttribute('position').array;
    beam.update(0, tip, ray, camera, field, false);
    assert(Math.abs(beam.contact.z + 1.9) < .01 && beam.mesh.visible);
    assert(first.velocity.y > 1.8 && first.velocity.z < -1.8 && nearby.velocity.y > 0,
      'The first electric pulse visibly lifts and kicks even an 8 kg prop and conducts to a nearby object');
    assert.equal(occluded.velocity.length(), 0, 'A body behind the first obstruction must remain still');
    const impulses = beam.thrown;
    // Keep all targets in place to test a worst-case sustained hit on one body.
    for (let i = 1; i < 180; i++) beam.update(i / 60, tip, ray, camera, field, true);
    assert(beam.thrown > impulses && first.velocity.length() <= 8.00001 && first.angularVelocity.length() <= 11.00001);
    assert(beam.mesh.geometry.drawRange.count <= beam.mesh.geometry.index.count);
    assert.equal(beam.mesh.geometry.getAttribute('position').array, buffer, 'Discharges reuse their vertex buffer');
    beam.stop(); assert(!beam.mesh.visible);
    beam.reset(); assert.equal(beam.thrown + beam.pulses, 0);
    // A held sweep touches fresh plaster well above the props. Verify the
    // rendered openings and their moving silhouettes through the gameplay beam.
    const origin = new THREE.Vector3(-2.2, 3.3, -1);
    ray.ray.origin.copy(origin);
    const firstPanel = field.closestHit(ray, 12)?.object.userData.panel;
    assert(firstPanel?.front);
    const adjoining = firstPanel.support.neighbours[0];
    const seam = firstPanel.support.outline.filter(point =>
      adjoining.support.outline.some(other => other.distanceToSquared(point) < 1e-10));
    assert.equal(seam.length, 2, 'The two plaster cells share an actual edge');
    const edgeMidpoint = seam[0].clone().lerp(seam[1], .5);
    origin.set(edgeMidpoint.x, edgeMidpoint.y, -1);
    origin.x += (firstPanel.mesh.position.x - origin.x) * .04;
    origin.y += (firstPanel.mesh.position.y - origin.y) * .04;
    ray.ray.origin.copy(origin);
    const directHit = field.closestHit(ray, 12);
    assert(directHit?.object === firstPanel.mesh, 'Both shots land just inside the same edge');
    field.hit(directHit.object, directHit.point, ray.ray.direction, 2, 0);
    assert(firstPanel.broken && field.broken === 1 && !adjoining.broken,
      'A normal direct hit releases only the struck cell when the surrounding plaster is supported');
    field.reset();
    beam.update(4, origin, ray, camera, field, false);
    assert(firstPanel.broken && !field.collisionTargets.includes(firstPanel.mesh),
      'The first beam pulse against fresh plaster must clear a real opening');
    assert(adjoining.broken && !field.collisionTargets.includes(adjoining.mesh) && field.broken === 2,
      'The first electric pulse also tears out the cell across the shared seam and leaves all other plaster intact');
    origin.x = 2.2;
    ray.ray.origin.copy(origin);
    const nextPanel = field.closestHit(ray, 12)?.object.userData.panel;
    assert(nextPanel?.front && !nextPanel.broken);
    for (let frame = 1; frame <= 12; frame++) {
      field.step(1/60);
      beam.update(4 + frame/60, origin, ray, camera, field, false);
    }
    assert(nextPanel.broken && !field.collisionTargets.includes(nextPanel.mesh),
      'Sweeping a held beam to fresh plaster must open it on the next pulse');
    assert(nextPanel.fragments.some(piece => field.debris.some(shard => shard.mesh.geometry === piece.geometry && shard.body.world)),
      'The second impact also releases physical wall fragments');
    beam.reset();
    field.dispose(); cube.dispose(); material.dispose();
  }
  physics.dispose(); resources.forEach(resource => resource.dispose()); monitor.geometry.dispose(); monitor.material.dispose();
  assert.equal(physics.world.bodies.length, 0);
  assert.equal(failures.length, 0, failures[0]);
  console.log(`Jobs physics passed: equivalent convex hulls (${triangleFaces}→${faceAxes} face axes, ${oldEdgeAxes}→${newEdgeAxes} edge axes; contact triangles retained), fast rotated monitor impacts, support collapse, real openings, outdoor visibility and wall-debris cleanup/replay, shadow invalidation, decoration restoration, pickup/reset. Worst penetration ${(worstPenetration * 1000).toFixed(1)}mm; ${Math.round(performance.now() - start)}ms.`);
} finally {
  console.error = originalError;
  Math.random = originalRandom;
  await fs.rm(temporary, { recursive: true, force: true });
}
