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
const meleePredicate = ast.statements.find(node => ts.isVariableStatement(node) && node.declarationList.declarations.some(d => d.name.getText(ast) === 'isMeleeTool'));
const names = ['start', 'resumeSceneMedia', 'pauseOfficeMedia', 'pauseRadio', 'tuneRadio', 'bindEvents', 'endLookDrag', 'setPaused', 'openJob', 'updatePointer', 'updateVegetationPointer', 'look', 'beginCorpseDrag', 'moveCorpseDrag', 'finishCorpseDrag', 'finishOfficeGrab', 'stopFiring', 'pickupAt', 'interact', 'shoot'];
const members = names.map(name => {
  const member = engine.members.find(node => node.name?.getText(ast) === name);
  assert(member, `Exercise the actual ${name} implementation`);
  return member.getText(ast);
});
const compiled = ts.transpileModule(`${meleePredicate.getText(ast)}\nclass InputHarness { ${members.join('\n')} }`, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext },
}).outputText;
const noop = () => {};

function setup({ officePicking = false } = {}) {
  const listeners = new Map(), captures = new Set(), clicks = [], swings = [], jobs = [], document = { pointerLockElement: null, hidden: false, exitPointerLock: noop };
  class HTMLElement {
    constructor(selector) { this.selector = selector; }
    closest(selectors) { return selectors.split(',').includes(this.selector) ? this : null; }
  }
  const card = new HTMLElement('[data-active-job]'), nav = new HTMLElement('a');
  const window = {}, canvas = {
    style: {}, focus: noop, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 700 }),
    hasPointerCapture: id => captures.has(id), setPointerCapture: id => captures.add(id),
    releasePointerCapture(id) {
      if (captures.delete(id)) dispatch(canvas, 'lostpointercapture', { pointerId: id });
    },
  };
  const weapons = ['pistol', 'hammer', 'phone', 'latte', 'bat'].map(id => ({ id, cooldown: .25, reach: 10 }));
  const Harness = new Function('THREE', 'window', 'document', 'HTMLElement', 'Element', 'WEAPONS', `${compiled}\nreturn InputHarness;`)(THREE, window, document, HTMLElement, HTMLElement, weapons);
  const state = Object.assign(new Harness(), {
    impactAudio: { enabled: false, gestures: 0, cues: [], action(kind) { this.cues.push(kind); }, prepare(gesture) { this.enabled = true; if (gesture) this.gestures++; }, quiet() { this.enabled = false; } },
    equipment: { radioIntact: true, updateRadioWaves: noop }, radioManuallyPaused: false, radioPlaying: false,
    radioSound: { paused: true, plays: 0, play() { this.plays++; this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; } },
    renderer: { domElement: canvas }, host: { style: { setProperty: noop } },
    corpsePointer: null, labelHover: null, stars: [{ included: true, job: { key: 'preview-designer' } }],
    pigeon: { isCorpseDragging: false, pick: null, moves: 0, releases: [], hitCorpse() { return this.pick; }, beginCorpseDrag() { this.isCorpseDragging = true; return true; }, moveCorpseDrag() { this.moves++; }, endCorpseDrag(throwIt) { if (this.isCorpseDragging) this.releases.push(throwIt); this.isCorpseDragging = false; } },
    targetRay: noop, camera: new THREE.PerspectiveCamera(), ray: new THREE.Raycaster(),
    active: true, paused: false, phase: 'landscape', weapon: null, compact: false,
    dragging: false, dragPointer: null, starDrag: null, firingPointer: null, shooting: false,
    dragX: 0, dragY: 0, dragDistance: 0, pointerInside: false,
    pointer: new THREE.Vector2(), vegetationPointer: new THREE.Vector2(), vegetationPointerActive: false, vegetationPointerRevision: 0,
    keys: new Set(), movement: new THREE.Vector2(), yaw: 0, pitch: 0,
    environment: { landscape: { resetInfluence: noop } },
    hammer: { setActive: noop, swing: () => swings.push(true) }, callbacks: { error: noop, job: job => jobs.push(job) },
    beginOfficeGrab: () => false, grabTarget: new THREE.Vector3(), physics: { endGrab: noop }, updateCursor: noop, beginStarDrag: () => false, moveStarDrag: noop, finishStarDrag: noop,
    emit: noop, dropTool: noop, equip: noop, hitHeldTool: () => false,
    listen(target, type, callback) {
      if (!listeners.has(target)) listeners.set(target, new Map());
      const types = listeners.get(target);
      if (!types.has(type)) types.set(type, []);
      types.get(type).push(callback);
    },
  });
  if (!officePicking) state.interact = (pickupOnly = false) => clicks.push({ pickupOnly, pointer: state.pointer.toArray() });
  function dispatch(target, type, fields = {}) {
    const event = { type, target: canvas, pointerType: 'mouse', pointerId: 1, button: 0, buttons: 1,
      clientX: 500, clientY: 350, movementX: 0, movementY: 0, isPrimary: true, preventDefault: noop, ...fields };
    for (const callback of listeners.get(target)?.get(type) ?? []) callback(event);
  }
  state.bindEvents();
  const rightDown = () => { dispatch(canvas, 'pointerdown', { button: 2, buttons: 2 }); dispatch(canvas, 'mousedown', { button: 2, buttons: 2 }); };
  const leftClick = fields => {
    dispatch(canvas, 'pointerdown', fields); dispatch(canvas, 'mousedown', fields);
    dispatch(window, 'pointerup', { buttons: 0, ...fields });
  };
  return { state, canvas, window, document, captures, clicks, swings, jobs, card, nav, dispatch, rightDown, leftClick };
}

