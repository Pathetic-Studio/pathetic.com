import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'jobs-pigeon-'));
const originalLoad = GLTFLoader.prototype.loadAsync, originalRandom = Math.random;
const started = performance.now(), resources = [];
try {
  await fs.symlink(path.join(root, 'node_modules'), path.join(temporary, 'node_modules'), 'dir');
  for (const name of ['pigeon-plumage', 'pigeon-flyby', 'landscape-contact', 'outdoor-material', 'landscape', 'sky', 'meadow-grass', 'meadow-flowers', 'vegetation-influence']) {
    const source = await fs.readFile(path.join(root, 'components/jobs/breakout', `${name}.ts`), 'utf8');
    const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText.replace(/from "\.\/([^"]+)"/g, 'from "./$1.mjs"');
    await fs.writeFile(path.join(temporary, `${name}.mjs`), output);
  }
  // Keep actual geometry, skeleton, authored poses and corrective morphs; omit
  // texture decoding so the same contact/lifecycle check can run in Node.
  const input = await fs.readFile(process.argv[2] ?? path.join(root, 'public/models/jobs-breakout/pigeon.glb'));
  const jsonLength = input.readUInt32LE(12), json = JSON.parse(input.subarray(20, 20 + jsonLength).toString());
  delete json.images; delete json.textures; delete json.materials;
  for (const mesh of json.meshes) for (const primitive of mesh.primitives) delete primitive.material;
  const raw = Buffer.from(JSON.stringify(json)), payload = Buffer.alloc(Math.ceil(raw.length / 4) * 4, 32); raw.copy(payload);
  const tail = input.subarray(20 + jsonLength), output = Buffer.alloc(20 + payload.length + tail.length);
  input.subarray(0, 12).copy(output); output.writeUInt32LE(output.length, 8);
  output.writeUInt32LE(payload.length, 12); output.writeUInt32LE(0x4e4f534a, 16); payload.copy(output, 20); tail.copy(output, 20 + payload.length);
  const buffer = output.buffer.slice(output.byteOffset, output.byteOffset + output.byteLength);
  const gltf = await new GLTFLoader().parseAsync(buffer, '');
  GLTFLoader.prototype.loadAsync = async () => gltf; Math.random = () => .5;
  const { PigeonFlyby } = await import(pathToFileURL(path.join(temporary, 'pigeon-flyby.mjs')));
  const { terrainHeight } = await import(pathToFileURL(path.join(temporary, 'landscape.mjs')));
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1.6, .1, 500);
  camera.position.set(0, 3, -10.5); camera.updateMatrixWorld(true);
  let compilations = 0, terrainQueries = 0;
  let coarsePointer = false;
  const canvas = { clientWidth: 1600, clientHeight: 900, ownerDocument: { defaultView: { matchMedia: () => ({ get matches() { return coarsePointer; } }) } } };
  const renderer = { domElement: canvas, initTexture() {}, async compileAsync() { compilations++; } };
  const cues = [];
  const bird = new PigeonFlyby(scene, renderer, resources, (x, z) => { terrainQueries++; return terrainHeight(x, z); },
    undefined, cue => cues.push(cue));
  bird.update(0, 0, camera, false, false);
  assert.equal(bird.loadStarted, false, 'An unopened office must not request the outdoor pigeon');
  bird.update(0, 0, camera, true, false);
  for (let wait = 0; wait < 20 && !bird.snapshot().loaded; wait++) await new Promise(resolve => setImmediate(resolve));
  assert(bird.snapshot().loaded, bird.snapshot().error ?? 'Pigeon should load asynchronously');
  assert(bird.snapshot().deadPose, 'The authored Dead pose must be available');
  bird.update(0, 0, camera, true, false); await Promise.resolve();
  assert.equal(compilations, 1); assert(bird.snapshot().prepared && !bird.snapshot().visible);

  // Aim at the rendered mesh's projected triangles and CSS pixels, rather
  // than only its Object3D origin. The moving target keeps a short click grace.
  const screenRay = (x, y) => {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(x / canvas.clientWidth * 2 - 1, 1 - y / canvas.clientHeight * 2), camera);
    return ray;
  };
  const firstFlight = bird.nextPass;
  bird.update(firstFlight, 1 / 60, camera, true, false);
  let pickTime = firstFlight + bird.duration * .3;
  bird.update(pickTime, 1 / 60, camera, true, false); bird.root.updateMatrixWorld(true);
  let liveMesh; gltf.scene.traverse(object => { if (object instanceof THREE.SkinnedMesh) liveMesh = object; });
  const trianglePoint = new THREE.Vector3(), triangleVertex = new THREE.Vector3(), pixels = [];
  for (let triangle = 0; triangle < liveMesh.geometry.index.count; triangle += 96) {
    trianglePoint.set(0, 0, 0);
    for (let corner = 0; corner < 3; corner++) {
      liveMesh.getVertexPosition(liveMesh.geometry.index.getX(triangle + corner), triangleVertex); trianglePoint.add(triangleVertex);
    }
    trianglePoint.multiplyScalar(1 / 3).applyMatrix4(liveMesh.matrixWorld).project(camera);
    const pixel = [(trianglePoint.x + 1) * canvas.clientWidth / 2, (1 - trianglePoint.y) * canvas.clientHeight / 2];
    assert(bird.hitTest(screenRay(...pixel)), 'Rendered body/wing pixels must be clickable'); pixels.push(pixel);
  }
  const firstFrame = bird.snapshot().pickScreen, centerY = (firstFrame.top + firstFrame.bottom) / 2;
  assert.equal(firstFrame.padding, 12);
  assert(bird.hitTest(screenRay(firstFrame.left - 11, centerY)), 'Desktop clicks have a modest12px allowance');
  assert(!bird.hitTest(screenRay(firstFrame.left - 18, centerY)), 'The allowance must not capture surrounding empty sky');
  const previousTarget = screenRay(firstFrame.right - 1, centerY);
  for (let frame = 0; frame < 5; frame++) { pickTime += 1 / 60; bird.update(pickTime, 1 / 60, camera, true, false); }
  assert(bird.hitTest(previousTarget), 'A target visible83ms ago must not slip away during a click');
  for (const pixel of pixels) assert(bird.hitTest(screenRay(...pixel)), 'Recent rendered body pixels remain clickable during ordinary click latency');
  previousTarget.far = .5; assert(!bird.hitTest(previousTarget), 'Screen tolerance must preserve ray distance limits'); previousTarget.far = Infinity;
  pickTime += .15; bird.update(pickTime, 1 / 60, camera, true, false);
  assert(!bird.hitTest(previousTarget), 'Old target locations expire instead of leaving a clickable sky trail');
  coarsePointer = true; pickTime += 1 / 60; bird.update(pickTime, 1 / 60, camera, true, false);
  const touchFrame = bird.snapshot().pickScreen, touchY = (touchFrame.top + touchFrame.bottom) / 2;
  assert.equal(touchFrame.padding, 18); assert(bird.hitTest(screenRay(touchFrame.left - 17, touchY)));
  assert(!bird.hitTest(screenRay(touchFrame.left - 22, touchY)), 'Touch padding must also remain bounded');
  canvas.clientWidth = 800; canvas.clientHeight = 600; camera.aspect = 800 / 600; camera.updateProjectionMatrix();
  pickTime += 1 / 60; bird.update(pickTime, 1 / 60, camera, true, false);
  assert.equal(bird.pickFrames.length, 1, 'Resizing must discard stale screen coordinates');
  camera.rotation.y = Math.PI; camera.updateMatrixWorld(true); pickTime += 1 / 60; bird.update(pickTime, 1 / 60, camera, true, false);
  assert.equal(bird.snapshot().pickScreen, null, 'A bird behind the view cannot keep a screen target');
  assert(!bird.hitTest(screenRay(400, 300)));
  camera.rotation.set(0, 0, 0); camera.aspect = 1.6; camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  canvas.clientWidth = 1600; canvas.clientHeight = 900; coarsePointer = false; bird.reset(); bird.update(0, 0, camera, true, false);
  bird.update(bird.nextPass, 1 / 60, camera, true, false);
  const endOfPass = bird.flightStart + bird.duration + .01;
  bird.update(endOfPass, 1 / 60, camera, true, false);
  const scheduled = bird.nextPass;
  assert(scheduled - endOfPass >= 24 && scheduled - endOfPass <= 38, 'A completed pass leaves as much quiet time as a hit');
  bird.update(endOfPass + 1, 1 / 60, camera, true, false, 8);
  assert.equal(bird.nextPass, scheduled, 'Opening the board between passes preserves the rest interval');
  bird.reset(); bird.update(0, 0, camera, true, false);

  const deadGeometry = bird.deadGeometry, deadMaterial = bird.deadMaterial;
  assert(!deadGeometry.getAttribute('skinIndex') && !deadGeometry.getAttribute('skinWeight') && Object.keys(deadGeometry.morphAttributes).length === 0, 'Corpses must be static geometry, without per-body animation');
  // Independently evaluate Dead and compare every baked vertex. Preserve its
  // upright orientation instead of adding a sideways roll at the moment of death.
  const standalone = await new GLTFLoader().parseAsync(buffer, '');
  const mixer = new THREE.AnimationMixer(standalone.scene);
  mixer.clipAction(standalone.animations.find(clip => clip.name === 'Dead')).setEffectiveWeight(1).play(); mixer.setTime(0);
  standalone.scene.updateMatrixWorld(true);
  let referenceMesh; standalone.scene.traverse(object => { if (object instanceof THREE.Mesh && !referenceMesh) referenceMesh = object; });
  const {shapePigeon} = await import(pathToFileURL(path.join(temporary, 'pigeon-plumage.mjs')));
  shapePigeon(referenceMesh.geometry);
  assert(deadGeometry.hasAttribute('plumage'), 'Folded birds retain their bind-space feather markings');
  const normalize = bird.root.children[0].matrix.clone();
  const baked = deadGeometry.getAttribute('position'), expected = new THREE.Vector3(), actual = new THREE.Vector3();
  for (let index = 0; index < baked.count; index++) {
    referenceMesh.getVertexPosition(index, expected).applyMatrix4(referenceMesh.matrixWorld).applyMatrix4(normalize);
    actual.fromBufferAttribute(baked, index);
    assert(expected.distanceTo(actual) < 1e-5, 'Every corpse vertex must retain the authored upright Dead pose');
  }
  // Check the baked smooth normals against the authored morph normals, using
  // two skinned endpoints to independently evaluate the skin direction.
  const sourceNormals = referenceMesh.geometry.getAttribute('normal'), bakedNormals = deadGeometry.getAttribute('normal');
  const referenceNormalMatrix = new THREE.Matrix3().getNormalMatrix(normalize.clone().multiply(referenceMesh.matrixWorld));
  const origin = new THREE.Vector3(), morph = new THREE.Vector3();
  const morphNormals = referenceMesh.geometry.morphAttributes.normal ?? [], influences = referenceMesh.morphTargetInfluences ?? [];
  for (let index = 0; index < bakedNormals.count; index++) {
    expected.fromBufferAttribute(sourceNormals, index);
    if (morphNormals.length) {
      if (!referenceMesh.geometry.morphTargetsRelative) expected.multiplyScalar(1 - influences.reduce((total, weight) => total + weight, 0));
      for (let target = 0; target < morphNormals.length; target++) if (influences[target]) expected.addScaledVector(morph.fromBufferAttribute(morphNormals[target], index), influences[target]);
    }
    if (referenceMesh instanceof THREE.SkinnedMesh) {
      referenceMesh.applyBoneTransform(index, expected); referenceMesh.applyBoneTransform(index, origin.set(0, 0, 0)); expected.sub(origin);
    }
    expected.applyMatrix3(referenceNormalMatrix).normalize(); actual.fromBufferAttribute(bakedNormals, index);
    assert(expected.distanceTo(actual) < 1e-5, 'Baking must preserve smooth authored normals at UV seams');
  }

  let time = 0, maximumPenetration = 0;
  const persistent = [];
  // Nine kills also cross the initial instance capacity; previous bodies must
  // survive buffer growth while all geometry/material resources stay shared.
  for (let kill = 0; kill < 9; kill++) {
    if (!bird.snapshot().liveVisible) { time = Math.max(time + 1 / 60, bird.nextPass); bird.update(time, 1 / 60, camera, true, false); }
    time = bird.flightStart + bird.duration * [.28, .5, .72][kill % 3]; bird.update(time, 1 / 60, camera, true, false);
    let snapshot = bird.snapshot(); assert.equal(snapshot.state, 'flying'); assert(snapshot.liveVisible);
    const position = new THREE.Vector3(...snapshot.livePosition);
    const ray = new THREE.Raycaster(camera.position, position.clone().sub(camera.position).normalize(), .1, 100);
    assert(bird.hitTest(ray), 'Every later live bird must remain clickable');
    ray.far = .5; assert(!bird.hitTest(ray)); ray.far = 100;
    const miss = new THREE.Raycaster(camera.position, position.clone().add(new THREE.Vector3(5, 0, 0)).sub(camera.position).normalize(), .1, 100);
    assert(!bird.hitTest(miss), 'Picking must not capture distant sky or stars');
    const flightRotation = bird.root.quaternion.clone();
    assert.equal(cues.at(-1), 'flyby');
    const cueCount = cues.length;
    assert(bird.triggerFall()); assert(!bird.triggerFall()); assert(!bird.hitTest(ray));
    assert(bird.nextPass - time >= 24 && bird.nextPass - time <= 38, 'A hit leaves a quiet interval before the next bird');
    assert.deepEqual(cues.slice(cueCount), ['impact'], 'A confirmed hit makes one impact sound');
    assert(bird.corpses[kill].pose.quaternion.angleTo(flightRotation) < 1e-7, 'Dying must keep the live bird heading without an extra turn');
    snapshot = bird.snapshot();
    assert.equal(snapshot.corpseCount, kill + 1); assert.equal(snapshot.liveVisible, false);
    assert.equal(snapshot.corpses[kill].pose, 'dead'); assert.equal(snapshot.corpses[kill].state, 'falling');
    assert(bird.bodyBatch.visible && bird.bodyBatch.count === kill + 1, 'The dead pose must appear synchronously on click');
    assert.equal(bird.bodyBatch.geometry, deadGeometry); assert.equal(bird.bodyBatch.material, deadMaterial);
    let sawFalling = false, sawImpact = false, firstImpactTime = null;
    const start = time, dt = [1 / 60, 1 / 30, 1 / 120][kill % 3];
    for (let frame = 1; frame <= Math.ceil(4 / dt); frame++) {
      time = start + frame * dt; bird.update(time, dt, camera, true, false);
      snapshot = bird.snapshot(); const corpse = snapshot.corpses[kill];
      assert.equal(snapshot.corpseCount, kill + 1, 'An older body must never disappear to make room');
      assert.equal(corpse.scale, bird.root.scale.x, 'The folded mesh keeps the live scale during fall, landing and sleep');
      if (corpse.state === 'falling') sawFalling = true;
      if (corpse.impacts) {
        if (firstImpactTime === null) firstImpactTime = frame * dt;
        sawImpact = true; assert(corpse.contactBottom >= corpse.contactHeight - .001);
        assert(corpse.impactSpeed > 5, 'The bird should reach the grass with weight');
      } else if (frame * dt > .12) {
        assert(corpse.verticalVelocity < 0, 'Gravity carries the bird down');
        assert(bird.corpses[kill].pose.quaternion.angleTo(flightRotation) > .04, 'A falling bird should tip naturally');
      }
      assert(snapshot.corpseDrawCalls <= 2, 'All bodies and shadows must remain in two shared draws');
      for (let previous = 0; previous < persistent.length; previous++) assert.deepEqual(snapshot.corpses[previous].position, persistent[previous], 'Settled bodies must stay exactly where they landed');
    }
    assert(sawFalling && sawImpact && snapshot.corpses[kill].settled, JSON.stringify(snapshot.corpses[kill]));
    assert(firstImpactTime < 1.8, 'The heavy drop should reach the grass promptly');
    const body = bird.corpses[kill]; body.pose.updateMatrix();
    assert(new THREE.Vector3(0, 1, 0).applyQuaternion(body.pose.quaternion).dot(body.normal) < .90, 'Resting angle must follow the tumble and ground contacts');
    assert(bird.deadContactParts.length >= 3, 'Head, torso and tail should have locally fitted contacts');
    for (let vertex = 0; vertex < baked.count; vertex++) {
      actual.fromBufferAttribute(baked, vertex).applyMatrix4(body.pose.matrix);
      maximumPenetration = Math.max(maximumPenetration, terrainHeight(actual.x, actual.z) - actual.y);
    }
    assert(maximumPenetration < .035, `Static dead geometry penetrated terrain by ${(maximumPenetration * 1000).toFixed(1)}mm`);
    persistent.push([...snapshot.corpses[kill].position]);
    assert.equal(bird.bodyBatch.geometry, deadGeometry); assert.equal(bird.bodyBatch.material, deadMaterial);
  }
  assert(bird.batchCapacity >= 9 && bird.bodyBatch.count === 9 && bird.shadowBatch.count === 9);
  const uploadVersion = bird.bodyBatch.instanceMatrix.version, beforeTerrainQueries = terrainQueries;
  bird.update(time + 120, 1 / 60, camera, true, false);
  assert.equal(bird.snapshot().corpseCount, 9, 'Bodies must persist beyond the former removal timeout');
  assert.equal(bird.bodyBatch.instanceMatrix.version, uploadVersion, 'Settled bodies must not re-upload instance transforms');
  assert.equal(terrainQueries, beforeTerrainQueries, 'Settled bodies must not keep simulating terrain contact');
  time = Math.max(time + 121, bird.nextPass); bird.update(time, 1 / 60, camera, true, false);
  time = bird.flightStart + bird.duration / 2; bird.update(time, 1 / 60, camera, true, false);
  assert(bird.triggerFall());
  bird.update(time + .1, 1 / 60, camera, true, true);
  assert.equal(bird.snapshot().corpseCount, 10, 'Reduced-motion changes must preserve all bodies');
  assert(bird.snapshot().corpses[9].settled && bird.snapshot().corpses[9].grounded, 'A reduced-motion change must settle a falling body instead of suspending it');
  assert(!bird.snapshot().liveVisible && !bird.triggerFall());
  bird.reset();
  assert.equal(bird.snapshot().corpseCount, 0); assert.equal(bird.bodyBatch.count, 0); assert.equal(bird.shadowBatch.count, 0);
  assert(!bird.bodyBatch.visible && !bird.shadowBatch.visible);

  // Exercise the real public drag API and monotonic event timestamps. The
  // actual baked mesh stays above the same terrain through grabs and throws.
  const nowDescriptor = Object.getOwnPropertyDescriptor(performance, 'now');
  let eventTime = 1000;
  Object.defineProperty(performance, 'now', { configurable: true, value: () => eventTime });
  const stepPhysics = (dt, count = 1) => {
    for (let step = 0; step < count; step++) {
      time += dt; eventTime += dt * 1000; bird.update(time, dt, camera, true, false);
      bird.resolveStarContacts([], camera, dt);
    }
  };
  const aimAt = point => new THREE.Raycaster(camera.position, point.clone().sub(camera.position).normalize(), .1, 500);
  const centerOf = id => new THREE.Vector3(...bird.snapshot().corpses[id - 1].pickCenter);
  const spawnBody = dt => {
    if (!bird.snapshot().liveVisible) {
      if (!bird.active) bird.update(time, 0, camera, true, false);
      time = Math.max(time, bird.nextPass); bird.update(time, dt, camera, true, false);
    }
    time = bird.flightStart + bird.duration / 2; bird.update(time, dt, camera, true, false);
    assert(bird.triggerFall()); stepPhysics(dt, Math.ceil(3 / dt));
    assert(bird.snapshot().corpses.at(-1).settled);
    return bird.snapshot().corpseCount;
  };
  const verifyRenderedContact = id => {
    const body = bird.corpses[id - 1]; body.pose.updateMatrix();
    let penetration = 0;
    for (let vertex = 0; vertex < baked.count; vertex++) {
      actual.fromBufferAttribute(baked, vertex).applyMatrix4(body.pose.matrix);
      penetration = Math.max(penetration, terrainHeight(actual.x, actual.z) - actual.y);
    }
    assert(penetration < .035, `Dragged mesh penetrated terrain by ${(penetration * 1000).toFixed(1)}mm`);
    maximumPenetration = Math.max(maximumPenetration, penetration);
  };
  try {
    for (const dt of [1 / 30, 1 / 60, 1 / 120]) {
      bird.reset(); const id = spawnBody(dt), center = centerOf(id), ray = aimAt(center);
      assert.equal(bird.hitCorpse(ray), id, 'Actual corpse bounds must be pickable after landing');
      ray.far = 1; assert.equal(bird.hitCorpse(ray), null); ray.far = 500;
      assert.equal(bird.hitCorpse(aimAt(center.clone().add(new THREE.Vector3(15, 15, 0)))), null);
      assert(!bird.beginCorpseDrag(999, ray, camera));
      const beforeGrab = [...bird.snapshot().corpses[0].position];
      const beforeGrabRotation = bird.corpses[0].pose.quaternion.clone();
      assert(bird.beginCorpseDrag(id, ray, camera)); assert(bird.isCorpseDragging);
      assert.deepEqual(bird.snapshot().corpses[0].position, beforeGrab, 'Grabbing preserves the actual point without snapping');
      const grabbed = bird.snapshot().corpses[0], localGrip = new THREE.Vector3(...grabbed.localGrip);
      assert(ray.ray.distanceToPoint(new THREE.Vector3(...grabbed.gripWorld)) < 1e-6);
      const face = new THREE.Triangle(), nearestSurface = new THREE.Vector3(); let surfaceDistance = Infinity;
      for (let index = 0; index < deadGeometry.index.count; index += 3) {
        face.a.fromBufferAttribute(baked, deadGeometry.index.getX(index));
        face.b.fromBufferAttribute(baked, deadGeometry.index.getX(index + 1));
        face.c.fromBufferAttribute(baked, deadGeometry.index.getX(index + 2));
        face.closestPointToPoint(localGrip, nearestSurface); surfaceDistance = Math.min(surfaceDistance, nearestSurface.distanceTo(localGrip));
      }
      assert(surfaceDistance < 1e-6, 'The grab point must lie on an actual mesh triangle, not its bounding box');
      assert(!bird.beginCorpseDrag(id, ray, camera), 'A second down cannot replace an active grab');
      const frames = Math.round(.3 / dt);
      let liftedGripChecks = 0;
      for (let frame = 1; frame <= frames; frame++) {
        eventTime += dt * 1000;
        bird.moveCorpseDrag(aimAt(center.clone().add(new THREE.Vector3(5 * frame / frames, 3 * frame / frames, 0))));
        time += dt; bird.update(time, dt, camera, true, false);
        const moving = bird.snapshot().corpses[0];
        assert(moving.dragging && !moving.settled); assert(moving.contactBottom >= moving.contactHeight - .001);
        if (moving.contactBottom > moving.contactHeight + .05) {
          liftedGripChecks++;
          assert(new THREE.Vector3(...moving.gripWorld).distanceTo(new THREE.Vector3(...moving.gripTarget)) < 1e-6, 'The picked point must remain under the pointer while the body tilts');
        }
        verifyRenderedContact(id);
      }
      assert(liftedGripChecks > 0, 'The sweep must actually lift the body so pivot alignment is checked away from the floor');
      const releasePosition = new THREE.Vector3(...bird.snapshot().corpses[0].position);
      assert(releasePosition.x > beforeGrab[0] + 1, 'The corpse should follow the grab smoothly');
      assert(bird.corpses[0].pose.quaternion.angleTo(beforeGrabRotation) > .05, `An off-centre grab should swing: dt=${dt}, angle=${bird.corpses[0].pose.quaternion.angleTo(beforeGrabRotation)}, angular=${bird.corpses[0].angular.toArray()}, grip=${localGrip.toArray()}, center=${bird.massCenter.toArray()}, size=${bird.deadSize.toArray()}`);
      const releaseAngular = [...bird.snapshot().corpses[0].angularVelocity];
      assert(new THREE.Vector3(...releaseAngular).length() > .1, 'Dragging should generate angular inertia');
      bird.endCorpseDrag(); assert(!bird.isCorpseDragging);
      assert.deepEqual(bird.snapshot().corpses[0].angularVelocity, releaseAngular, 'Releasing preserves the angular momentum');
      let snapshot = bird.snapshot().corpses[0], releaseVelocity = new THREE.Vector3(...snapshot.velocity);
      assert(releaseVelocity.x > 3 && releaseVelocity.y > 2, 'A moving release must retain pointer inertia');
      assert(releaseVelocity.length() <= 22.001, 'Throw speed must be bounded');
      bird.endCorpseDrag(false); assert.deepEqual(bird.snapshot().corpses[0].velocity, snapshot.velocity, 'Repeated pointerup must not erase the throw');
      stepPhysics(dt, Math.ceil(.2 / dt));
      assert(bird.snapshot().corpses[0].position[0] > releasePosition.x + .4, 'Released momentum must continue moving the body');
      stepPhysics(dt, Math.ceil(6 / dt)); snapshot = bird.snapshot().corpses[0];
      assert(snapshot.grounded && snapshot.settled, 'Terrain friction should bring a thrown bird to sleep');
      assert.deepEqual(snapshot.velocity, [0, 0, 0]); verifyRenderedContact(id);
      assert(bird.corpses[0].pose.quaternion.angleTo(beforeGrabRotation) > .05, 'A handled body must not snap back into its original upright pose');
      assert.deepEqual(snapshot.angularVelocity, [0, 0, 0], 'Ground contact must dissipate angular motion before sleeping');
      const queries = terrainQueries, uploads = bird.bodyBatch.instanceMatrix.version;
      stepPhysics(dt, Math.round(1 / dt));
      assert.equal(terrainQueries, queries, 'Sleeping thrown bodies must stop all terrain work');
      assert.equal(bird.bodyBatch.instanceMatrix.version, uploads);

      // A deliberate hold before release cancels the older swiping velocity.
      const newCenter = centerOf(id); assert(bird.beginCorpseDrag(id, aimAt(newCenter), camera));
      for (let frame = 1; frame <= frames; frame++) {
        eventTime += dt * 1000; bird.moveCorpseDrag(aimAt(newCenter.clone().add(new THREE.Vector3(frame / frames, 2, 0))));
        time += dt; bird.update(time, dt, camera, true, false);
      }
      stepPhysics(dt, Math.ceil(.25 / dt));
      const staleLever = bird.massCenter.clone().sub(bird.corpseDrag.localGrip).multiply(bird.corpses[0].pose.scale).applyQuaternion(bird.corpses[0].pose.quaternion);
      const pendulumVelocity = new THREE.Vector3().crossVectors(bird.corpses[0].angular, staleLever).clampLength(0, 22);
      bird.endCorpseDrag();
      assert(new THREE.Vector3(...bird.snapshot().corpses[0].velocity).distanceTo(pendulumVelocity) < 1e-6, 'A stale pointer contributes no old throw: only current pendulum motion remains');
      stepPhysics(dt, Math.ceil(3 / dt)); assert(bird.snapshot().corpses[0].settled); verifyRenderedContact(id);
      const cancelCenter = centerOf(id); assert(bird.beginCorpseDrag(id, aimAt(cancelCenter), camera));
      eventTime += 20; bird.moveCorpseDrag(aimAt(cancelCenter.clone().add(new THREE.Vector3(10, 5, 0))));
      bird.endCorpseDrag(false); assert.deepEqual(bird.snapshot().corpses[0].velocity, [0, 0, 0], 'Cancellation must never fling the corpse');
      assert.deepEqual(bird.snapshot().corpses[0].angularVelocity, [0, 0, 0]);
      assert(bird.beginCorpseDrag(id, aimAt(centerOf(id)), camera)); bird.reset();
      assert(!bird.isCorpseDragging); assert.equal(bird.hitCorpse(ray), null); bird.moveCorpseDrag(ray); bird.endCorpseDrag();
      assert.equal(bird.snapshot().corpseCount, 0, 'Reset removes all physical bodies and the active grab');
    }

    // One thrown body can push a settled neighbour without extra meshes or a
    // full rigid-body world. Arrange two real baked bodies on a flat fixture.
    const actualGround = bird.groundHeight; bird.groundHeight = () => 0;
    try {
      const dt = 1 / 60; spawnBody(dt); spawnBody(dt);
      const moving = bird.corpses[0], resting = bird.corpses[1];
      moving.pose.position.set(-3, 4, -25); resting.pose.position.set(0, 4, -25);
      for (const body of [moving, resting]) {
        body.settled = false; body.groundedAt = -1; body.motion.set(0, 0, 0);
      }
      stepPhysics(dt, 180);
      const restingStart = resting.pose.position.clone();
      moving.motion.set(9, 0, 0); moving.settled = false; moving.sleepTime = 0;
      stepPhysics(dt, 30);
      assert(resting.pose.position.distanceTo(restingStart) > .05, 'An awake corpse should push a nearby sleeping corpse');
      assert.equal(bird.snapshot().corpseDrawCalls, 2);
      stepPhysics(dt, 600);
      assert(bird.snapshot().corpses.every(body => body.settled), 'A pile must dissipate energy and sleep');
    } finally { bird.groundHeight = actualGround; bird.reset(); }
  } finally {
    if (nowDescriptor) Object.defineProperty(performance, 'now', nowDescriptor); else delete performance.now;
  }
  bird.update(time + 122, 1 / 60, camera, false, false);
  assert(!bird.snapshot().visible);
  for (const [width, height, depth] of [[1260, 780, 3.2], [390, 844, 2.6]]) {
    bird.reset();
    canvas.clientWidth = width; canvas.clientHeight = height;
    camera.aspect = width / height; camera.position.set(0, 3, -20.25 + depth);
    camera.quaternion.identity(); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
    let now = time + 130;
    const frame = () => bird.update(now, 1 / 60, camera, true, false, depth);
    frame(); now = bird.nextPass; frame();
    now += bird.duration * .5; frame();
    const pose = bird.snapshot(), box = pose.pickScreen;
    assert(box && bird.crossingBoard && box.right - box.left < width / 2);
    if (width < 800) {
      const before = bird.root.position.clone().project(camera);
      camera.position.y -= 1.4; camera.updateMatrixWorld(true);
      bird.update(now, 0, camera, true, false, depth);
      assert(before.distanceTo(bird.root.position.clone().project(camera)) < 1e-6,
        'Scrolling a portrait board must leave the live pigeon in the same screen position');
    }
    const ray = screenRay((box.left + box.right) / 2, (box.top + box.bottom) / 2);
    ray.far = (-20.25 + .22 - camera.position.z) / ray.ray.direction.z;
    assert(bird.hitTest(ray), 'The visible flyby must be clickable in front of the cork');
    assert(bird.triggerFall());
    assert.equal(bird.snapshot().corpses[0].scale, pose.scale, 'The board bird must keep its size on impact');
    for (let i = 0; i < 120; i++) { now += 1 / 60; frame(); }
    assert(bird.snapshot().corpses[0].grounded && !bird.crossingBoard);
  }
  resources[0].dispose(); assert.equal(bird.snapshot().state, 'disposed'); assert.equal(scene.children.length, 0);
  console.log(`Jobs pigeon passed: rendered-pixel live picking, same-scale momentum and contact-driven landing, nine persistent kills, corpse grabbing/throw inertia at 30/60/120Hz, bounded/stale/cancelled release, neighbour collisions, terrain friction/sleep, two shared draws, reset/reduced motion/disposal. Max rendered terrain penetration ${(maximumPenetration * 1000).toFixed(1)}mm; ${Math.round(performance.now() - started)}ms.`);
} finally {
  GLTFLoader.prototype.loadAsync = originalLoad; Math.random = originalRandom;
  resources.slice(1).forEach(resource => resource.dispose());
  await fs.rm(temporary, { recursive: true, force: true });
}
