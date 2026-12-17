import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import * as THREE from 'three';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'jobs-grid-'));
const started = performance.now();
const transpile = source => ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020,
} }).outputText;
const geometry = new THREE.BoxGeometry(1, 1, .1);
const material = new THREE.MeshBasicMaterial({ color: 0xff18a0 });
const previousDocument = globalThis.document;
globalThis.document = { activeElement: null, pointerLockElement: null };

try {
  await fs.symlink(path.join(root, 'node_modules'), path.join(temporary, 'node_modules'), 'dir');
  await fs.writeFile(path.join(temporary, 'grid.mjs'), transpile(await fs.readFile(path.join(root, 'components/jobs/breakout/job-grid.ts'), 'utf8')));
  await fs.writeFile(path.join(temporary, 'overhead.mjs'), transpile(await fs.readFile(path.join(root, 'components/jobs/breakout/job-overhead.ts'), 'utf8')));
  await fs.writeFile(path.join(temporary, 'postings.mjs'), transpile(await fs.readFile(path.join(root, 'components/jobs/breakout/noticeboard-postings.ts'), 'utf8')));
  const { jobGridSlots } = await import(pathToFileURL(path.join(temporary, 'grid.mjs')));
  await fs.writeFile(path.join(temporary, 'appearance.mjs'), transpile(await fs.readFile(path.join(root, 'components/jobs/breakout/star-appearance.ts'), 'utf8')));
  const { STAR_GLOW, createBreakoutStarGlowTexture, createBreakoutStarGlowMaterial } = await import(pathToFileURL(path.join(temporary, 'appearance.mjs')));
  const halo = createBreakoutStarGlowTexture(), haloMaterial = createBreakoutStarGlowMaterial(halo, 0xff18a0);
  const { data, width: haloWidth, height: haloHeight } = halo.image;
  const centreAlpha = data[((haloHeight / 2) * haloWidth + haloWidth / 2) * 4 + 3] / 255;
  assert(centreAlpha > .7, 'The restored soft glow must have a filled centre, not a hollow ring');
  let maximumAlpha = 0;
  for (let i = 3; i < data.length; i += 4) maximumAlpha = Math.max(maximumAlpha, data[i] / 255);
  assert(maximumAlpha * STAR_GLOW.hoverOpacity < .66, 'Hover glow must retain a bounded soft intensity');
  let previousAlpha = centreAlpha;
  for (let x = haloWidth / 2 + 1; x < haloWidth; x++) {
    const alpha = data[((haloHeight / 2) * haloWidth + x) * 4 + 3] / 255;
    assert(alpha <= previousAlpha && previousAlpha - alpha < .06, 'Glow must fade continuously from the centre without a ring or hard edge');
    previousAlpha = alpha;
  }
  assert(previousAlpha < .01);
  assert.equal(haloMaterial.blending, THREE.AdditiveBlending, 'The soft glow must retain the established additive lighting');
  halo.dispose(); haloMaterial.dispose();

  // Run the real engine methods without constructing WebGL or unrelated scene
  // systems. Only the free-floating branch's terrain is replaced by a flat bed.
  const source = ts.createSourceFile('engine.ts', await fs.readFile(path.join(root, 'components/jobs/breakout/engine.ts'), 'utf8'), ts.ScriptTarget.Latest, true);
  const engine = source.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === 'BreakoutEngine');
  const methods = new Set(['updateStarMotion', 'constrainStar', 'setJobLayout', 'beginLayoutTravel', 'updateLayoutCamera', 'reset', 'jobHome', 'refreshJobLayout',
    'setJobFilter', 'updateStarAppearance', 'beginStarDrag', 'finishStarDrag', 'updateCursor', 'targetRay', 'interact', 'openJob']);
  const isolated = ts.factory.updateClassDeclaration(engine, engine.modifiers, engine.name, engine.typeParameters, engine.heritageClauses,
    engine.members.filter(node => methods.has(node.name?.getText(source))));
  await fs.writeFile(path.join(temporary, 'engine.mjs'), transpile('import * as THREE from "three";\nimport {postingType} from "./postings.mjs";\nimport {jobOverheadPlan, OVERHEAD_ROTATION, positionOverheadJobs} from "./overhead.mjs";\nimport {jobGridSlots} from "./grid.mjs";\nimport {STAR_GLOW,updateBreakoutStarAppearance} from "./appearance.mjs";\nconst terrainHeight = () => 0, LANDSCAPE_STAR_Z = -22;\n' + ts.createPrinter().printNode(ts.EmitHint.Unspecified, isolated, source)));
  const { BreakoutEngine } = await import(pathToFileURL(path.join(temporary, 'engine.mjs')));

  const makeEngine = (count, width, height, reducedMotion = false) => {
    const instance = new BreakoutEngine();
    const camera = new THREE.PerspectiveCamera(60, width / height, .06, 450);
    camera.position.set(2, 5, -12); camera.rotation.set(-.24, .37, 0); camera.updateMatrixWorld(true);
    const captures = new Set(), opened = [], css = new Map();
    const jobs = Array.from({ length: count }, (_, i) => ({ key: `job-${i}`, title: `Role ${i}`, team: [0, 2, 5].includes(i) ? 'Design' : 'Production' }));
    Object.assign(instance, {
      camera, jobs, host: { parentElement: { style: { setProperty() {} }, scrollTop: 0 }, clientWidth: width, clientHeight: height, dataset: {}, style: { setProperty: (key, value) => css.set(key, value) } },
      phase: 'landscape', active: true, paused: false, jobLayout: 'free', compact: width < 800,
      reducedMotion, time: 0, gridSlots: jobGridSlots(count, width, height), gridTarget: new THREE.Vector3(), starDrag: null,
      jobFilter: null, hoveredStar: null, labelHover: null,
      pointerInside: false, pointer: new THREE.Vector2(), ray: new THREE.Raycaster(), endLookDrag() {}, finishCorpseDrag() {},
      pigeon: { hitTest: () => false, resetContacts() {} }, callbacks: { job: job => opened.push(job) }, opened, captures,
      keys: new Set(), movement: new THREE.Vector2(),
      renderer: { domElement: { style: {}, focus() {}, setPointerCapture: id => captures.add(id),
        hasPointerCapture: id => captures.has(id), releasePointerCapture: id => captures.delete(id) } },
      stars: Array.from({ length: count }, (_, i) => {
        const mesh = new THREE.Mesh(geometry, material.clone()), glow = new THREE.Sprite(new THREE.SpriteMaterial());
        const origin = new THREE.Vector3((i % 4 - 1.5) * 2, 3 + i % 2, -22 - Math.floor(i / 4));
        mesh.position.copy(origin); mesh.scale.setScalar(1.8); mesh.userData.job = jobs[i];
        return { mesh, glow, home: origin.clone(), origin, velocity: new THREE.Vector3(1, 2, -1), outsideTime: 1, recovering: true,
          job: jobs[i], included: true, layoutIndex: i, reveal: 1, hover: 0, baseColor: mesh.material.color.clone(),
          label: { hidden: false, matches: () => true } };
      }),
    });
    instance.refreshJobLayout();
    instance.stars.forEach(star => star.mesh.position.copy(star.origin));
    return instance;
  };
  const advance = (instance, seconds, fps = 60) => {
    for (let elapsed = 0; elapsed < seconds; elapsed += 1 / fps) {
      instance.time += 1 / fps;
      instance.stars.forEach((star, index) => {
        instance.updateStarMotion(star, index, 1 / fps);
        instance.updateStarAppearance(star, 1 / fps);
      });
    }
  };
  const assertAligned = instance => {
    instance.stars.filter(star => star.included).forEach(star => {
      const slot = instance.gridSlots[star.layoutIndex], projected = star.mesh.position.clone().project(instance.camera);
      const x = (projected.x + 1) * instance.host.clientWidth / 2;
      const y = (1 - projected.y) * instance.host.clientHeight / 2;
      assert(Math.hypot(x - slot.x, y - slot.y) < .02, 'Real star motion must converge to its screen-space grid slot after camera movement');
      const projectedSize = star.mesh.scale.x * 1.07 * instance.host.clientHeight / (12 * Math.tan(THREE.MathUtils.degToRad(instance.camera.fov / 2)));
      assert(Math.abs(projectedSize - slot.size) < .02, 'Stars must reach the layout size on every viewport');
      assert(projected.z > -1 && projected.z < 1, 'Grid stars must remain in front of the camera');
      assert.equal(star.mesh.material.depthTest, false);
    });
  };
  const dispose = instance => instance.stars.forEach(star => { star.mesh.material.dispose(); star.glow.material.dispose(); });

  assert.deepEqual(jobGridSlots(0, 390, 844), [], 'An empty jobs list has no phantom slots');
  let cases = 0;
  for (const [width, height] of [[1440, 900], [1024, 768], [390, 844], [320, 568], [844, 390]]) {
    for (const count of [1, 3, 4, 5, 8, 12]) {
      const instance = makeEngine(count, width, height), slots = instance.gridSlots;
      assert.equal(slots.length, count);
      for (let offset = 0; offset < count; offset += 4) {
        const row = slots.slice(offset, offset + 4);
        assert(Math.abs(row.reduce((sum, slot) => sum + slot.x, 0) / row.length - width / 2) < 1e-8, 'Every complete or incomplete row must be centred');
        row.forEach((slot, i) => {
          assert.equal(slot.y, row[0].y, 'Each row contains up to four aligned columns');
          assert(slot.size > 0 && slot.labelWidth > 0);
          assert(slot.x - Math.max(slot.size, slot.labelWidth) / 2 >= 0 && slot.x + Math.max(slot.size, slot.labelWidth) / 2 <= width, 'Stars and label widths must fit the viewport');
          assert(slot.y - slot.size / 2 >= 0 && slot.y + slot.size / 2 + 48 <= height, 'Each star must leave room for a wrapped label beneath it');
          if (i) assert(slot.x - row[i - 1].x > Math.max(slot.size, slot.labelWidth), 'Adjacent grid entries must not overlap');
        });
        if (offset) assert(row[0].y > slots[offset - 4].y, 'The fifth job must start a new row');
      }
      const origins = instance.stars.map(star => star.origin.clone());
      assert.equal(instance.setJobLayout('grid'), 'grid');
      assert.equal(instance.host.dataset.jobsGrid, 'true');
      advance(instance, 4, cases++ % 2 ? 30 : 60); assertAligned(instance);

      // Pointer-driven drag wins over the layout; after release, inertia decays
      // and the same star returns to its slot rather than leaving a gap.
      const first = instance.stars[0];
      first.mesh.position.add(new THREE.Vector3(1, .4, -.3));
      const dragged = first.mesh.position.clone(); instance.starDrag = { star: first };
      instance.updateStarMotion(first, 0, 1 / 60);
      assert(first.mesh.position.equals(dragged), 'Grid motion must not fight an active drag');
      instance.starDrag = null; first.velocity.set(5, 2, -1);
      advance(instance, 4); assertAligned(instance);

      instance.camera.rotation.set(-.65, -.9, .12); instance.camera.position.x += 3;
      instance.camera.updateMatrixWorld(true); advance(instance, 4); assertAligned(instance);
      const positions = instance.stars.map(star => star.mesh.position.clone());
      assert.equal(instance.setJobLayout('free'), 'free');
      instance.stars.forEach((star, index) => {
        assert(star.mesh.position.equals(positions[index]), 'Toggling off must animate from the existing pose, not teleport');
        assert(star.home.equals(origins[index]) && star.origin.equals(origins[index]), 'Grid mode must preserve each free-floating home');
        assert(star.recovering && star.velocity.lengthSq() === 0);
        assert(star.mesh.material.depthTest && star.glow.material.depthTest);
      });
      dispose(instance);
    }
  }

  for (const [width, height] of [[1440, 900], [390, 844], [1024, 768]]) {
    const filtered = makeEngine(8, width, height);
    const allHomes = filtered.stars.map(star => star.home.clone());
    filtered.setJobLayout('grid'); advance(filtered, 4);
    const beforeFilter = filtered.stars.map(star => star.mesh.position.clone());
    assert.equal(filtered.setJobFilter(' Design '), true, 'Filter values should tolerate surrounding whitespace');
    assert.equal(filtered.jobFilter, 'Design');
    assert.deepEqual(filtered.stars.filter(star => star.included).map(star => star.job.key), ['job-0', 'job-2', 'job-5']);
    assert.deepEqual(filtered.stars.filter(star => star.included).map(star => star.layoutIndex), [0, 1, 2], 'Sparse matches must compact to dense slots with no gaps');
    assert.equal(filtered.gridSlots.length, 3);
    filtered.stars.forEach((star, index) => {
      assert(star.mesh.position.equals(beforeFilter[index]), 'Filtering must animate from the existing position');
      if (!star.included) {
        assert.equal(star.layoutIndex, -1);
        assert(star.label.hidden, 'Excluded labels must hide immediately, before the star finishes shrinking');
      }
    });
    const excluded = filtered.stars[1];
    advance(filtered, .05);
    assert(excluded.reveal > .005 && excluded.reveal < 1, 'Excluded stars should shrink smoothly rather than disappear on the first frame');
    advance(filtered, 4); assertAligned(filtered);
    assert(!excluded.mesh.visible && !excluded.glow.visible && excluded.reveal < .005, 'Excluded star and halo must disappear together');
    assert.equal(filtered.setJobFilter('Unknown team'), false, 'An invalid filter must not clear every job');
    assert.equal(filtered.jobFilter, 'Design'); assert.equal(filtered.gridSlots.length, 3);
    filtered.setJobLayout('free'); filtered.setJobLayout('grid');
    assert.equal(filtered.gridSlots.length, 3, 'Grid toggles must preserve the current filter');
    filtered.host.clientWidth = height; filtered.host.clientHeight = width;
    filtered.camera.aspect = height / width; filtered.camera.updateProjectionMatrix(); filtered.refreshJobLayout();
    advance(filtered, 4); assertAligned(filtered);
    const beforeAll = filtered.stars.map(star => star.mesh.position.clone());
    assert.equal(filtered.setJobFilter(null), true);
    filtered.stars.forEach((star, index) => {
      assert(star.mesh.position.equals(beforeAll[index]), 'All must restore jobs without teleporting them');
      // Restore the original dimensions before comparing portrait-specific homes.
      assert(star.included && star.layoutIndex === index);
    });
    filtered.host.clientWidth = width; filtered.host.clientHeight = height;
    filtered.camera.aspect = width / height; filtered.camera.updateProjectionMatrix(); filtered.refreshJobLayout();
    filtered.stars.forEach((star, index) => assert(star.home.equals(allHomes[index]) && star.origin.equals(allHomes[index]), 'All must restore the original free-floating homes'));
    advance(filtered, 4); assertAligned(filtered);
    assert(filtered.stars.every(star => star.mesh.visible && star.glow.visible));
    dispose(filtered);
  }

  // Raycaster does not respect Object3D.visible. An excluded foreground star
  // must not intercept hover, dragging or clicks during its exit animation.
  const picking = makeEngine(8, 390, 844);
  picking.camera.position.set(0, 3, 0); picking.camera.rotation.set(0, 0, 0); picking.camera.updateMatrixWorld(true);
  picking.stars.forEach((star, i) => star.mesh.position.set(20 + i * 2, 3, -6));
  const front = picking.stars[1], behind = picking.stars[0];
  front.mesh.position.set(0, 3, -4); behind.mesh.position.set(0, 3, -6);
  picking.setJobFilter('Design'); picking.pointerInside = true; picking.updateCursor();
  assert.equal(picking.hoveredStar, behind, 'An excluded foreground star cannot steal hover');
  picking.interact(); assert.deepEqual(picking.opened, [behind.job], 'An excluded foreground star cannot steal clicks');
  picking.openJob(front.job); assert.equal(picking.opened.length, 1, 'Direct label calls cannot open a filtered-out job');
  assert(picking.beginStarDrag({ button: 0, pointerType: 'mouse', pointerId: 42, clientX: 195, clientY: 422, preventDefault() {} }));
  assert.equal(picking.starDrag.star, behind); assert(picking.captures.has(42));
  behind.velocity.set(3, 2, 1); picking.setJobFilter('Production');
  assert.equal(picking.starDrag, null); assert(!picking.captures.has(42), 'Filtering a dragged job must release its pointer capture');
  assert.equal(behind.velocity.lengthSq(), 0, 'A filtered-out dragged job must not keep its throw velocity');
  assert.notEqual(picking.hoveredStar, behind);

  // Repeated hover uses the immutable base colour, so it cannot accumulate
  // white tint or glow after entering and leaving several times.
  picking.pointerInside = false; picking.updateCursor();
  const hovered = front, untouched = picking.stars[3];
  for (let cycle = 0; cycle < 3; cycle++) {
    picking.labelHover = hovered; picking.updateCursor();
    advance(picking, 2);
    assert(hovered.mesh.material.color.equals(hovered.baseColor) && hovered.glow.material.color.equals(hovered.baseColor), 'Hover must preserve saturated body and halo hues across repeated entries');
    assert(Math.abs(hovered.glow.material.opacity - STAR_GLOW.hoverOpacity) < 1e-6 && STAR_GLOW.hoverOpacity > STAR_GLOW.opacity);
    assert(Math.abs(hovered.glow.scale.x / hovered.mesh.scale.x - STAR_GLOW.hoverScale) < 1e-6 && STAR_GLOW.hoverScale > STAR_GLOW.scale);
    assert(untouched.mesh.material.color.equals(untouched.baseColor), 'Only the targeted job should brighten');
    picking.labelHover = null; picking.updateCursor(); advance(picking, 2);
    assert(hovered.mesh.material.color.toArray().every((value, i) => Math.abs(value - hovered.baseColor.toArray()[i]) < 1e-6), 'Leaving hover must restore the exact baseline colour');
    assert(Math.abs(hovered.glow.material.opacity - STAR_GLOW.opacity) < 1e-6);
  }
  globalThis.document.activeElement = hovered.label; picking.updateCursor();
  assert.equal(picking.hoveredStar, hovered, 'Keyboard focus should highlight the corresponding visible job');
  picking.setJobFilter('Design'); picking.updateCursor();
  assert.notEqual(picking.hoveredStar, hovered, 'Keyboard focus on a filtered-out label cannot keep its star highlighted');
  globalThis.document.activeElement = null;
  dispose(picking);

  // Returning a filtered single job from the camera-relative grid must settle
  // at its free-floating home, not retain a slow horizontal escape velocity.
  const recovery = makeEngine(3, 1440, 900);
  recovery.jobs.forEach((job, index) => { job.team = index ? 'Production' : 'Design'; });
  recovery.setJobLayout('grid'); advance(recovery, 4);
  recovery.setJobFilter('Design'); advance(recovery, 4);
  recovery.setJobLayout('free');
  const returning = recovery.stars[0], intendedHome = returning.home.clone();
  recovery.constrainStar(intendedHome);
  advance(recovery, 30);
  const lateralError = Math.hypot(returning.mesh.position.x - intendedHome.x, returning.mesh.position.z - intendedHome.z);
  assert(lateralError < .05, `A recovered single job must stay at its home after30s; horizontal drift ${lateralError.toFixed(3)}m`);
  assert(Math.hypot(returning.velocity.x, returning.velocity.z) < .001, 'Completed recovery must clear residual horizontal velocity');
  dispose(recovery);

  // The overhead camera travels independently of the walking pose. On reversal,
  // it should start at the currently rendered pose, even halfway through a move.
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const field = makeEngine(3, width, height);
    Object.assign(field, {
      player: field.camera.position.clone(), pitch: field.camera.rotation.x, yaw: field.camera.rotation.y,
      parallax: new THREE.Vector2(), cameraGoal: new THREE.Vector3(), cameraOrientation: new THREE.Quaternion(),
      layoutEuler: new THREE.Euler(),
    });
    field.jobs.forEach((job, index) => { job.team = index === 1 ? 'Design' : 'Production'; });
    const walking = field.player.clone();
    field.setJobLayout('overhead');
    field.time += .4; field.updateLayoutCamera(1 / 60);
    const midway = field.camera.position.clone();
    field.setJobLayout('grid'); field.updateLayoutCamera(1 / 60);
    assert(midway.distanceTo(field.camera.position) < 1e-8, 'Reversing during the move must keep the current camera pose');
    field.setJobLayout('overhead'); field.reducedMotion = true;
    field.updateLayoutCamera(1 / 60);
    assert.equal(field.viewBlend, 1);
    field.stars.forEach((star, i) => field.updateStarMotion(star, i, 1 / 60));
    assert.equal(field.overhead.columns, width < 700 ? 1 : 2);
    const plan = field.overhead;
    assert(plan.maxScroll > 0 && plan.slots.length === 3);
    const initialZ = field.camera.position.z;
    const checkScroll = offset => {
      field.host.parentElement.scrollTop = offset;
      const before = field.overheadScroll;
      field.updateLayoutCamera(1 / 60);
      field.camera.updateMatrixWorld();
      const scroll = Math.max(0, Math.min(offset, plan.maxScroll));
      const rows = field.overheadScroll;
      assert(rows >= Math.min(before, scroll) - .001 && rows <= Math.max(before, scroll) + .001, 'Scroll easing is bounded in both directions');
      if (field.reducedMotion) assert.equal(rows, scroll);
      else if (Math.abs(before - scroll) > 1) assert(Math.abs(rows - before) > 0 && Math.abs(rows - scroll) > .1, 'The rows should lag behind a change in scroll');
      field.stars.forEach((star, i) => {
        field.updateStarMotion(star, i, 1 / 60);
        const projected = star.mesh.position.clone().project(field.camera);
        const slot = plan.slots[i];
        assert(Math.abs(projected.x * width / 2 - slot.x) < .001);
        assert(Math.abs(-projected.y * height / 2 - (slot.y - rows)) < .001,
          'Every projected job must follow the same eased offset as its label');
      });
      const cameraTravel = field.reducedMotion ? 0 : scroll * plan.meadowPerPixel;
      assert(Math.abs(field.camera.position.z - initialZ - cameraTravel) < 1e-7);
    };
    field.viewTravel = null;
    checkScroll(50);
    field.reducedMotion = false;
    for (const offset of [87.25, 38, 100000, 44, -40, 0]) {
      checkScroll(offset); checkScroll(offset);
    }
    for (let frame = 0; frame < 60; frame++) checkScroll(57);
    assert.equal(field.overheadScroll, Math.min(57, plan.maxScroll));
    field.reducedMotion = true;
    assert(field.player.equals(walking));
    field.setJobFilter('Design'); field.updateLayoutCamera(1 / 60);
    assert.equal(field.overhead.maxScroll, 0, 'One centred row needs no scrolling');
    field.setJobLayout('free'); field.updateLayoutCamera(1 / 60);
    assert(field.camera.position.distanceTo(walking) < 1e-8, 'Leaving the meadow restores the original walking location');
    dispose(field);
  }

  const instance = makeEngine(5, 390, 844, true);
  instance.phase = 'office'; assert.equal(instance.setJobLayout('grid'), 'free', 'Grid cannot activate inside the office');
  assert.equal(instance.setJobFilter('Design'), false, 'Filtering cannot activate inside the office');
  instance.phase = 'landscape'; instance.paused = true; assert.equal(instance.setJobLayout('grid'), 'free', 'Paused job detail must retain the existing layout');
  assert.equal(instance.setJobFilter('Design'), false, 'Filtering must respect a full-page modal pause');
  instance.paused = false; instance.setJobLayout('grid'); advance(instance, 1 / 60); assertAligned(instance);
  // Recompute slots exactly as resize does, then verify the real motion follows.
  instance.host.clientWidth = 1024; instance.host.clientHeight = 768;
  instance.camera.aspect = 1024 / 768; instance.camera.updateProjectionMatrix();
  instance.gridSlots = jobGridSlots(5, 1024, 768); advance(instance, 1 / 60); assertAligned(instance);

  Object.assign(instance, {
    pickup: { cancel() {} }, environment: { landscape: { resetInfluence() {} }, ceiling: new THREE.Group() },
    equipment: { reset() {} }, physics: { reset() {} }, latte: { reset() {} }, latteEffects: { reset() {} }, returningTools: new Map(), finishOfficeGrab() {}, phoneMemes: { clear() {} }, resetToolPositions() {}, syncEffects() {}, effects: [],
    player: new THREE.Vector3(), parallax: new THREE.Vector2(), held: new THREE.Group(), tools: [],
    hammer: { setActive() {}, reset() {} }, keys: new Set(), movement: new THREE.Vector2(),
    radioSound: { currentTime: 12 }, pauseRadio() {}, resumeSceneMedia() { this.roomAudioEntries = (this.roomAudioEntries || 0) + 1; },
    impactAudio: { quiet() {} }, hideRadioStar() {}, resetCeilingDrops() {}, stopFiring() {},
    look() {}, emit() {}, beginToolDrop() {}, scheduleDeskItems() {},
  });
  instance.setJobFilter('Production'); instance.hoveredStar = instance.stars[1]; advance(instance, 1 / 60);
  assert.equal(instance.stars[1].hover, 1, 'Reduced-motion hover should apply immediately');
  instance.reset();
  assert.equal(instance.radioSound.currentTime, 0);
  assert.equal(instance.roomAudioEntries, 1, 'Returning from opportunities starts the reset room radio');
  assert.equal(instance.jobLayout, 'free'); assert.equal(instance.host.dataset.jobsGrid, 'false');
  assert.equal(instance.jobFilter, null); assert.equal(instance.hoveredStar, null);
  instance.stars.forEach(star => {
    assert(star.included && star.reveal === 1 && star.hover === 0 && star.mesh.visible && star.glow.visible);
    assert(star.mesh.material.color.equals(star.baseColor) && star.glow.material.opacity === STAR_GLOW.opacity);
    assert(star.mesh.position.equals(star.origin) && star.home.equals(star.origin));
    assert.equal(star.mesh.scale.x, 1.8); assert.equal(star.mesh.renderOrder, 0);
    assert(star.mesh.material.depthTest && star.glow.material.depthTest);
  });
  dispose(instance);
  console.log(`Jobs grid/filter/hover passed: ${cases} count/viewport layouts, centred rows, motion convergence, sparse filter compaction/All restoration, hidden hit exclusion, filtered drag release, repeated hover/focus, resize, reduced motion and reset; ${Math.round(performance.now() - started)}ms.`);
} finally {
  if (previousDocument === undefined) delete globalThis.document;
  else globalThis.document = previousDocument;
  geometry.dispose(); material.dispose();
  await fs.rm(temporary, { recursive: true, force: true });
}