for (const pointerType of ['mouse', 'touch']) {
  const endings = ['pointerup', 'pointercancel', 'lostpointercapture', 'blur'];
  if (pointerType === 'mouse') endings.push('pointermove');
  for (const ending of endings) {
    const h = setup(), { state } = h;
    Object.assign(state, { weapon: 'star', phase: 'office', pickup: { active: false } });
    const audio = [];
    state.impactAudio.starBeam = on => audio.push(on);
    state.starBeam = { active: false, stop() { this.active = false; } };
    h.dispatch(h.canvas, 'pointerdown', { pointerType, pointerId: 9 });
    assert(state.shooting && h.captures.has(9), 'Holding the star captures either input');
    h.dispatch(h.window, 'pointermove', { pointerType, pointerId: 9, clientX: 790, clientY: 170 });
    assert(state.pointer.x > .5 && state.pointer.y > .4, 'The beam follows a sustained drag');
    state.starBeam.active = true;
    h.dispatch(ending === 'lostpointercapture' ? h.canvas : h.window, ending, { pointerType, pointerId: 9, buttons: 0 });
    assert(!state.shooting && !state.starBeam.active && state.firingPointer === null && !h.captures.has(9));
    assert.deepEqual(audio, [false], 'Interruption immediately silences the beam');
  }
}

// The same click that exchanges tools must never use either of them.
const deskTools = ['pistol', 'hammer', 'phone', 'latte', 'bat'];
for (const pointerType of ['mouse', 'touch']) {
  const { state, leftClick } = setup({ officePicking: true });
  state.phase = 'office';
  state.drawerMode = pointerType === 'touch';
  state.equipment.isRadio = () => false;
  state.pickup = { active: false };
  const object = new THREE.Object3D();
  const hit = { object, distance: 4 };
  state.pickOfficeItem = () => hit;
  state.equip = id => { state.weapon = id; };
  let uses = 0;
  state.shoot = () => { uses++; };
  for (const held of deskTools) {
    for (const next of deskTools.filter(id => id !== held)) {
      state.weapon = held;
      object.userData.weapon = next;
      leftClick({ pointerType });
      assert.equal(state.weapon, next, `${pointerType}: ${held} to ${next}`);
      assert.equal(uses, 0);
      assert.equal(state.shooting, false);
    }
  }
  state.weapon = 'phone';
  object.userData.weapon = 'latte';
  hit.distance = 9;
  leftClick({ pointerType });
  assert.equal(state.weapon, 'phone', 'Distant props stay out of reach');
  assert.equal(uses, 1, 'A click away from a reachable pickup still uses the held tool');
  state.drawerMode = true;
  hit.distance = 2;
  leftClick({ pointerType });
  assert.equal(state.weapon, 'latte', 'A direct tap swaps the held tool even when the drawer is available');
  state.weapon = null;
  leftClick({ pointerType });
  assert.equal(state.weapon, 'latte', 'An empty hand can pick up the tool directly too');
  assert.equal(uses, 1, 'Picking up or swapping a tool must not also activate it');
}

