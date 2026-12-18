import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'jobs-tool-drop-'));
const failures = [], originalError = console.error;
console.error = (...args) => failures.push(args.join(' '));
const started = performance.now();

// Keep the real vertices, transforms and skeleton. Textures do not affect
// collision bounds, and removing them lets the GLB load without browser APIs.
async function loadGeometryModel(relativePath) {
  const input = await fs.readFile(path.join(root, relativePath));
  const jsonLength = input.readUInt32LE(12);
  const json = JSON.parse(input.subarray(20, 20 + jsonLength).toString());
  delete json.images; delete json.textures; delete json.materials;
  for (const mesh of json.meshes) for (const primitive of mesh.primitives) delete primitive.material;
  const raw = Buffer.from(JSON.stringify(json));
  const payload = Buffer.alloc(Math.ceil(raw.length / 4) * 4, 32); raw.copy(payload);
  const tail = input.subarray(20 + jsonLength);
  const output = Buffer.alloc(20 + payload.length + tail.length);
  input.subarray(0, 12).copy(output); output.writeUInt32LE(output.length, 8);
  output.writeUInt32LE(payload.length, 12); output.writeUInt32LE(0x4e4f534a, 16);
  payload.copy(output, 20); tail.copy(output, 20 + payload.length);
  const buffer = output.buffer.slice(output.byteOffset, output.byteOffset + output.byteLength);
  return (await new GLTFLoader().parseAsync(buffer, '')).scene;
}

