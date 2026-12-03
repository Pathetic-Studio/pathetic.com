import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'jobs-hammer-'));
const start = performance.now();
let checkedFrames = 0;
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
  for (const name of ['melee', 'weapons']) {
    const source = await fs.readFile(path.join(root, 'components/jobs/breakout', `${name}.ts`), 'utf8');
    const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText.replace(/from "\.\/([^"]+)"/g, 'from "./$1.mjs"');
    await fs.writeFile(path.join(temporary, `${name}.mjs`), output);
  }
  const { CursorHammer } = await import(pathToFileURL(path.join(temporary, 'melee.mjs')));
  const asset = await loadGeometryModel('public/models/jobs-breakout/workshop-claw-hammer.glb');
  for (const variant of ['asset', 'fallback']) for (const [name, width, height, fov, cameraZ] of [
    ['desktop', 1440, 960, 62, 2.6], ['phone', 390, 844, 78, 4], ['tablet', 820, 1180, 78, 4],
  ]) {
    const scene = new THREE.Scene(), resources = [], hits = [];
    const box = (label, size, position) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshBasicMaterial());
      mesh.name = label; mesh.position.set(...position); scene.add(mesh);
      resources.push(mesh.geometry, mesh.material); return mesh;
    };
    // Real geometry at the office's wall, 55mm tabletop and monitor positions.
    // Keep it intact after impacts so every sweep meets the same obstacles.
    const targets = [
      box('wall', [12, 4.8, .2], [0, 2.4, -6]),
      box('desk', [5, .055, 2.4], [0, 1.3965, -1.6]),
      box('monitor', [1.18, 1.15, .66], [0, 2.01, -2.12]),
    ];
    scene.updateMatrixWorld(true);
    const bounds = targets.map(mesh => ({ mesh, box: new THREE.Box3().setFromObject(mesh) }));
    const physics = {
      targets,
      closestHit(ray, reach) { return ray.intersectObjects(targets, true).find(hit => hit.distance <= reach); },
      collisionCandidates(swept) { return bounds.filter(item => item.box.intersectsBox(swept)).map(item => item.mesh); },
      hit(object, point) { hits.push({ name: object.name, point: point.clone() }); },
    };
    const hammer = new CursorHammer(scene, physics, resources, () => {});
    if (variant === 'asset') {
      hammer.setModel(asset);
      const bounds = new THREE.Box3().setFromObject(asset);
      assert(hammer.contactOffsets.every(point => Math.abs(point.x - bounds.min.x) < .003), 'Contact must coincide with the round face of the claw hammer');
      const handleEnd = bounds.min.y + hammer.root.children[0].position.y;
      assert(hammer.shape.some(point => point.y <= handleEnd && point.y >= handleEnd - .01), 'Clearance includes the complete handle');
    }
    try {
      // Derive probes from the rendered vertices, independently of collision
      // samples, including its shaft and metal head caps.
      hammer.root.updateMatrixWorld(true);
      const samples = [], seen = new Set();
      hammer.root.traverse(object => {
        if (!(object instanceof THREE.Mesh)) return;
        const vertices = object.geometry.getAttribute('position');
        for (let i = 0; i < vertices.count; i++) {
          const point = hammer.root.worldToLocal(object.localToWorld(new THREE.Vector3().fromBufferAttribute(vertices, i)));
          const key = point.toArray().map(value => value.toFixed(5)).join(',');
          if (!seen.has(key)) { seen.add(key); samples.push(point); }
        }
      });
      const camera = new THREE.PerspectiveCamera(fov, width / height, .06, 450);
      camera.position.set(0, 2.85, cameraZ); camera.rotation.x = -.2; camera.updateMatrixWorld(true);
      const ray = new THREE.Raycaster(); let time = 0;
      const aim = (u, v, dt = 1 / 60) => {
        time += dt; ray.setFromCamera(new THREE.Vector2(u * 2 - 1, 1 - v * 2), camera);
        hammer.aim(ray, camera, dt, time); hammer.update(time);
      };
      const wallPoint = new THREE.Vector3(0, 3.06, -5.9).project(camera);
      const wallAim = [(wallPoint.x + 1) / 2, (1 - wallPoint.y) / 2];
      hammer.setActive(true);
      for (let frame = 0; frame < 60; frame++) aim(...wallAim);
      assert(hammer.root.position.z < -4.8, `${variant}/${name}: a monitor merely occluding the handle must not block wall reach`);
      hammer.swing();
      for (let frame = 0; frame < 50; frame++) aim(...wallAim);
      assert(hits.some(hit => hit.name === 'wall' && hit.point.z < -5.85), `${variant}/${name}: swing must contact the back wall`);
      assert(!hits.some(hit => hit.name === 'monitor'), `${variant}/${name}: occlusion must not cause a false monitor hit`);

      const interiors = bounds.map(item => ({ name: item.mesh.name, box: item.box.clone().expandByScalar(-.006) }));
      const assertClear = context => {
        for (const sample of samples) {
          const point = sample.clone().multiplyScalar(hammer.root.scale.x).applyQuaternion(hammer.root.quaternion).add(hammer.root.position);
          for (const interior of interiors) assert(!interior.box.containsPoint(point), `${variant}/${name}/${context}: hammer penetrated ${interior.name} at ${point.toArray()} local ${sample.toArray()} root ${hammer.root.position.toArray()}`);
        }
        checkedFrames++;
      };
      const project = point => { point.project(camera); return [(point.x + 1) / 2, (1 - point.y) / 2]; };
      const pickup = cameraZ === 4 ? new THREE.Vector3(-.86, 1.46, -2.12) : new THREE.Vector3(-1.58, 1.46, -.45);
      for (const [label, from, duration] of [
        ['pickup', project(pickup.clone()), 1.2],
        ['monitor fast', project(new THREE.Vector3(0, 2.05, -1.79)), .25],
        ['monitor slow', project(new THREE.Vector3(0, 2.05, -1.79)), .6],
      ]) {
        hammer.reset(); hammer.setActive(true); hits.length = 0;
        for (let frame = 0; frame < 60; frame++) { aim(...from); assertClear(label); }
        const frames = Math.round(duration * 60);
        for (let frame = 0; frame <= frames; frame++) {
          const t = frame / frames;
          aim(from[0] + (wallAim[0] - from[0]) * t, from[1] + (wallAim[1] - from[1]) * t); assertClear(`${label} ${frame}/${frames}`);
        }
        for (let frame = 0; frame < 180; frame++) { aim(...wallAim); assertClear(label); }
        assert(hammer.root.position.z < -4.8, `${variant}/${name}/${label}: wall travel must not stick on a nearer contact`);
        hits.length = 0; hammer.swing();
        for (let frame = 0; frame < 50; frame++) { aim(...wallAim); assertClear(label); }
        assert(hits.some(hit => hit.name === 'wall'), `${variant}/${name}/${label}: wall must remain reachable after sliding clear`);
      }

      for (const fps of [30, 60, 120]) {
        hammer.reset(); hammer.setActive(true);
        const cursorPath = [wallAim, [.5, .48], [.382, .656], [.764, .3125], [.243, .333], [.528, .729], [.722, .469], wallAim];
        let previous = cursorPath[0];
        for (const next of cursorPath) {
          const count = Math.round(fps * .35);
          for (let frame = 0; frame <= count; frame++) {
            const t = frame / count;
            aim(previous[0] + (next[0] - previous[0]) * t, previous[1] + (next[1] - previous[1]) * t, 1 / fps);
            assertClear(`${fps}fps sweep`);
          }
          previous = next;
        }
      }
      const stereo = box('Desk radio', [.649,.317,.20], [1.71, 1.596, -2.397]);
      stereo.rotation.y = -.23; stereo.userData.tabletopMelee = true;
      scene.updateMatrixWorld(true); targets.push(stereo);
      bounds.push({ mesh: stereo, box: new THREE.Box3().setFromObject(stereo) });
      for (const x of [-.222, 0, .222]) {
        const onSpeaker = project(stereo.localToWorld(new THREE.Vector3(x, -.019, .101)));
        hammer.reset(); hammer.setActive(true);
        for (let frame = 0; frame < 60; frame++) aim(...onSpeaker);
        hits.length = 0; hammer.swing(ray);
        for (let frame = 0; frame < 45; frame++) aim(...onSpeaker);
        assert(hits.some(h => h.name === 'Desk radio'), variant + '/' + name + ': strike the tabletop stereo at ' + x);
        assert(!hits.some(h => h.name === 'desk'), 'Resting the handle on the desk must not count as a blow');
      }
      // Touch jumps from the pickup on one side of the desk to the stereo
      // on the other. The rendered face travels first, then deals the hit.
      for (const fps of [30, 60, 120]) {
        const from = project(pickup.clone()), speaker = project(stereo.localToWorld(new THREE.Vector3(.22,-.019,.11)));
        hammer.reset(); hammer.setActive(true);
        for (let i = 0; i < 12; i++) aim(...from, 1 / fps);
        ray.setFromCamera(new THREE.Vector2(speaker[0] * 2 - 1, 1 - speaker[1] * 2), camera);
        hits.length = 0; hammer.swing(ray);
        assert.equal(hits.length, 0, 'Selecting a distant radio must not produce an instant hit');
        for (let i = 0; i < fps && !hits.some(hit => hit.name === 'Desk radio'); i++) {
          aim(...speaker, 1 / fps);
          assertClear('cross-desk stroke');
        }
        assert(hits.some(hit => hit.name === 'Desk radio'), variant + '/' + name + ': cross-desk tap at ' + fps + 'fps');
        const start = project(stereo.localToWorld(new THREE.Vector3(-.07, -.019, .11)));
        const end = project(stereo.localToWorld(new THREE.Vector3(.35, -.019, .11)));
        hammer.reset(); hammer.setActive(true); hits.length = 0;
        for (let i = 0; i < fps; i++) aim(...start, 1 / fps);
        assert(!hits.some(hit => hit.name === 'Desk radio'), 'Pointing a motionless hammer should leave the stereo intact');
        const steps = Math.ceil(fps * .12);
        for (let i = 1; i <= steps; i++) {
          aim(start[0] + (end[0] - start[0]) * i / steps, start[1] + (end[1] - start[1]) * i / steps, 1 / fps);
        }
        for (let i = 0; i < fps / 2; i++) aim(...end, 1 / fps);
        assert(hits.some(hit => hit.name === 'Desk radio'), variant + '/' + name + ': the hammer should follow through when swept past the speaker at ' + fps + 'fps');
      }
    } finally { new Set(resources).forEach(resource => resource.dispose()); scene.clear(); }
  }
  console.log(`Hammer passed: actual textured-model geometry and procedural fallback, desktop/phone/tablet wall reach, occlusion, and ${checkedFrames} checked poses, including 30/60/120fps sweeps; ${Math.round(performance.now() - start)}ms.`);
} finally { await fs.rm(temporary, { recursive: true, force: true }); }