// A touch owns the action until release, without swivelling the room.
for (const weapon of [...deskTools, 'pizza', 'star']) {
  for (const ending of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    const { state, dispatch, canvas, window, captures, clicks } = setup();
    Object.assign(state, { phase: 'office', drawerMode: true, weapon });
    const touch = { pointerType: 'touch', pointerId: 7 };
    dispatch(canvas, 'pointerdown', touch);
    assert(state.shooting && captures.has(7) && !state.dragging, weapon);
    assert.equal(clicks.length, 1, 'A touch acts on press');
    dispatch(window, 'pointermove', { ...touch, clientX: 750, clientY: 175 });
    assert.deepEqual(state.pointer.toArray(), [.5, .5]);
    assert.deepEqual([state.yaw, state.pitch], [0, 0]);
    assert(state.shooting);
    dispatch(ending === 'lostpointercapture' ? canvas : window, ending, { ...touch, buttons: 0 });
    assert(!state.shooting && state.firingPointer === null && !captures.has(7));
    assert.equal(clicks.length, 1, 'Release does not repeat the initial action');
  }
}

// Only a completed tap on the held model drops it.
{
  const { state, leftClick, dispatch, canvas, window, clicks } = setup();
  let drops = 0;
  Object.assign(state, { phase: 'office', weapon: 'hammer', drawerMode: true,
    hitHeldTool: () => true, dropTool: () => { drops++; } });
  const touch = { pointerType: 'touch', pointerId: 7 };
  dispatch(canvas, 'pointerdown', touch);
  dispatch(window, 'pointermove', { ...touch, clientX: 545 });
  dispatch(window, 'pointerup', touch);
  assert.deepEqual([state.yaw, state.pitch], [0, 0]);
  dispatch(canvas, 'pointerdown', touch);
  dispatch(window, 'pointercancel', touch);
  assert.equal(drops, 0);
  leftClick(touch);
  assert.equal(drops, 1);
  assert.equal(clicks.length, 0);
  state.weapon = null;
  dispatch(canvas, 'pointerdown', touch);
  dispatch(window, 'pointermove', { ...touch, clientX: 650, clientY: 180 });
  dispatch(window, 'pointerup', touch);
  assert.deepEqual([state.yaw, state.pitch], [0, 0], 'An empty-handed swipe keeps the room still');
  assert.equal(clicks.length, 0);
}

// Ordinary desktop clicks generate pointerdown followed by mousedown. They
// must interact once, while a second mouse button only generates mousedown.
{
  const h = setup(); h.leftClick({ clientX: 740, clientY: 210 });
  assert.equal(h.clicks.length, 1, 'A normal desktop click must fire exactly once');
  assert.deepEqual(h.clicks[0].pointer, [.48, .4], 'Use the current click position');
}
{
  const h = setup(); h.rightDown(); assert(h.state.dragging && h.captures.has(1));
  h.dispatch(h.window, 'pointermove', { button: -1, buttons: 2, clientX: 545, clientY: 365 });
  assert(h.state.yaw < 0 && h.state.pitch < 0, 'Right-drag still turns the view');
  const oldYaw = h.state.yaw;
  // Pointer Events dispatch pointermove, not another pointerdown, for this chord.
  h.dispatch(h.window, 'pointermove', { button: 0, buttons: 3, clientX: 600, clientY: 300 });
  h.dispatch(h.canvas, 'mousedown', { button: 0, buttons: 3, clientX: 600, clientY: 300 });
  assert.equal(h.clicks.length, 1, 'Left press while right is held must interact once');
  assert.deepEqual(h.clicks[0].pointer, [600 / 1000 * 2 - 1, 1 - 300 / 700 * 2]);
  assert(h.state.yaw <= oldYaw, 'The preceding drag movement remains applied');
  h.dispatch(h.window, 'pointerup', { button: 2, buttons: 0 });
  h.leftClick(); assert.equal(h.clicks.length, 2, 'A later normal click still works');
}

