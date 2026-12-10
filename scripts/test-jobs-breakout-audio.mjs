import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';

// Run the production mixer against an audio clock we can step without speakers or a browser.
let now = 0;
const sources = [];
const node = props => ({ ...props, connect(target) { this.target = target; }, disconnect() {} });
const param = () => ({
  value: 1, ramps: [], targets: [],
  cancelScheduledValues() {}, setValueAtTime(value) { this.value = value; },
  setTargetAtTime(value) { this.targets.push(value); },
  linearRampToValueAtTime(value, at) { this.ramps.push({ value, at }); },
});
class AudioContext {
  state = 'running'; sampleRate = 48000;
  get currentTime() { return now; }
  createGain() { return node({ gain: param() }); }
  createStereoPanner() { return node({ pan: param() }); }
  createBiquadFilter() { return node({ Q: param(), frequency: param() }); }
  createDynamicsCompressor() {
    return node(Object.fromEntries(['threshold', 'knee', 'ratio', 'attack', 'release'].map(key => [key, param()])));
  }
  async decodeAudioData(buffer) { return buffer; }
  createBufferSource() {
    return node({
      playbackRate: param(),
      start(at, offset, duration = Infinity) {
        this.at = at; this.offset = offset; this.end = at + duration / this.playbackRate.value;
        sources.push(this);
      },
      stop(at = now) { this.stopped = at; this.end = Math.min(this.end, at); },
    });
  }
}

const modules = new Map();
for (const name of ['office-action-cues', 'office-material-cues', 'office-impact-audio']) {
  const source = await fs.readFile(new URL(`../components/jobs/breakout/${name}.ts`, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } });
  const exports = {};
  vm.runInNewContext(outputText, {
    exports, require: id => modules.get(id), AbortController, AudioContext,
    window: { AudioContext, clearTimeout() {}, setTimeout() {} }, performance: { now: () => now * 1000 },
    // A constant random number will repeat takes every time unless the mixer avoids its previous take.
    Math: Object.assign(Object.create(Math), { random: () => .11 }),
    fetch: async url => ({ ok: true, arrayBuffer: async () => ({ url }) }),
  });
  modules.set('./' + name, exports);
}
const { OfficeImpactAudio } = modules.get('./office-impact-audio');
const { OFFICE_MATERIAL_CUES: materials, CRT_RAT_CUES: rat, PIZZA_CUES: pizza } = modules.get('./office-material-cues');
const { OFFICE_ACTION_CUES: actions } = modules.get('./office-action-cues');
const point = { x: 0, y: 0, z: 0 };
const camera = { position: point, matrixWorld: { elements: [1, 0, 0] } };
const mixer = new OfficeImpactAudio();
mixer.prepare(true);
await new Promise(resolve => setImmediate(resolve));

function advance(time) {
  now = time;
  for (const source of sources) {
    if (source.end > now || source.ended) continue;
    source.ended = true;
    source.onended();
  }
}
const recent = (bank, sample) => sources.filter(s => s.buffer.url.endsWith(bank) && sample.offsets.includes(s.offset));
const land = (...types) => types.forEach(type => mixer.land(type, point, 5, 3, false));

land('wood', 'glass', 'plastic'); mixer.rubble(point, .8); mixer.flush(camera);
advance(.02);
land('metal', 'paper'); mixer.rubble(point, .4); mixer.strike('wood', point, 3, false); mixer.flush(camera);
assert.equal(sources.length, 6, 'Start with ringing debris, both rubble layers and a direct impact');
advance(.081);
mixer.strike('glass', point, 4, true); mixer.action('pistol'); mixer.flush(camera);
const [fracture] = recent('office-impacts.m4a', materials.glass.fracture);
assert(fracture, 'A new fracture must get through when the room has filled its collision voices');
const displaced = sources.find(s => s.stopped !== undefined && s.target === fracture.target);
assert(displaced && displaced.stopped > now && displaced.stopped <= fracture.at,
  'The fracture takes over the channel after the displaced landing fades');
assert(displaced.target.target.gain.ramps.some(ramp => ramp.value === 0 && ramp.at === displaced.stopped),
  'The displaced source fades to zero before stopping');
