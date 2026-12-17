import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import * as THREE from 'three';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = await fs.readFile(path.join(root, 'components/jobs/breakout/engine.ts'), 'utf8');
const ast = ts.createSourceFile('engine.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
const engine = ast.statements.find(node => ts.isClassDeclaration(node) && node.name.text === 'BreakoutEngine');
const member = name => engine.members.find(node => node.name?.getText(ast) === name);
const animate = member('animate').initializer.body;
const cameraBlock = animate.statements.find(node => ts.isIfStatement(node) && node.expression.getText(ast) === 'this.phase === "escaping" && this.escapePath');
assert(cameraBlock, 'The real escape/arrival camera update must be exercised');
// Execute the actual camera branch and escape/movement/reset methods without a WebGL
// renderer. This checks their handoff instead of duplicating the easing logic.
const terrainHeight = () => .2, starZ = -19, arrivalZ = -10.5, eyeHeight = 1.9;
const compile = body => new Function('THREE', 'terrainHeight', 'LANDSCAPE_STAR_Z', 'LANDSCAPE_ARRIVAL_Z', 'LANDSCAPE_EYE_HEIGHT', 'document', 'dt', body);
const cameraStep = compile(cameraBlock.getText(ast));
const movementStep = compile(member('updateMovement').body.statements.map(node => node.getText(ast)).join('\n'));
const reset = compile(member('reset').initializer.body.statements.map(node => node.getText(ast)).join('\n'));
const escape = compile(member('escape').initializer.body.statements.map(node => node.getText(ast)).join('\n'));
const documentStub = { pointerLockElement: null };
const run = (method, state, dt) => method.call(state, THREE, terrainHeight, starZ, arrivalZ, eyeHeight, documentStub, dt);
const noop = () => {};

// Exercise resolution changes without changing the camera or the CSS touch coordinates.
{
  const size = new Function('width', 'height', 'devicePixelRatio', member('sizeDrawingBuffer').body.getText(ast));
  const sample = new Function('dt', member('updateRoomResolution').body.getText(ast));
  const allocations = [];
  const state = {
    compact: true, phase: 'office', lowRoomResolution: false, usingRoomResolution: false,
    roomSampleSeconds: 0, roomSampleFrames: 0, host: { clientWidth: 390, clientHeight: 750 },
    renderer: { setDrawingBufferSize: (w, h, ratio) => allocations.push([w, h, ratio]) },
    sizeDrawingBuffer(w, h) { size.call(this, w, h, 3); },
  };
  const frames = (count, hz) => { for (let i = 0; i < count; i++) sample.call(state, 1 / hz); };
  frames(120, 30);
  const room = allocations.at(-1)[2];
  assert.equal(allocations.length, 1, 'A steady 30 Hz phone keeps the original resolution');
  frames(60, 18);
  assert(allocations.at(-1)[2] < room && allocations.length === 2, 'Sustained slow frames lower only the drawing resolution');
  frames(12, 60);
  assert.equal(allocations.length, 2, 'A short fast burst should not reallocate the canvas');
  frames(1100, 60);
  assert.deepEqual(allocations.at(-1), [390, 750, room], 'A sustained recovery restores detail with the same touch coordinates');
  state.phase = 'landscape'; frames(1, 60);
  assert(allocations.at(-1)[2] > room, 'The noticeboard returns to its original sharper resolution');
  frames(180, 18);
  assert.equal(allocations.length, 4, 'Room sampling cannot downsample the board');
  state.phase = 'office'; frames(1, 60);
  assert.deepEqual(allocations.at(-1), [390, 750, room], 'Resetting the room restores its own budget');
}

const makeState = (compact, reducedMotion) => ({
  compact, reducedMotion, camera: new THREE.PerspectiveCamera(62, 1.5, .06, 450),
  player: new THREE.Vector3(), parallax: new THREE.Vector2(), pointer: new THREE.Vector2(),
  movement: new THREE.Vector2(), keys: new Set(), held: new THREE.Group(),
  autoDemolition: null, starDrag: null, dragging: false, yaw: 0, pitch: -.2,
  phase: 'office', time: 0, landscapeArrival: -1, escapeStart: 0,
  escapePath: null, escapeQuaternion: new THREE.Quaternion(), stars: [], tools: [], effects: [],
  equipment: { reset: noop }, radioSound: { currentTime: 0 }, resumeSceneMedia: noop, pauseOfficeMedia: noop, pauseRadio: noop,
  impactAudio: { quiet: noop, starBeam(on) { this.sounding = on; } }, hideRadioStar: noop, resetCeilingDrops: noop,
  stopFiring: new Function(member('stopFiring').initializer.body.getText(ast)),
  starBeam: { active: false, pulses: 0, stop() { this.active = false; }, reset() { this.pulses = 0; } },
  physics: { reset: noop, openExit: noop, clearWallDebris: noop, blockedAt: () => false },
  environment: { landscape: { resetInfluence: noop }, ceiling: new THREE.Group() }, host: { dataset: {} },
  hammer: { setActive: noop, reset: noop }, pickup: { cancel: noop }, renderer: { domElement: { focus: noop } },
  pigeon: { isCorpseDragging: false, resetContacts: noop }, refreshJobLayout: noop, finishCorpseDrag: noop,
  latte: { reset() {} }, latteEffects: { reset() {} }, returningTools: new Map(), finishOfficeGrab: noop, phoneMemes: { clear: noop }, finishStarDrag: noop, endLookDrag: noop, resetToolPositions: noop, syncEffects: noop, emit: noop, beginToolDrop: noop, scheduleDeskItems: noop,
  look() { this.pointer.set(0, 0); },
});
let maximumFirstStep = 0, maximumFirstTurn = 0;
for (const fps of [30, 60, 120]) for (const [compact, reducedMotion] of [[false, false], [true, false], [false, true]]) for (const movingPointer of [false, true]) {
  const state = makeState(compact, reducedMotion), dt = 1 / fps;
  state.camera.rotation.order = 'YXZ';
  for (let replay = 0; replay < 2; replay++) {
    state.parallax.set(.9, -.75);
    state.landscapeArrival = 123;
    state.shooting = state.starBeam.active = state.impactAudio.sounding = true;
    state.starBeam.pulses = 5;
    run(reset, state, dt);
    assert(!state.shooting && !state.starBeam.active && !state.impactAudio.sounding && state.starBeam.pulses === 0,
      'Resetting during a held discharge must clear beam visuals, counters and sound');
    assert.equal(state.landscapeArrival, -1, 'Reset must remove the previous arrival timer');
    assert(state.parallax.lengthSq() === 0 && state.phase === 'office', 'Reset must clear the old camera offset');
    // Start an escape with an offset from the other side of the office. Both
    // a stationary pointer and changes during travel must be retained.
    state.parallax.set(replay ? -.9 : .9, replay ? .75 : -.75);
    state.camera.position.copy(state.player).add(new THREE.Vector3(state.parallax.x * .1, state.parallax.y * .035, 0));
    state.camera.rotation.set(-.2 + state.parallax.y * .045, -state.parallax.x * .065, 0);
    const destination = new THREE.Vector3(0, terrainHeight() + eyeHeight, arrivalZ);
    state.pointer.set(movingPointer ? -.8 : .83, movingPointer ? .65 : -.71);
    const pointerAtEscape = state.pointer.clone(), positionAtEscape = state.camera.position.clone(), rotationAtEscape = state.camera.quaternion.clone();
    run(escape, state, dt);
    assert.equal(state.phase, 'escaping');
    assert(state.pointer.equals(pointerAtEscape), 'Starting escape must retain the pointer even if no more pointer events arrive');
    assert(state.camera.position.equals(positionAtEscape) && state.camera.quaternion.angleTo(rotationAtEscape) < 1e-7, 'Starting escape must preserve the current camera pose');
    const duration = reducedMotion ? 1.2 : 2.65;
    while (state.phase === 'escaping') {
      state.time += dt;
      const progress = (state.time - state.escapeStart) / duration;
      if (movingPointer && progress >= .65) state.pointer.set(.83, -.71);
      run(cameraStep, state, dt);
    }
    const arrival = state.camera.position.clone(), rotation = state.camera.quaternion.clone();
    assert(arrival.distanceTo(destination) < 1e-10, 'Arrival must keep the exact escape endpoint');
    assert(state.parallax.lengthSq() === 0, 'No stale office parallax may survive arrival');
    assert.deepEqual(state.pointer.toArray(), [.83, -.71], 'Arrival must retain the latest pointer from travel');
    const expectedRotation = new THREE.PerspectiveCamera();
    expectedRotation.position.copy(destination); expectedRotation.lookAt(0, terrainHeight() + 2.8, starZ);
    assert(rotation.angleTo(expectedRotation.quaternion) < 1e-7, 'Arrival must retain the final travel orientation');
    let first = true, previousPosition = arrival.clone();
    for (let elapsed = 0; elapsed < 2; elapsed += dt) {
      state.time += dt; run(movementStep, state, dt); run(cameraStep, state, dt);
      const distance = state.camera.position.distanceTo(previousPosition);
      assert(distance < .006, 'Outdoor mouse following must ease without a sudden translation');
      if (first) {
        const turn = state.camera.quaternion.angleTo(rotation);
        maximumFirstStep = Math.max(maximumFirstStep, distance); maximumFirstTurn = Math.max(maximumFirstTurn, turn);
        assert(distance < .0003 && turn < .0003, 'The first outdoor frame must not jump to the old or current mouse offset');
        first = false;
      }
      if (compact || reducedMotion) {
        assert(state.camera.position.distanceTo(arrival) < 1e-10 && state.camera.quaternion.angleTo(rotation) < 1e-7, 'Compact and reduced-motion modes must not introduce mouse parallax');
      }
      previousPosition.copy(state.camera.position);
    }
    if (!compact && !reducedMotion) {
      assert(Math.abs(state.camera.position.x - .083) < .0002, 'Mouse movement during travel must become the final outdoor look');
      assert(Math.abs(state.camera.position.y - arrival.y + .71 * .035) < .0002);
    }
  }
}
console.log(`Camera arrival passed: 30/60/120fps, actual escape with stationary/changing pointers, opposite office offsets, compact/reduced motion and reset/replay. First-frame displacement ${(maximumFirstStep * 1000).toFixed(3)}mm; turn ${(maximumFirstTurn * 180 / Math.PI).toFixed(4)} degrees.`);

for (const fps of [30, 60, 120]) for (const reduced of [true, false]) {
  const dt = 1 / fps, state = makeState(false, reduced);
  run(reset, state, dt);
  const center = new THREE.Vector3(0, 2.5, -20.25);
  const reader = center.clone().add(new THREE.Vector3(.14, .18, 2.2));
  state.escapeToBoard = true;
  state.board = { center, cameraPosition: out => out.copy(reader) };
  state.cameraOrientation = new THREE.Quaternion();
  const arrivals = [];
  state.emit = () => arrivals.push([state.phase, !!state.boardOpen]);
  run(escape, state, dt);
  let crossedField = false;
  while (state.phase === 'escaping') {
    const z = state.camera.position.z;
    state.time += dt;
    run(cameraStep, state, dt);
    if (z >= arrivalZ && state.camera.position.z < arrivalZ) {
      crossedField = true;
      assert((z - state.camera.position.z) / dt > 2, 'Pass the old field stop at travelling speed');
    }
  }
  assert(crossedField && state.boardOpen);
  assert.deepEqual(arrivals, [['escaping', false], ['landscape', true]], 'The readable board is the only destination');
  assert(state.camera.position.distanceTo(reader) < 1e-9);
  assert(state.camera.quaternion.angleTo(new THREE.Quaternion()) < 1e-7, 'Arrive exactly at the live reader orientation');
}
console.log('Direct noticeboard arrival passed with normal and reduced motion at 30/60/120 Hz.');

const deskSource = await fs.readFile(path.join(root, 'components/jobs/breakout/matrix-desk-model.ts'), 'utf8');
const deskAst = ts.createSourceFile('desk.ts', deskSource, ts.ScriptTarget.Latest, true);
const deskClass = deskAst.statements.find(node => ts.isClassDeclaration(node) && node.name.text === 'MatrixDeskModel');
const entry = deskClass.members.find(node => node.name?.getText(deskAst) === 'entryCamera');
const pull = new Function('THREE', 'progress', 'player', entry.body.statements.map(node => node.getText(deskAst)).join('\n'));
for (const [aspect, frame] of [
  [1.6, { left: 0, top: 0, width: 1, height: 1 }],
  [.46, { left: 0, top: -.17, width: 1, height: 1 }],
  [1.25, { left: .035, top: .12, width: .93, height: .82 }],
]) {
  const root = new THREE.Group(), city = new THREE.Group();
  root.position.set(-1.6, 1.44, -1.61); city.scale.setScalar(.005); root.add(city);
  const street = new THREE.PerspectiveCamera(54, aspect * frame.width / frame.height, .1, 500);
  street.position.set(.1, 7, 66); street.rotation.x = .08; street.updateMatrixWorld();
  const room = new THREE.PerspectiveCamera(62, aspect, .06, 450);
  room.position.set(0, 2.85, 2.6); room.rotation.x = -.2; room.updateMatrixWorld();
  const state = { loaded: true, root, city, camera: new THREE.PerspectiveCamera(),
    start: street.position.clone(), startRotation: street.quaternion.clone(), startFov: street.fov,
    sourceFrame: frame, scenery: [], releaseScenery: noop };
  const cameraAt = progress => pull.call(state, THREE, progress, room);
  const start = cameraAt(0);
  for (const point of [new THREE.Vector3(0, 5, 0), new THREE.Vector3(-7, 14, -3)]) {
    const old = point.clone().project(street), current = city.localToWorld(point).project(start);
    assert(Math.abs(current.x - (old.x * frame.width + 2 * frame.left + frame.width - 1)) < 1e-8);
    assert(Math.abs(current.y - (old.y * frame.height + 1 - 2 * frame.top - frame.height)) < 1e-8);
  }
  let remaining = start.position.distanceTo(room.position), fov = start.fov;
  for (let i = 1; i <= 120; i++) {
    const camera = cameraAt(i / 120), distance = camera.position.distanceTo(room.position);
    assert(distance < remaining, 'The pullback must advance through the miniature without a second start');
    assert(camera.fov >= fov, 'The lens must not zoom back in during the move');
    remaining = distance; fov = camera.fov;
  }
  assert.equal(cameraAt(1), room);
}
console.log('Matrix entry passed for full and partly scrolled views, with uninterrupted travel to the live room camera.');