for (const interruption of ['lostpointercapture', 'pointercancel', 'blur', 'hidden', 'pause', 'buttons-up', 'fresh-primary']) {
  const h = setup(); h.rightDown(); assert(h.state.dragging);
  if (interruption === 'lostpointercapture') { h.captures.delete(1); h.dispatch(h.canvas, interruption); }
  if (interruption === 'pointercancel') h.dispatch(h.window, interruption, { buttons: 0 });
  if (interruption === 'blur') h.dispatch(h.window, interruption);
  if (interruption === 'hidden') { h.document.hidden = true; h.dispatch(h.document, 'visibilitychange'); h.document.hidden = false; }
  if (interruption === 'pause') { h.state.setPaused(true); h.state.setPaused(false); }
  if (interruption === 'buttons-up') h.dispatch(h.window, 'pointermove', { buttons: 0, clientX: 590, clientY: 270 });
  // A lost release without any other event must also recover at the next press.
  if (interruption !== 'fresh-primary') {
    assert.equal(h.state.dragging, false, `${interruption} must clear look dragging`);
    assert.equal(h.state.dragPointer, null, `${interruption} must clear the captured pointer ID`);
  }
  h.leftClick({ clientX: 590, clientY: 270 });
  assert.equal(h.clicks.length, 1, `${interruption} must not strand the next pigeon click`);
  assert.equal(h.state.dragging, false); assert.equal(h.state.dragPointer, null);
}

{
  const h = setup();
  h.dispatch(h.canvas, 'pointerdown', { pointerType: 'touch', pointerId: 7 });
  assert.equal(h.clicks.length, 0, 'Touch waits until tap release to separate a swipe');
  h.dispatch(h.window, 'pointerup', { pointerType: 'touch', pointerId: 7, buttons: 0 });
  h.dispatch(h.canvas, 'mousedown', { sourceCapabilities: { firesTouchEvents: true } });
  assert.equal(h.clicks.length, 1, 'Touch tap and compatibility mouse events must not double-fire');
  assert.equal(h.state.dragging, false); assert.equal(h.state.dragPointer, null);
  h.dispatch(h.canvas, 'pointerdown', { pointerType: 'touch', pointerId: 8 });
  h.dispatch(h.window, 'pointermove', { pointerType: 'touch', pointerId: 8, clientX: 560, clientY: 380 });
  h.dispatch(h.window, 'pointerup', { pointerType: 'touch', pointerId: 8, buttons: 0, clientX: 560, clientY: 380 });
  assert.equal(h.clicks.length, 1, 'A real touch swipe must remain a look gesture');
  assert(h.state.yaw < 0 && h.state.pitch < 0);
}

{
  const h = setup(); h.rightDown(); h.state.keys.add('KeyW'); h.state.movement.set(1, 1);
  const job = { key: 'preview-designer' }; h.state.openJob(job);
  assert.deepEqual(h.jobs, [job]); assert(!h.state.paused, 'Opening a job must leave the scene clock running');
  assert(!h.state.dragging && h.captures.size === 0, 'Opening a card releases the look gesture');
  assert.equal(h.state.keys.size, 0); assert.equal(h.state.movement.length(), 0, 'No held movement may leak into reading a card');
  h.state.pointer.set(.4, .3);
  h.dispatch(h.canvas, 'pointerleave', { relatedTarget: h.card });
  assert.deepEqual(h.state.pointer.toArray(), [.4, .3], 'Entering the card must not snap the camera to centre');
  h.dispatch(h.window, 'pointermove', { target: h.card, clientX: 650, clientY: 280, buttons: 0 });
  assert(Math.abs(h.state.pointer.x - .3) < 1e-9 && Math.abs(h.state.pointer.y - .2) < 1e-9, 'Desktop camera follows the mouse over job text');
  assert(!h.state.vegetationPointerActive, 'Card interaction must not brush grass through the text');
  const aim = h.state.pointer.clone();
  h.dispatch(h.window, 'pointermove', { target: h.card, pointerType: 'touch', clientX: 700, clientY: 400 });
  assert(h.state.pointer.equals(aim), 'Touch scrolling the card must not pan the scene');
  h.dispatch(h.window, 'keydown', { target: h.card, code: 'ArrowDown' });
  assert.equal(h.state.keys.size, 0, 'Reading the card with arrow keys must not walk the player');
  h.dispatch(h.canvas, 'pointerleave', { relatedTarget: h.nav });
  assert.equal(h.state.pointer.length(), 0, 'Leaving the scene for navigation still releases camera parallax');
  h.state.setPaused(true); h.state.openJob(job);
  assert.equal(h.jobs.length, 1, 'A full-page modal must block opening jobs underneath');
  h.dispatch(h.window, 'pointermove', { target: h.card, clientX: 750, clientY: 210 });
  assert.equal(h.state.pointer.length(), 0, 'Full-page modals still pause scene input');
}