advance(.321);
land('plaster', 'wood'); mixer.rubble(point, .44); mixer.action('pistol'); mixer.flush(camera);
advance(.561);
land('metal', 'plastic'); mixer.rubble(point, .49); mixer.action('pistol'); mixer.flush(camera);
const reports = recent('office-actions.m4a', actions.pistol);
assert.equal(reports.length, 3, 'All three overlapping reports play at the firing cadence during a collapse');
assert(reports.every(s => s.end > now), 'Lower priority tails cannot steal the reports');
assert(reports.slice(1).every((s, i) => s.offset !== reports[i].offset), 'Adjacent reports must use different performances');
assert(reports[0].at < fracture.at, 'Allow a short separation between the foreground report and its answering fracture');
assert.equal(displaced.ended, true, 'The old onended callback ran while the replacement was playing');
assert(!sources.some(s => s !== fracture && s.target === fracture.target && s.at > fracture.at && s.at < fracture.end),
  'Finishing the displaced tail cannot free a channel that is already playing the fracture');
assert(new Set(sources.map(s => s.target)).size <= 10, 'Playback stays in the bounded voice pool');
for (const { at } of sources) {
  assert(sources.filter(s => s.at <= at && at < s.end).length <= 10, 'Handoffs cannot exceed the audible voice limit');
}
console.log('Office audio passed: collision saturation, soft fracture preemption, three overlapping reports and alternate takes.');

advance(2);
for (const [item, support, contact] of [['plastic', 'wood', 'wood'], ['casing', 'partition', 'partition'], ['paper', 'wood', 'paper']]) {
  mixer.land(item, point, 4, 1, false, support);
  mixer.flush(camera);
  assert(materials[contact].knock.offsets.includes(sources.at(-1).offset), `Dropping ${item} on ${support} uses ${contact} Foley`);
  advance(now + .5);
}
for (const kind of ['reveal', 'teleport']) {
  mixer.rat(kind, point); mixer.rat(kind, point); mixer.flush(camera);
  assert.equal(recent('office-impacts.m4a', rat[kind]).length, 1, `One positional rat ${kind} cue`);
  advance(now + .5);
}

for (const kind of ['pepperoni', 'pepperoni', 'slice']) {
  mixer.food(kind, point); mixer.flush(camera);
  assert(pizza[kind].offsets.includes(sources.at(-1).offset));
  advance(now + .12);
}
const wetHits = recent('office-impacts.m4a', pizza.pepperoni);
assert.notEqual(wetHits[0].offset, wetHits[1].offset, 'Successive toppings get different slaps');
const sliceContacts = recent('office-impacts.m4a', pizza.slice).length;
mixer.land('pizza', point, 4, .2, false, 'wood'); mixer.flush(camera);
assert.equal(recent('office-impacts.m4a', pizza.slice).length, sliceContacts, 'Handoff to the rigid body cannot double-play a slap');
advance(now + .32);
mixer.land('pizza', point, 4, .2, false, 'wood'); mixer.flush(camera);
assert.equal(recent('office-impacts.m4a', pizza.slice).length, sliceContacts + 1);
assert(pizza.slice.offsets.includes(sources.at(-1).offset), 'A loose slice still sounds wet when it lands on a desk');