try {
  await fs.symlink(path.join(root, 'node_modules'), path.join(temporary, 'node_modules'), 'dir');
  for (const name of ['fracture-geometry', 'wall-fracture', 'office-finish', 'destruction', 'office-files', 'office-props', 'copier-print-run', 'printer-pizza', 'equipment-parts', 'stereo-model', 'office-equipment', 'stereo-waves', 'weapon-options', 'grip-badge', 'weapons', 'tool-landing']) {
    const source = await fs.readFile(path.join(root, 'components/jobs/breakout', `${name}.ts`), 'utf8');
    const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText.replace(/from "\.\/([^"]+)"/g, 'from "./$1.mjs"');
    await fs.writeFile(path.join(temporary, `${name}.mjs`), output);
  }
  const { OfficeDestruction } = await import(pathToFileURL(path.join(temporary, 'destruction.mjs')));
  const { loadOfficeProps } = await import(pathToFileURL(path.join(temporary, 'office-props.mjs')));
  const { OfficeEquipment } = await import(pathToFileURL(path.join(temporary, 'office-equipment.mjs')));
  const { findToolLanding } = await import(pathToFileURL(path.join(temporary, 'tool-landing.mjs')));
  const { fitPortfolioPistol, createWeapon, getGripDropNdc, hammerColliderParts } = await import(pathToFileURL(path.join(temporary, 'weapons.mjs')));
  const gun = await loadGeometryModel('public/models/jobs-breakout/pistol.glb');
  const hammer = await loadGeometryModel('public/models/jobs-breakout/workshop-claw-hammer.glb');
  const computer = await loadGeometryModel('public/desktop-flow/stack-toy/computer.glb');
  let maximumDrift = 0, minimumClearance = Infinity;

  for (const compact of [false, true]) {
    const scene = new THREE.Scene(), physics = new OfficeDestruction(scene, 80), resources = [];
    const { layout } = loadOfficeProps(scene, physics, resources, compact);
    const monitor = computer.clone(true); monitor.rotation.y = -Math.PI / 2;
    const bounds = new THREE.Box3().setFromObject(monitor), size = bounds.getSize(new THREE.Vector3());
    monitor.scale.setScalar(1.25 / Math.max(...size.toArray()));
    bounds.setFromObject(monitor); bounds.getSize(size);
    monitor.position.sub(bounds.getCenter(new THREE.Vector3()));
    const mount = new THREE.Group(); mount.add(monitor);
    mount.position.set(0, layout.tableY + size.y / 2 + .01, layout.monitorZ); scene.add(mount);
    const monitorBody = physics.addProp(mount, size.multiplyScalar(.5), 8);
    const monitorHome = mount.position.clone(), monitorBounds = new THREE.Box3().setFromObject(mount);
    const tools = [];

    for (const [index, id] of ['pistol', 'hammer'].entries()) {
      const group = new THREE.Group();
      const art = createWeapon(id, resources, id === 'pistol' ? fitPortfolioPistol(gun, resources) : hammer);
      if (id === 'pistol') {
        const view = new THREE.PerspectiveCamera(compact ? 78 : 62, compact ? 393 / 852 : 16 / 9, .03, 10);
        const pose = new THREE.Group();
        const halfHeight = .72 / view.projectionMatrix.elements[5];
        pose.position.set(0, -.14 - halfHeight * getGripDropNdc(id, compact, compact), -.72);
        pose.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 0, -4).sub(pose.position).normalize());
        pose.add(art);
        art.scale.setScalar(1.06);
        pose.updateMatrixWorld();
        let top = -Infinity;
        const p = new THREE.Vector3();
        art.traverse(mesh => {
          if (!mesh.isMesh) return;
          const vertex = mesh.geometry.attributes.position;
          for (let i = 0; i < vertex.count; i++) {
            top = Math.max(top, p.fromBufferAttribute(vertex, i).applyMatrix4(mesh.matrixWorld).project(view).y);
          }
        });
        const fromTop = (1 - top) / 2;
        assert(fromTop > .56 && fromTop < .72, `Pistol must clear the screen centre and remain visible, got ${fromTop}`);
        pose.remove(art);
      }
      art.rotation.order = 'YXZ';
      art.rotation.set(id === 'hammer' ? Math.PI / 2 : 0, id === 'hammer' ? .08 : Math.PI / 2 - .18, id === 'hammer' ? 0 : -Math.PI / 2);
      art.scale.setScalar(id === 'pistol' ? 1.06 : .78);
      bounds.setFromObject(art);
      art.position.x -= (bounds.min.x + bounds.max.x) / 2;
      art.position.y -= bounds.min.y;
      art.position.z -= (bounds.min.z + bounds.max.z) / 2;
      // The old pistol x=.86 intersected the real monitor collider by 118mm.
      const [x, z] = (compact ? [[1.08, -1.90], [-.86, -2.12]] : [[1.08, -1.90], [-1.58, -.45]])[index];
      group.position.set(x, layout.tableY + .025, z); group.add(art); scene.add(group);
      art.updateWorldMatrix(true, true); bounds.setFromObject(art); bounds.getSize(size);
      if (id === "pistol") {
        assert(size.y < .10 && size.z > .39, "Pistol lies flat on its side");
        const badge = art.getObjectByName("Pathetic grip badge");
        assert(badge, "The fitted pistol carries the round badge");
        const coin = new THREE.Box3().setFromObject(badge);
        assert(coin.min.y > bounds.min.y && coin.max.y < bounds.max.y,
          "The grip badge cannot prop the pistol up off the desk");
      }
      const center = group.worldToLocal(bounds.getCenter(new THREE.Vector3()));
      art.position.sub(center); group.position.add(center);
      const home = group.position.clone();
      const body = physics.addProp(group, size.multiplyScalar(.5).max(new THREE.Vector3(.025, .025, .025)), id === 'hammer' ? 2.3 : .9, id === 'hammer' ? hammerColliderParts(art) : undefined);
      if (id === 'hammer') assert.equal(body.shapes.length, 2);
      assert(!new THREE.Box3().setFromObject(group).intersectsBox(monitorBounds), `${id} must start clear of the monitor in the ${compact ? 'compact' : 'desktop'} layout`);
      tools.push({ id, group, home, body });
    }

    const props = [{ id: 'computer', group: mount, home: monitorHome, body: monitorBody }, ...tools];
    for (const dt of [.0167, .0334, .05]) for (let replay = 0; replay < 2; replay++) {
      physics.reset();
      for (const prop of props) {
        assert(prop.group.position.distanceTo(prop.home) < 1e-8, 'Reset must restore each saved tabletop home before replay');
        physics.setPropEnabled(prop.body, false);
      }
      const released = new Set();
      const rebounds = new Map(props.map(prop => [prop, { started: false, peak: 0 }]));
      for (let elapsed = 0; elapsed < 4; elapsed += dt) {
        for (const [index, prop] of props.entries()) {
          if (!released.has(prop) && elapsed >= .28 + index * .12) {
            physics.setPropEnabled(prop.body, true);
            physics.moveProp(prop.body, prop.home.clone().add(new THREE.Vector3(0, .55, 0)));
            released.add(prop);
          }
        }
        physics.step(dt);
        for (const prop of props) {
          if (!released.has(prop)) {
            assert(!prop.group.visible && !prop.body.world, `${prop.id} must remain hidden and outside physics until its entry drop`);
            continue;
          }
          assert(prop.group.visible && prop.body.world === physics.world, `${prop.id} must become visible and physical on release`);
          const clearance = new THREE.Box3().setFromObject(prop.group).min.y - layout.tableY;
          minimumClearance = Math.min(minimumClearance, clearance);
          maximumDrift = Math.max(maximumDrift, Math.hypot(prop.group.position.x - prop.home.x, prop.group.position.z - prop.home.z));
          const rebound = rebounds.get(prop);
          if (prop.body.velocity.y > .1) rebound.started = true;
          if (rebound.started) rebound.peak = Math.max(rebound.peak, clearance);
        }
        if (released.has(props[0])) {
          const currentMonitorBounds = new THREE.Box3().setFromObject(mount);
          for (const tool of tools) if (released.has(tool)) {
            assert(!new THREE.Box3().setFromObject(tool.group).intersectsBox(currentMonitorBounds), `${tool.id} must stay clear of the falling computer`);
          }
        }
      }
      assert.equal(released.size, 3);
      for (const prop of props) {
        assert.equal(prop.body.sleepState, CANNON.Body.SLEEPING, `${prop.id} must settle and stop refreshing physics/shadows`);
        assert(rebounds.get(prop).peak > .012 && rebounds.get(prop).peak < .075, `${prop.id} at dt=${dt}, compact=${compact}, peak=${rebounds.get(prop).peak} needs a small visible rebound, not a launch or a dead stop`);
        const bottom = new THREE.Box3().setFromObject(prop.group).min.y;
        assert(bottom >= layout.tableY - .001 && bottom < layout.tableY + .02, `${prop.id} must rest on the tabletop`);
      }
    }
    assert(maximumDrift < .001, `Desk props drifted sideways by ${(maximumDrift * 1000).toFixed(1)}mm`);
    assert(minimumClearance >= -.001, 'No computer or tool may pass through the desktop');
    physics.reset();
    for (const prop of props) {
      assert(prop.group.position.distanceTo(prop.home) < 1e-8, 'Entry drops must preserve the saved tabletop home');
      assert(prop.group.visible && prop.body.sleepState === CANNON.Body.SLEEPING, 'Reduced-motion entry must remain visible and settled without dropping');
    }
    const hammerProp = tools.find(tool => tool.id === 'hammer');
    const source = new THREE.Vector3(0, 2.45, 0);
    const release = (position, rotation, velocity, origin = source) => {
      physics.setPropEnabled(hammerProp.body, false);
      physics.releaseProp(hammerProp.body, position, rotation, 1, velocity, origin);
    };
    const orientation = new THREE.Quaternion().setFromEuler(new THREE.Euler(.54, .7, -.24));
    for (const [axis, sign] of [['z', -1], ['z', 1], ['x', -1], ['x', 1]]) {
      physics.reset();
      const outside = source.clone(); outside[axis] = sign * 6.15;
      const toward = new THREE.Vector3(); toward[axis] = sign * 9;
      release(outside, orientation, toward);
      for (let frame = 0; frame < 60; frame++) {
        const collider = physics.props.find(p => p.body === hammerProp.body);
        for (const local of collider.probes) {
          const world = local.clone().applyQuaternion(collider.object.quaternion).add(collider.object.position);
          assert(world[axis] * sign <= 5.903, 'Release and subsequent motion must keep the entire prop inside an intact wall');
        }
        physics.step(frame % 2 ? 1 / 30 : 1 / 60);
      }
    }
    const camera = new THREE.PerspectiveCamera(compact ? 78 : 62, compact ? 390 / 844 : 1.5, .06, 450);
    const ray = new THREE.Raycaster();
    const half = physics.props.find(prop => prop.body === hammerProp.body).half;
    const pickupBox = new THREE.BoxGeometry(Math.max(.18, half.x * 2), Math.max(.12, half.y * 2), Math.max(.18, half.z * 2));
    const pickupMaterial = new THREE.MeshBasicMaterial({ visible: false });
    const pickup = new THREE.Mesh(pickupBox, pickupMaterial);
    pickup.userData.propBody = hammerProp.body;
    hammerProp.group.add(pickup);
    resources.push(pickupBox, pickupMaterial);
    const views = [[0, 2.6, 0, -.27], [0, 5.1, Math.PI, .6], [5.1, 3.2, -Math.PI / 2, .85],
      [-5.1, 3.2, Math.PI / 2, -.95], [0, 2.6, 0, -.27, true]];
    for (const [x, z, yaw, pitch, brokenDesk] of views) {
      physics.reset();
      physics.setPropEnabled(hammerProp.body, false);
      if (brokenDesk) {
        const top = scene.getObjectByName('Desktop back 2');
        physics.hit(top, top.getWorldPosition(new THREE.Vector3()), new THREE.Vector3(0, -.4, -1).normalize(), 4, 0);
        assert(top.userData.fracturable.activated && !top.visible, 'Exercise the broken desk support');
        for (let i = 0; i < 90; i++) physics.step(1 / 60);
      }
      camera.position.set(x, 2.85, z);
      camera.rotation.set(pitch, yaw, 0, 'YXZ');
      const eye = camera.position.clone(), look = camera.quaternion.clone();
      const { landing, rotation } = findToolLanding(physics, camera, hammerProp.body);
      assert(eye.equals(camera.position) && look.equals(camera.quaternion));
      if (x === 0 && yaw === 0) {
        const ndc = landing.clone().project(camera);
        assert(Math.max(Math.abs(ndc.x), Math.abs(ndc.y)) < 1 && ndc.z > -1 && ndc.z < 1,
          'The landing should already be in frame when facing the desk');
      }
      const distance = camera.position.distanceTo(landing);
      assert(distance < 7, 'Even facing a nearby wall, the landing must stay within pickup reach');
      ray.set(camera.position, landing.clone().sub(camera.position).normalize());
      assert(!physics.closestHit(ray, distance - .03, true), 'A desk, monitor or partition must not block the pickup');
      physics.releaseProp(hammerProp.body, landing.clone().add(new THREE.Vector3(0, .25, 0)), rotation, 1, new THREE.Vector3(0, -.22, 0));
      for (let i = 0; i < 150; i++) physics.step(1 / 60);
      assert(hammerProp.group.position.distanceTo(landing) < .14, 'The tool must land on the selected support');
      ray.set(camera.position, hammerProp.group.position.clone().sub(camera.position).normalize());
      assert(physics.closestHit(ray, 7, true)?.object.userData.propBody === hammerProp.body, 'The released hammer must be the first pickable object along the line of sight');
    }
    physics.reset(); physics.openExit(2.4);
    release(new THREE.Vector3(0, 2.45, -6.4), orientation, new THREE.Vector3(0, 0, -2), new THREE.Vector3(0, 2.45, -5.2));
    assert(hammerProp.group.position.z < -6.35, 'An open wall must have no invisible collision barrier');

    physics.reset();
    new OfficeEquipment(scene, physics, resources, layout.tableY, () => {});
    // The miniature city's base occupies the tempting return near the left edge.
    const cityBase = new THREE.Mesh(new THREE.BoxGeometry(.73, .035, .82), pickupMaterial);
    cityBase.position.set(-1.60, layout.tableY + .035 / 2 + .001, -1.61);
    scene.add(cityBase); resources.push(cityBase.geometry);
    physics.addProp(cityBase, new THREE.Vector3(.73, .035, .82).multiplyScalar(.5), .95);
    const pistol = tools.find(tool => tool.id === 'pistol');
    const pistolHalf = physics.props.find(prop => prop.body === pistol.body).half;
    const pistolHit = new THREE.Mesh(new THREE.BoxGeometry(...pistolHalf.clone().multiplyScalar(2).toArray()), pickupMaterial);
    pistolHit.userData = { pickupProxy: true, propBody: pistol.body };
    pistol.group.add(pistolHit); resources.push(pistolHit.geometry);
    camera.position.set(0, 2.85, compact ? 4 : 2.6);
    camera.rotation.set(-.2, 0, 0, 'YXZ');
    for (let repeat = 0; repeat < 2; repeat++) {
      physics.setPropEnabled(pistol.body, false);
      const { landing, rotation } = findToolLanding(physics, camera, pistol.body);
      physics.releaseProp(pistol.body, landing.clone().add(new THREE.Vector3(0, .25, 0)), rotation, 1, new THREE.Vector3(0, -.22, 0));
      for (let i = 0; i < 90; i++) physics.step(1 / 60);
      const ndc = pistol.group.position.clone().project(camera);
      assert(Math.abs(ndc.x) < .95 && Math.abs(ndc.y) < .95 && ndc.z > -1 && ndc.z < 1,
        'A pistol dropped beside the radio must land in view, even with the copier and chair in front');
      ray.setFromCamera(ndc, camera);
      assert.equal(physics.closestHit(ray, 7, true)?.object.userData.propBody, pistol.body,
        'Clicking the dropped pistol should select it again');
    }
    // A finger can land on the phone inside the wider touch target of the bat.
    const overlap = new THREE.Group();
    overlap.position.set(0, 4, 4);
    const face = new THREE.BoxGeometry(.18, .18, .04);
    const phone = new THREE.Mesh(face, new THREE.MeshBasicMaterial());
    phone.userData.weapon = 'phone';
    const batProxy = new THREE.Mesh(face, pickupMaterial);
    batProxy.scale.x = 2; batProxy.position.z = .05;
    batProxy.userData = { pickupProxy: true, weapon: 'bat' };
    overlap.add(batProxy, phone); scene.add(overlap);
    physics.addProp(overlap, new THREE.Vector3(.18, .09, .1), 1);
    overlap.updateMatrixWorld(true);
    ray.set(new THREE.Vector3(0, 4, 4.5), new THREE.Vector3(0, 0, -1));
    assert.equal(physics.closestHit(ray, 1, true)?.object, phone, 'The visible phone wins over the overlapping bat proxy');
    ray.ray.origin.x = .13;
    assert.equal(physics.closestHit(ray, 1, true)?.object, batProxy, 'The forgiving touch area still works beside the phone');
    resources.push(face, phone.material);
    physics.dispose(); resources.forEach(resource => resource.dispose());
  }
  assert.equal(failures.length, 0, failures[0]);
  console.log(`Jobs tool drops passed on desktop and compact layouts at 20/30/60fps. Covered entry, reset, tabletop contact and reachable pickups facing walls and a broken desk. Max drift ${(maximumDrift * 1000).toFixed(1)}mm, minimum tabletop clearance ${(minimumClearance * 1000).toFixed(1)}mm, ${Math.round(performance.now() - started)}ms.`);
} finally {
  console.error = originalError;
  await fs.rm(temporary, { recursive: true, force: true });
}
