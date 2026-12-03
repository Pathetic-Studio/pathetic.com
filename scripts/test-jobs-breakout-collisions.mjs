import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import * as THREE from 'three';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'jobs-collisions-'));
const started = performance.now();
const transpile = source => ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020,
} }).outputText;
const square = [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]].map(([x, y]) => new THREE.Vector3(x, y, 0));
const camera = new THREE.PerspectiveCamera(60, 1.5, .06, 450);
camera.updateMatrixWorld(true);

function body(x, depth, scale, held = false, parts = [square]) {
  const object = new THREE.Object3D(); object.position.set(x, 0, -depth); object.scale.setScalar(scale);
  return { key: {}, object, velocity: new THREE.Vector3(), parts, held, active: held, inverseMass: 1 };
}
const viewDepth = object => -object.position.clone().applyMatrix4(camera.matrixWorldInverse).z;

try {
  await fs.symlink(path.join(root, 'node_modules'), path.join(temporary, 'node_modules'), 'dir');
  await fs.writeFile(path.join(temporary, 'contacts.mjs'), transpile(await fs.readFile(path.join(root, 'components/jobs/breakout/landscape-contact.ts'), 'utf8')));
  const { LandscapeContactSolver } = await import(pathToFileURL(path.join(temporary, 'contacts.mjs')));
  let checks = 0;

  // A near star and a distant pigeon have the same visual radius here. They
  // must push at their visible edges without moving to a different depth plane.
  for (const reverse of [false, true]) for (const fps of [30, 60, 120]) {
    const solver = new LandscapeContactSolver();
    const star = body(reverse ? 0 : -1.3, 6, 1, !reverse);
    const pigeon = body(reverse ? -3.9 : 0, 18, 3, reverse);
    const held = reverse ? pigeon : star, pushed = reverse ? star : pigeon;
    const originalScale = held.object.scale.clone(), pushedScale = pushed.object.scale.clone();
    const heldDepth = viewDepth(held.object), pushedDepth = viewDepth(pushed.object);
    solver.solve([star, pigeon], camera, 1 / fps);
    held.object.position.x = reverse ? -2.4 : -.8;
    held.velocity.x = reverse ? 30 : 10;
    const commanded = held.object.position.clone();
    solver.solve([star, pigeon], camera, 1 / fps);
    assert(pushed.object.position.x > .001 && pushed.velocity.x > .001, 'Dragging either object must transfer both separation and momentum to the other');
    assert(held.object.position.distanceTo(commanded) < 1e-8, 'A held object must retain ownership of its cursor target');
    assert(Math.abs(viewDepth(held.object) - heldDepth) < 1e-8 && Math.abs(viewDepth(pushed.object) - pushedDepth) < 1e-8, 'Contacts cannot change apparent size by shifting objects in depth');
    assert(held.object.scale.equals(originalScale) && pushed.object.scale.equals(pushedScale), 'Contacts must never rescale either object');
    assert(solver.snapshot().contacts > 0); checks++;
  }

  {
    camera.position.set(2, 4, 3); camera.rotation.set(-.4, .8, .08); camera.updateMatrixWorld(true);
    const solver = new LandscapeContactSolver(), held = body(-1.3, 6, 1, true), free = body(0, 18, 3);
    for (const entry of [held, free]) { entry.object.position.applyMatrix4(camera.matrixWorld); entry.object.quaternion.copy(camera.quaternion); }
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion), before = free.object.position.clone();
    solver.solve([held, free], camera, 1 / 60);
    held.object.position.copy(new THREE.Vector3(-.8, 0, -6).applyMatrix4(camera.matrixWorld));
    held.velocity.copy(right).multiplyScalar(10);
    solver.solve([held, free], camera, 1 / 60);
    assert(free.object.position.clone().sub(before).dot(right) > .001 && free.velocity.dot(right) > .001, 'Contacts after a camera turn must push along the visible right axis');
    assert(Math.abs(viewDepth(held.object) - 6) < 1e-8 && Math.abs(viewDepth(free.object) - 18) < 1e-8, 'Camera-relative depth must stay fixed after a rotated-view contact');
    camera.position.set(0, 0, 0); camera.rotation.set(0, 0, 0); camera.updateMatrixWorld(true); checks++;
  }

  // A fast throw crosses the entire silhouette within one frame. End-position
  // overlap alone misses this, especially on lower-refresh mobile devices.
  for (const fps of [30, 60, 120]) {
    const solver = new LandscapeContactSolver(), moving = body(-2.4, 6, 1), resting = body(0, 18, 3);
    moving.active = true; moving.velocity.x = 28;
    solver.solve([moving, resting], camera, 1 / fps);
    moving.object.position.x = 2.4;
    solver.solve([moving, resting], camera, 1 / fps);
    assert(solver.snapshot().contacts > 0, `Swept contact must catch a one-frame crossing at ${fps}fps`);
    assert(resting.velocity.x > .001 || resting.object.position.x > .001, 'A fast crossing must push the target rather than phase through it');
    assert(viewDepth(moving.object) === 6 && viewDepth(resting.object) === 18);
    checks++;
  }

  {
    const solver = new LandscapeContactSolver(), a = body(-1.3, 6, 1), b = body(0, 6, 1);
    a.active = true; a.velocity.x = 8;
    solver.solve([a, b], camera, 1 / 60);
    a.object.position.x = -.8;
    solver.solve([a, b], camera, 1 / 60);
    assert(b.velocity.x > 0 && a.velocity.x < 8, 'Two free stars must exchange momentum, not only change positions');
    assert(Math.abs(a.velocity.x + b.velocity.x - 8) < 1e-6, 'Equal-mass contacts must not manufacture net horizontal momentum');
    assert(a.object.position.x < -.8 && b.object.position.x > 0, 'Two free objects must share the separation'); checks++;
  }

  // The pigeon callback owns terrain contact. If grass blocks its downward
  // separation, the star must take the remainder instead of forcing it through.
  {
    const solver = new LandscapeContactSolver(), star = body(0, 6, 1, true), pigeon = body(0, 18, 3);
    star.object.position.y = 1.3;
    let groundChecks = 0;
    pigeon.translate = delta => { pigeon.object.position.add(delta); pigeon.object.position.y = Math.max(0, pigeon.object.position.y); groundChecks++; };
    solver.solve([star, pigeon], camera, 1 / 60);
    star.object.position.y = .8; star.velocity.y = -8;
    solver.solve([star, pigeon], camera, 1 / 60);
    assert(groundChecks > 0 && pigeon.object.position.y === 0, 'Mutual contacts must honor the ground clamp callback');
    assert(star.object.position.y > .99, 'A held star must absorb separation that the grounded pigeon cannot accept'); checks++;
  }

  // No hidden physics should wake an idle composition just because the camera
  // turns or the quiet spring bob changes the projected overlap slightly.
  {
    const solver = new LandscapeContactSolver(), a = body(0, 6, 1), b = body(0, 18, 3);
    const aHome = a.object.position.clone(), bHome = b.object.position.clone();
    solver.solve([a, b], camera, 1 / 60);
    camera.position.set(.1, .035, 0); camera.rotation.set(.04, -.06, 0); camera.updateMatrixWorld(true);
    a.velocity.y = .08; a.object.position.y += .001;
    const actualBob = a.object.position.clone();
    solver.solve([a, b], camera, 1 / 60);
    assert(a.object.position.equals(actualBob) && b.object.position.equals(bHome), 'Camera parallax and idle bob must not create a collision response');
    assert.equal(solver.snapshot().contacts, 0);
    assert.equal(b.velocity.lengthSq(), 0);
    camera.position.set(0, 0, 0); camera.rotation.set(0, 0, 0); camera.updateMatrixWorld(true);
    a.object.position.copy(aHome); checks++;
  }

  // Use the actual concave star outline; its upper-right notch is empty space,
  // not a solid circle or the convex hull between its outer points.
  {
    const source = ts.createSourceFile('office-visuals.ts', await fs.readFile(path.join(root, 'components/jobs/office-visuals.ts'), 'utf8'), ts.ScriptTarget.Latest, true);
    const shapeFunction = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'createJobStarShape');
    await fs.writeFile(path.join(temporary, 'shape.mjs'), transpile('import * as THREE from "three";\n' + ts.createPrinter().printNode(ts.EmitHint.Unspecified, shapeFunction, source)));
    const { createJobStarShape } = await import(pathToFileURL(path.join(temporary, 'shape.mjs')));
    const outline = createJobStarShape().getPoints();
    const triangles = THREE.ShapeUtils.triangulateShape(outline, []);
    const parts = triangles.map(indices => indices.map(index => new THREE.Vector3(outline[index].x, outline[index].y, 0)));
    const solver = new LandscapeContactSolver(), star = body(0, 10, 1, false, parts), probe = body(.22, 10, .02, true);
    probe.object.position.y = .25;
    solver.solve([star, probe], camera, 1 / 60);
    assert.equal(solver.snapshot().contacts, 0, 'A small object inside a visible star notch must not hit an oversized convex proxy');
    probe.object.position.set(.04, .02, -10); probe.velocity.set(-1, -1, 0);
    solver.solve([star, probe], camera, 1 / 60);
    assert(solver.snapshot().contacts > 0, 'The same proxy must collide when moved into the solid centre'); checks++;
  }

  // Root supplies only included jobs. Omitted objects must not stay in a stale
  // broadphase or be swept across the scene after a filter/layout reset.
  {
    const solver = new LandscapeContactSolver(), kept = body(-1.3, 6, 1, true), omitted = body(0, 18, 3);
    solver.solve([kept, omitted], camera, 1 / 60);
    const untouched = omitted.object.position.clone();
    kept.object.position.x = -.8; kept.velocity.x = 10;
    solver.solve([kept], camera, 1 / 60);
    assert(omitted.object.position.equals(untouched) && omitted.velocity.lengthSq() === 0, 'Filtered-out jobs cannot receive stale collision impulses');
    solver.reset(); kept.active = kept.held = false; kept.velocity.set(0, 0, 0); kept.object.position.x = 2.4;
    solver.solve([kept, omitted], camera, 1 / 60);
    assert.equal(solver.snapshot().contacts, 0, 'Reset must discard old sweep history before relayout'); checks++;
  }
  console.log(`Jobs contacts passed: ${checks} depth-preserving mutual pushes, swept30/60/120fps throws, concave star notches, idle/parallax stability, filter exclusion and reset; ${Math.round(performance.now() - started)}ms.`);
} finally {
  await fs.rm(temporary, { recursive: true, force: true });
}