console.log('Breakout input passed: interrupted look recovery, mouse chords, single desktop/touch activation, live job-card camera tracking, isolated card scrolling and full-modal pause.');

// A corpse grip owns its pointer: touch must drag the bird, not rotate the
// camera or accidentally open a role. Interruptions always release the grip.
for (const pointerType of ['mouse', 'touch']) for (const ending of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur', 'visibilitychange', 'pause']) {
  const h = setup(); h.state.pigeon.pick = 1;
  const fields = { pointerType, pointerId: 9, clientX: 300, clientY: 450 };
  h.dispatch(h.canvas, 'pointerdown', fields);
  assert.equal(h.state.corpsePointer, 9); assert(h.state.pigeon.isCorpseDragging && h.captures.has(9));
  h.dispatch(h.window, 'pointermove', { ...fields, clientX: 370, clientY: 410 });
  assert.equal(h.state.pigeon.moves, 1); assert.equal(h.state.yaw, 0);
  assert(!h.state.vegetationPointerActive && h.clicks.length === 0);
  if (ending === 'pause') h.state.setPaused(true);
  else if (ending === 'blur') h.dispatch(h.window, ending, fields);
  else if (ending === 'visibilitychange') { h.document.hidden = true; h.dispatch(h.document, ending, fields); }
  else h.dispatch(ending === 'lostpointercapture' ? h.canvas : h.window, ending, { ...fields, buttons: 0, clientX: 370, clientY: 410 });
  assert(!h.state.pigeon.isCorpseDragging && h.state.corpsePointer === null);
  assert.equal(h.captures.size, 0);
  assert.deepEqual(h.state.pigeon.releases, [ending === 'pointerup']);
}
console.log('Corpse input passed: mouse/touch grips, move ownership, release, cancel, lost capture, blur, visibility and pause.');

