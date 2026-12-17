import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as THREE from 'three';
import ts from 'typescript';

const root = fileURLToPath(new URL('../', import.meta.url));
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'jobs-latte-'));
try {
  await fs.symlink(path.join(root, 'node_modules'), path.join(temp, 'node_modules'), 'dir');
  for (const name of ['weapon-options', 'grip-badge', 'weapons', 'latte-cup', 'latte-effects']) {
    const source = await fs.readFile(path.join(root, 'components/jobs/breakout', name + '.ts'), 'utf8');
    const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } });
    await fs.writeFile(path.join(temp, name + '.mjs'), compiled.outputText.replace(/from "\.\/([^"]+)"/g, 'from "./$1.mjs"'));
  }
  const { LatteCup } = await import(pathToFileURL(path.join(temp, 'latte-cup.mjs')));
  const { LatteEffects } = await import(pathToFileURL(path.join(temp, 'latte-effects.mjs')));
  for (const fps of [30, 60, 120]) {
    const scene = new THREE.Scene(), resources = [], pose = new THREE.Matrix4();
    const compact = fps === 30, cup = new LatteCup(resources), effects = new LatteEffects(scene, resources, compact, cup);
    const desk = new THREE.Mesh();
    scene.add(desk);
    const physics = { surfaceBelow: x => x < 0 ? { height: 1.4, support: desk } : { height: 0, support: null }, projectileHit: () => null };
    for (const x of [-1.5, 1.5]) {
      cup.reset(); effects.reset();
      const initial = cup.fill;
      let maxDrops = 0;
      const advance = (frames, angle, asleep = false) => {
        pose.makeRotationZ(angle).setPosition(x, 1.7, 0);
        for (let i = 0; i < frames; i++) {
          cup.update(1 / fps, pose, asleep, effects.pour);
          effects.update(1 / fps, physics, () => {});
          maxDrops = Math.max(maxDrops, effects.counts.drops);
        }
      };
      advance(fps, 0, true);
      const surface = cup.art.getObjectByName('Free coffee surface').geometry;
      const version = surface.attributes.position.version;
      advance(fps, 0, true);
      assert.equal(surface.attributes.position.version, version, 'Sleeping coffee should not upload geometry');
      assert.equal(cup.fill, initial, 'An upright cup holds its coffee');
      for (let i = 1; i <= fps; i++) advance(1, i / fps * Math.PI * .49);
      advance(fps * 2, Math.PI * .49, true);
      assert(cup.spilled > initial * .75 && cup.fill >= 0);
      assert(Math.abs(cup.fill + cup.spilled - initial) < 1e-8, 'A spill must conserve the starting volume');
      assert(maxDrops > 0 && maxDrops <= (compact ? 12 : 18));
      advance(fps * 2, 0, true);
      const remaining = cup.fill;
      advance(fps, 0, true);
      assert.equal(cup.fill, remaining, 'Righting the cup stops the spill');
      const puddles = scene.getObjectByName('Coffee puddles');
      assert(puddles.count > 0 && puddles.count <= 8);
      const matrix = new THREE.Matrix4(), height = x < 0 ? 1.4 : 0;
      for (let j = 0; j < puddles.count; j++) {
        puddles.getMatrixAt(j, matrix);
        assert(Math.abs(matrix.elements[13] - height) < .012, 'Coffee must land on the surface below');
      }
      const puddleVersion = puddles.instanceMatrix.version;
      advance(fps, 0, true);
      assert.equal(puddles.instanceMatrix.version, puddleVersion, 'Settled puddles should not upload transforms');
      if (x < 0) { desk.visible = false; advance(1, 0); desk.visible = true; }
      else advance(22 * fps, 0, true);
      assert.equal(effects.counts.puddles, 0, 'A missing support or an expired stain must leave no floating puddle');
    }
    effects.reset(); cup.reset();
    const start = new THREE.Matrix4().makeTranslation(1.2, 2, 0), target = new THREE.Vector3(1.2, 2, -4);
    const tool = {root: new THREE.Group(), body: {angularVelocity: new THREE.Vector3()}};
    const held = cup.art.clone(true), ice = held.getObjectByName('Floating ice').geometry;
    const straw = held.getObjectByName('Hollow green straw'), flyingStraw = scene.getObjectByName('Flying latte straw');
    const angledCup = new THREE.Matrix4().compose(new THREE.Vector3(.75, 1.3, -.4),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(-.4, .1, .3)), new THREE.Vector3(.86, .86, .86));
    const launchPose = new THREE.Matrix4();
    for (let i = 4; i >= 0; i--) {
      const visibleCentre = new THREE.Vector3().fromBufferAttribute(ice.getAttribute('cubeOffset'), i).applyMatrix4(angledCup);
      assert.equal(cup.takeShot(angledCup, launchPose), 'ice');
      assert(new THREE.Vector3().setFromMatrixPosition(launchPose).distanceTo(visibleCentre) < 1e-6, 'A shot starts at the cube that disappeared');
    }
    assert.equal(cup.takeShot(angledCup, launchPose), 'straw');
    assert(launchPose.equals(angledCup.clone().multiply(straw.matrix)), 'The flying straw starts at the actual tilt and location of the drinking straw');
    cup.reset();
    const wall = new THREE.Mesh(new THREE.BoxGeometry(3, 4, .08), new THREE.MeshBasicMaterial());
    wall.position.copy(target); wall.updateMatrixWorld(); resources.push(wall.geometry,wall.material);
    physics.projectileHit = (ray, reach) => {
      ray.far = reach;
      return ray.intersectObject(wall)[0];
    };
    physics.hit = object => assert(object === wall);
    let landed = 0;
    physics.releaseProp = (body, position) => {
      assert(body === tool.body && position.z > target.z + .15, 'The one cup body rebounds on the room side of the wall');
      landed++;
    };
    for (let i = 4; i >= 0; i--) {
      assert.equal(effects.launch(start,target,tool), 'ice');
      assert.equal(ice.instanceCount,i, 'Consume one of the cubes actually drawn in the held and desk models');
      assert(straw.material.visible);
    }
    effects.update(1 / fps, physics, () => {});
    assert.equal(effects.counts.ice, 5);
    assert.equal(effects.launch(start,target,tool),'straw');
    effects.update(1 / fps, physics, () => {});
    assert(!straw.material.visible && flyingStraw.visible && flyingStraw.geometry === straw.geometry);
    assert.equal(effects.launch(start,target,tool),'cup');
    assert(cup.spent && effects.cupFlying && tool.root.visible && cup.fill === .78);
    for (let i = 0; i < 10; i++) assert.equal(effects.launch(start,target,tool),null);
    let splash = 0;
    for (let i = 0; i < fps * 2; i++) {
      effects.update(1/fps,physics,()=>{}); splash = Math.max(splash,effects.counts.drops);
    }
    assert.equal(landed,1); assert.equal(effects.hits,7); assert.equal(effects.shots,7);
    assert(splash > 0 && effects.counts.puddles > 0 && cup.fill === 0 && cup.spilled === .78);
    effects.reset(); cup.reset();
    assert.equal(ice.instanceCount,5); assert(straw.material.visible && !cup.spent && !effects.cupFlying);
    assert.deepEqual(effects.counts, {ice: 0, drops: 0, puddles: 0});
    assert.equal(cup.spilled, 0);
    wall.position.z = -15.2; wall.updateMatrixWorld();
    for (let i = 0; i < 5; i++) cup.takeShot(start, launchPose);
    effects.launch(start,wall.position,tool);
    for (let i = 0; i < fps * 1.2; i++) effects.update(1/fps,physics,()=>{});
    assert.equal(effects.hits,1,'The slower straw must still reach a target at the far side of the room');
    effects.launch(start,wall.position,tool);
    assert(effects.cupFlying);
    effects.reset(); cup.reset();
    assert(!effects.cupFlying && effects.shots === 0 && ice.instanceCount === 5, 'Reset mid-throw must cancel the flying cup and restore its contents');
    resources.forEach(resource => resource.dispose());
  }
  console.log('Latte passed at 30, 60 and 120 Hz: five actual cubes, matching straw, single thrown cup, coffee splash, finite supply, sleeping updates and reset.');
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}
