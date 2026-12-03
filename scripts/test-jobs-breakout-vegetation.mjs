import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import * as THREE from 'three';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'jobs-vegetation-'));
const start = performance.now();
try {
  await fs.symlink(path.join(root, 'node_modules'), path.join(temporary, 'node_modules'), 'dir');
  const source = await fs.readFile(path.join(root, 'components/jobs/breakout/vegetation-influence.ts'), 'utf8');
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
  const modulePath = path.join(temporary, 'vegetation-influence.mjs');
  await fs.writeFile(modulePath, output);
  const { createVegetationInfluence } = await import(pathToFileURL(modulePath));

  // Simulate sparse trackpad delivery independently of rendering cadence.
  // A steady slow hand should not create a new kick on each pointer event.
  for (const fps of [30, 60, 120]) for (const [cadence, pattern] of [
    ['10Hz', [.1]], ['30Hz', [1 / 30]], ['irregular', [.025, .09, .045, .13, .04, .067]],
  ]) {
    const brush = createVegetationInfluence(() => 0), dt = 1 / fps;
    const ray = new THREE.Ray(new THREE.Vector3(0, 2, -20), new THREE.Vector3(0, -1, 0));
    let next = 0, index = 0, revision = 0, previous = 0, maximumStep = 0;
    const angles = [];
    brush.update(0, dt, ray, revision);
    for (let frame = 1; frame <= fps * 5; frame++) {
      const time = frame / fps;
      while (next <= time + 1e-8) {
        ray.origin.x = next * .04; revision++;
        next += pattern[index++ % pattern.length];
      }
      brush.update(time, dt, ray, revision);
      const live = brush.snapshot().strokes[0];
      const angle = live.direction[0] * live.strength * .64;
      if (time > 2) { angles.push(angle); maximumStep = Math.max(maximumStep, Math.abs(angle - previous)); }
      previous = angle;
    }
    const mean = angles.reduce((sum, angle) => sum + angle, 0) / angles.length;
    const relativeSpread = (Math.max(...angles) - Math.min(...angles)) / mean;
    assert(mean > .02, `${fps}/${cadence}: slow movement must remain responsive`);
    assert(relativeSpread < .16, `${fps}/${cadence}: event cadence must not repeatedly pulse the bend`);
    assert(maximumStep < .0035, `${fps}/${cadence}: slow input must not produce abrupt force changes`);

    // The pointer stops, but camera parallax continues changing its world ray.
    // Neither the bend nor its position may be driven by those camera changes.
    const lastPointerX = ray.origin.x;
    for (let frame = 1; frame <= fps * 3; frame++) {
      ray.origin.x = 5 + Math.sin(frame) * 2;
      brush.update(5 + frame / fps, dt, ray, revision);
    }
    assert.equal(brush.snapshot().strength, 0, `${fps}/${cadence}: the brush must settle with a stationary pointer`);
    assert(Math.abs(brush.snapshot().position[0] - lastPointerX) < 1e-6, `${fps}/${cadence}: camera motion must not drag the brush`);
  }

  // A slowly moving hand must remain gentle even while camera parallax is
  // much faster. Compare both pointer positions through the current camera.
  for (const handSpeed of [0, .002]) {
    const brush = createVegetationInfluence(() => 0), dt = 1 / 60;
    const ray = new THREE.Ray(), prior = new THREE.Ray(); let peak = 0;
    for (let frame = 0; frame < 180; frame++) {
      const t = frame * dt, cameraX = Math.sin(t * 8) * .4;
      ray.origin.set(cameraX, 2, -20); ray.direction.set(handSpeed * t, -2, 0).normalize();
      prior.origin.copy(ray.origin); prior.direction.set(handSpeed * Math.max(0, t - dt), -2, 0).normalize();
      brush.update(t, dt, ray, frame, prior);
      peak = Math.max(peak, brush.snapshot().strength);
    }
    assert(peak < .004, 'Camera movement must not amplify a tiny pointer sweep');
    if (handSpeed) assert(peak > .001, 'Separating camera movement must preserve the actual slow hand input');
  }

  // The final height bracket used to quantise depth in 5.86mm steps. A plane
  // supplies an analytic intersection for tiny, continuously changing rays.
  let maximumDepthError = 0;
  for (let i = 0; i < 100; i++) {
    const slope = .5 + i * .00008, brush = createVegetationInfluence(() => 0);
    const ray = new THREE.Ray(new THREE.Vector3(0, 2, -12), new THREE.Vector3(0, -1, -slope).normalize());
    brush.update(0, 1 / 60, ray, 1);
    maximumDepthError = Math.max(maximumDepthError, Math.abs(brush.snapshot().position[2] - (-12 - 2 * slope)));
  }
  assert(maximumDepthError < 1e-7, 'Small pointer movements must not snap the height intersection between depth steps');
  console.log(`Vegetation passed: slow input at nine render/event cadences, stationary decay, camera/hand separation and smooth depth intersections; ${Math.round(performance.now() - start)}ms.`);
} finally { await fs.rm(temporary, { recursive: true, force: true }); }