{
  const h = setup(), { state } = h;
  state.start();
  assert(!state.radioSound.paused, 'The station starts on the first office frame without a click');
  h.leftClick();
  assert.equal(state.radioSound.plays, 1, 'Gestures after arrival do not restart the recording');
  state.setPaused(true);
  assert(state.radioSound.paused);
  state.setPaused(false);
  assert(!state.radioSound.paused, 'Returning to the office resumes its radio');
  h.dispatch(state.radioSound, 'playing');
  assert(state.radioPlaying, 'Only confirmed playback enables the speaker waves');
  h.dispatch(state.radioSound, 'waiting');
  assert(!state.radioPlaying, 'Buffering hides the waves');
  state.equipment.radioIntact = false; state.pauseRadio(); h.leftClick();
  assert(state.radioSound.paused && !state.radioPlaying, 'A broken radio cannot restart on the next click');
}
{
  const h = setup(), { state } = h;
  state.radioSound.currentTime = 0;
  state.start(); state.tuneRadio();
  assert(state.radioSound.paused, 'Clicking the stereo stops it even at playback time zero');
  h.leftClick(); state.setPaused(true); state.setPaused(false);
  assert(state.radioSound.paused, 'Other gestures and closing a modal must respect the power switch');
  assert(state.impactAudio.enabled && state.impactAudio.gestures > 0, 'Turning off the radio leaves room collisions audible');
  state.tuneRadio();
  assert(!state.radioSound.paused, 'A second tap resumes the recording');
}
{
  const h = setup(), { state } = h;
  const play = state.radioSound.play;
  state.radioSound.play = () => Promise.reject(new DOMException('Gesture required', 'NotAllowedError'));
  state.start();
  state.radioSound.play = play;
  h.dispatch(h.canvas, 'pointerdown', { pointerType: 'touch', pointerId: 21 });
  assert(state.radioSound.paused, 'Touch playback must wait for the activating release');
  h.dispatch(h.window, 'pointerup', { pointerType: 'touch', pointerId: 21, buttons: 0 });
  assert(!state.radioSound.paused);
  assert.equal(state.impactAudio.gestures, 1, 'Touch release unlocks the destruction mix');
  h.dispatch(h.window, 'blur'); assert(!state.impactAudio.enabled);
  h.dispatch(h.window, 'focus'); assert(state.impactAudio.enabled);
  state.pauseOfficeMedia(true); assert(state.impactAudio.enabled, 'The breach keeps playing impacts as room media stops');
  state.setPaused(true); assert(!state.impactAudio.enabled, 'Page overlays silence impacts');
}
{
  const h = setup(), { state } = h;
  state.phase = 'office';
  const grip = { pointerId: 8, x: 500, y: 350, distance: 5, carryDistance: 4, moved: false };
  state.officeGrab = grip;
  h.dispatch(h.window, 'pointermove', { pointerType: 'touch', pointerId: 8, clientX: 502, clientY: 351 });
  assert(!grip.moved, 'Touch jitter must not pull heavy furniture toward the camera');
  assert.deepEqual(state.impactAudio.cues, []);
  h.dispatch(h.window, 'pointermove', { pointerType: 'touch', pointerId: 8, clientX: 516, clientY: 354 });
  assert(grip.moved, 'An intentional drag engages the carry motion');
  h.dispatch(h.window, 'pointermove', { pointerType: 'touch', pointerId: 8, clientX: 520, clientY: 355 });
  assert.deepEqual(state.impactAudio.cues, ['pickup'], 'A continuous drag has a single grip sound');
  state.physics.grabbedOnSupport = true;
  h.dispatch(h.window, 'pointerup', { pointerType: 'touch', pointerId: 8, buttons: 0 });
  state.officeGrab = grip; state.physics.grabbedOnSupport = false;
  h.dispatch(h.window, 'pointerup', { pointerType: 'touch', pointerId: 8, buttons: 0 });
  state.officeGrab = grip;
  h.dispatch(h.window, 'pointercancel', { pointerType: 'touch', pointerId: 8, buttons: 0 });
  assert.deepEqual(state.impactAudio.cues, ['pickup', 'setdown', 'release'], 'Supported, airborne and cancelled releases sound differently');
}
{
  const { state } = setup();
  Object.assign(state, {
    phase: 'office', time: 1, lastShot: 0, pickup: { active: true }, weapon: 'pistol',
    weaponRay: new THREE.Raycaster(), weaponCamera: state.camera, held: new THREE.Object3D(),
    phoneMemes: { launch: noop }, heldToolWorldPose: () => new THREE.Matrix4(),
    latteTool: { root: new THREE.Group() }, latteEffects: { launch: () => null },
    tracer: noop, clearHeldTool: noop,
  });
  state.physics.projectileHit = () => null;
  state.shoot(); assert.deepEqual(state.impactAudio.cues, [], 'No shot sound while a tool is still being picked up');
  state.pickup.active = false; state.shoot(); state.shoot();
  assert.deepEqual(state.impactAudio.cues, ['pistol'], 'One audible report for one approved shot, even when it misses');
  state.weapon = 'phone'; state.time++; state.shoot();
  state.weapon = 'latte';
  for (const shot of ['ice', 'straw', 'cup', null]) {
    state.latteEffects.launch = () => shot;
    state.time++; state.shoot();
  }
  assert.deepEqual(state.impactAudio.cues, ['pistol', 'phone', 'ice', 'straw', 'cup']);
}
