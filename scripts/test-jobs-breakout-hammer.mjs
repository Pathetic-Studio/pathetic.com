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
  for (const name of ['melee', 'weapon-options', 'grip-badge', 'weapons']) {
    const source = await fs.readFile(path.join(root, 'components/jobs/breakout', `${name}.ts`), 'utf8');
    const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText.replace(/from "\.\/([^"]+)"/g, 'from "./$1.mjs"');
    await fs.writeFile(path.join(temporary, `${name}.mjs`), output);
  }
  const { CursorHammer } = await import(pathToFileURL(path.join(temporary, 'melee.mjs')));
  const { getGripDropNdc } = await import(pathToFileURL(path.join(temporary, 'weapon-options.mjs')));
  const asset = await loadGeometryModel('public/models/jobs-breakout/workshop-claw-hammer.glb');
  for (const [tool, model] of [['hammer', asset], ['hammer', null], ['bat', null]]) {
    for (const [name, aspect, fov, cameraZ] of [['desktop', 1.5, 62, 2.6], ['phone', 390/844, 78, 4], ['tablet', 820/1180, 78, 4]]) {
      const scene = new THREE.Scene(), resources = [], targets = [], hits = [];
      const box = (name, size, position) => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshBasicMaterial());
        mesh.name = name; mesh.position.set(...position); scene.add(mesh); targets.push(mesh);
        resources.push(mesh.geometry, mesh.material); return mesh;
      };
      const wall = box('wall', [12, 4.8, .2], [0, 2.4, -6]);
      const desk = box('desk', [5, .055, 2.4], [0, 1.3965, -1.6]);
      const monitor = box('monitor', [1.18, 1.15, .66], [0, 2.01, -2.12]);
      const radio = box('radio', [.649, .317, .20], [1.71, 1.596, -2.397]);
      radio.rotation.y = -.23; radio.userData.tabletopMelee = true;
      scene.updateMatrixWorld(true);
      const physics = {
        closestHit(ray, reach) { return ray.intersectObjects(targets, false).find(hit => hit.distance <= reach); },
        hit(object, point) { hits.push({ object, point: point.clone() }); },
      };
      const toolView = new CursorHammer(scene, physics, resources, () => {});
      if (model) toolView.setModel(model);
      toolView.useTool(tool);
      const camera = new THREE.PerspectiveCamera(fov, aspect, .06, 450);
      camera.position.set(0, 2.85, cameraZ); camera.rotation.x = -.2; camera.updateMatrixWorld(true);
      const ray = new THREE.Raycaster(); let time = 0;
      const pointAt = p => { const ndc = p.clone().project(camera); ray.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera); };
      const step = (dt, held = false) => {
        time += dt;
        toolView.update(ray, camera, dt, time, held, getGripDropNdc(tool, name !== "desktop", name !== "desktop"));
      };
      const check = `${tool}/${model ? 'textured' : 'procedural'}/${name}`;
      const samples = [], seen = new Set();
      toolView.root.updateMatrixWorld(true);
      toolView.root.traverse(part => {
        if (!(part instanceof THREE.Mesh)) return;
        const vertices = part.geometry.getAttribute('position');
        for (let i = 0; i < vertices.count; i++) {
          const v = toolView.root.worldToLocal(part.localToWorld(new THREE.Vector3().fromBufferAttribute(vertices, i)));
          const key = v.toArray().map(x=>x.toFixed(3)).join(',');
          if (!seen.has(key)) { seen.add(key); samples.push(v); }
        }
      });
      const interiors = targets.map(mesh => {
        mesh.geometry.computeBoundingBox();
        return { mesh, inverse: mesh.matrixWorld.clone().invert(), box: mesh.geometry.boundingBox.clone().expandByScalar(-.008) };
      });
      const probe = new THREE.Vector3();
      const checkClear = label => {
        toolView.root.updateWorldMatrix(true, false);
        for (const {mesh, inverse, box} of interiors) {
          for (const vertex of samples) {
            probe.copy(vertex).applyMatrix4(toolView.root.matrixWorld).applyMatrix4(inverse);
            assert(!box.containsPoint(probe), `${check}/${label}: tool entered ${mesh.name} at ${probe.toArray()}`);
          }
        }
        checkedFrames++;
      };
      const probes = [[wall, new THREE.Vector3(0, 3.16, -5.9)], [wall, new THREE.Vector3(-1.7, 3.07, -5.9)],
        [monitor, new THREE.Vector3(.12, 2.11, -1.79)], [desk, new THREE.Vector3(-.82, 1.424, -.8)],
        [radio, radio.localToWorld(new THREE.Vector3(.18,-.019,.1))]];
      try {
        for (const fps of [30, 60, 120]) for (const [target, point] of probes) {
          const dt = 1/fps;
          hits.length = 0; toolView.reset(); toolView.setActive(true);
          pointAt(point); for (let i=0; i<12; i++) step(dt);
          assert(toolView.root.position.distanceTo(camera.position) < 1.9, `${check}: pickup should arrive in the foreground`);
          assert.equal(hits.length, 0, 'Hover alone cannot damage anything');
          toolView.swing(ray); assert.equal(hits.length, 0, 'Damage waits for the visible impact');
          const start = time;
          pointAt(new THREE.Vector3(1.3, 2.6, -3)); // move away immediately after the click
          for (let i=0; i<fps; i++) { step(dt); checkClear(`${fps} Hz strike on ${target.name}, frame ${i}`); }
          assert.equal(hits.length, 1, `${check}: one click = one contact`);
          assert.equal(hits[0].object, target, `${check}: hit the originally picked surface`);
          assert(hits[0].point.distanceTo(point) < .008);
          assert(new THREE.Vector3().fromArray(toolView.lastImpact.head).distanceTo(hits[0].point)<.008, 'The visible tool face must reach the selected point');
          const delay = toolView.lastImpact.time - start;
          assert(delay > .15 && delay < .28, 'A wall and a desk share a short, perceptible approach');
          assert(toolView.root.position.distanceTo(camera.position)<1.9, 'Each strike must return to its near-camera pose');
        }
        const [first, second] = probes;
        hits.length = 0; pointAt(first[1]); toolView.swing(ray); step(.05);
        pointAt(second[1]); toolView.swing(ray);
        assert.equal(hits.length, 0, 'A buffered click waits for visible contact');
        for (let i=0; i<100; i++) step(1/60);
        assert.equal(hits.length, 2, 'Two deliberate clicks should produce two swings');
        assert(hits[1].point.distanceTo(second[1]) < .008);
        // Repeated hits at the same point should have visibly different arcs,
        // for the same distance travelled (independent of random timing).
        const halfway = [];
        pointAt(first[1]); hits.length = 0;
        const viewDirection = camera.getWorldDirection(new THREE.Vector3());
        for (let i = 0; i < 8; i++) {
          const near = toolView.facePosition(new THREE.Vector3());
          toolView.swing(ray);
          let crossed = false;
          for (let frame = 0; frame < 96; frame++) {
            step(1/120);
            const head = toolView.facePosition(probe);
            if (frame === 3) assert(head.clone().sub(near).dot(viewDirection) < -.012,
              'The near-camera draw-back must be visible before the forward stroke');
            if (!crossed && head.z < (near.z + first[1].z) / 2) {
              halfway.push(head.clone());
              crossed = true;
            }
          }
        }
        assert.equal(hits.length, 8);
        assert.equal(halfway.length, 8);
        assert(hits.every(hit => hit.point.distanceTo(first[1]) < .008));
        assert(Math.max(...halfway.map(p => p.x)) - Math.min(...halfway.map(p => p.x)) > .40,
          'Vary the side-to-side arc on repeated clicks');
        assert(Math.max(...halfway.map(p => p.y)) - Math.min(...halfway.map(p => p.y)) > .13,
          'Vary the height of the swing on repeated clicks');
        hits.length = 0; toolView.swing(ray); step(.05); toolView.setActive(false); toolView.setActive(true);
        for (let i=0; i<60; i++) step(1/60);
        assert.equal(hits.length, 0, 'Dropping or changing tools cancels a pending hit');

        const movingTarget = probes.at(-1)[1];
        pointAt(movingTarget); toolView.swing(ray); step(.05);
        radio.position.x -= .12; radio.updateMatrixWorld(true);
        for (let i = 0; i < 60; i++) step(1 / 60);
        assert.equal(hits.length, 1);
        assert(hits[0].point.distanceTo(movingTarget.clone().add(new THREE.Vector3(-.12, 0, 0))) < .008,
          'A moving prop keeps the point picked on its surface');
        hits.length = 0;
        pointAt(first[1]); toolView.swing(ray); step(.05);
        targets.splice(targets.indexOf(wall), 1);
        for (let i = 0; i < 60; i++) step(1 / 60);
        assert.equal(hits.length, 0, 'A target removed during the approach cannot receive a ghost hit');
      } finally { new Set(resources).forEach(resource => resource.dispose()); }
    }
  }
  console.log(`Melee passed on desktop, phone and tablet, including the loaded claw hammer, its fallback and the bat. ${checkedFrames} poses checked for clipping at 30/60/120 Hz.`);
} finally { await fs.rm(temporary, { recursive: true, force: true }); }