const beam = modules.get('./office-material-cues').STAR_BEAM_CUE;
const beamStarts = () => sources.filter(s => s.loop && s.offset === beam.offset);
mixer.starBeam(true, point); mixer.starBeam(true, point);
assert.equal(beamStarts().length, 1, 'Holding the beam runs a single continuous electrical loop');
const [loop] = beamStarts();
assert.equal(loop.loopEnd, beam.offset + beam.duration);
assert.equal(loop.loopStart, beam.offset + beam.ignition, 'The ignition plays only on press, outside the loop');
const filter = loop.target.frequency, freeCutoff = filter.value;
mixer.starBeam(true, point, true); mixer.flush(camera);
mixer.starBeam(true, point, true); mixer.flush(camera);
const pan = loop.target.target.target.pan;
assert.deepEqual(pan.targets, [0], 'A stationary arc schedules its stereo position once');
mixer.starBeam(true, { x: .002, y: 0, z: -1 }, true); mixer.flush(camera);
assert.equal(pan.targets.length, 1, 'Tiny hit-point jitter leaves the stereo position stable');
mixer.starBeam(true, { x: -5, y: 0, z: -1 }, true); mixer.flush(camera);
assert.equal(pan.targets.at(-1), -.8, 'Moving the arc left shifts its sound in stereo');
assert.equal(beamStarts().length, 1, 'Contact keeps the same running source');
assert(filter.targets.length === 1 && filter.targets[0] > freeCutoff * 2, 'Contact opens the arc once per transition');
assert.equal(sources.filter(s => !s.loop && s.offset === beam.offset).length, 1, 'Making contact once adds one discharge');
mixer.starBeam(true, point, false);
assert.equal(filter.targets.at(-1), freeCutoff);
mixer.starBeam(false); assert(loop.stopped > now && loop.stopped - now < .14);
mixer.starBeam(true); mixer.quiet();
assert(beamStarts().length === 2 && beamStarts().every(s => s.stopped <= now + .125),
  'Release, rapid repress and room reset wind down every beam voice');
mixer.prepare(true);
mixer.starBeam(true, point);
mixer.prepare(true, true);
assert(beamStarts().at(-1).stopped <= now + .125, 'The beam winds down when the office switches to meadow audio');
mixer.quiet();

advance(5);
const meadow = new OfficeImpactAudio();
meadow.prepare(true, true);
await new Promise(resolve => setImmediate(resolve));
const beforeFlight = sources.length;
const outside = { ...camera, position: { x: 0, y: 2, z: -40 } };
meadow.action('pickup');
meadow.pigeon('flyby', outside.position);
meadow.flush(outside);
advance(5.3);
meadow.pigeon('impact', outside.position);
meadow.flush(outside);
assert.deepEqual(sources.slice(beforeFlight).map(s => [s.buffer.url, s.offset]), [
  ['/audio/breakout-pigeon.m4a', 0], ['/audio/breakout-pigeon.m4a', 3.22],
]);
assert(sources[beforeFlight].stopped <= sources[beforeFlight + 1].at, 'A flying bird stops cooing when hit');
advance(32);
meadow.pigeon('flyby', outside.position);
meadow.flush(outside);
assert.equal(sources.at(-1).offset, 1.61, 'The next pigeon plays a different recorded coo');
assert.equal(meadow.masterLevel, .82, 'Field sounds remain audible away from the office');

// A reset partway through the slowdown must not mute the fresh room a few frames later.
const radioSource = await fs.readFile(new URL('../lib/office-radio.ts', import.meta.url), 'utf8');
const radio = { paused: false, volume: .23, playbackRate: 1, preservesPitch: true, pause() { this.paused = true; } };
let frame, stops = 0;
const radioModule = {};
vm.runInNewContext(ts.transpileModule(radioSource, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
} }).outputText, {
  exports: radioModule, performance: { now: () => 0 },
  requestAnimationFrame(callback) { frame = callback; return 1; }, cancelAnimationFrame() { frame = undefined; },
});
assert.equal(radioModule.DEFAULT_OFFICE_RADIO_TRACK, '/audio/i-want-to-break-free.mp3');
await fs.access(new URL('../public' + radioModule.DEFAULT_OFFICE_RADIO_TRACK, import.meta.url));
for (const interrupt of [false, true]) {
  radio.paused = false;
  const stop = radioModule.windDownOfficeRadio(radio, () => stops++);
  frame(170);
  assert(!radio.paused && !radio.preservesPitch && radio.volume < .18, 'Music falters while the real recording keeps playing');
  frame(650);
  assert(radio.playbackRate < .58, 'The pitch drops audibly before the stop');
  if (interrupt) stop();
  else frame(875);
  assert(radio.paused && radio.playbackRate === 1 && radio.volume === .23 && radio.preservesPitch);
  assert.equal(frame, undefined);
  stop();
}
assert.equal(stops, 2, 'Each break finishes exactly once, including an interrupted break');
