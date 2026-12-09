import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';

// Run the production mixer against an audio clock we can step without speakers or a browser.
let now = 0;
const sources = [];
const node = props => ({ ...props, connect(target) { this.target = target; }, disconnect() {} });
const param = () => ({
  value: 1, ramps: [],
  cancelScheduledValues() {}, setValueAtTime(value) { this.value = value; }, setTargetAtTime() {},
  linearRampToValueAtTime(value, at) { this.ramps.push({ value, at }); },
});
class AudioContext {
  state = 'running'; sampleRate = 48000;
  get currentTime() { return now; }
  createGain() { return node({ gain: param() }); }
  createBiquadFilter() { return node({ Q: param(), frequency: param() }); }
  createDynamicsCompressor() {
    return node(Object.fromEntries(['threshold', 'knee', 'ratio', 'attack', 'release'].map(key => [key, param()])));
  }
  async decodeAudioData(buffer) { return buffer; }
  createBufferSource() {
    return node({
      playbackRate: param(),
      start(at, offset, duration) {
        this.at = at; this.offset = offset; this.end = at + duration / this.playbackRate.value;
        sources.push(this);
      },
      stop(at) { this.stopped = at; this.end = Math.min(this.end, at); },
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
    window: { AudioContext, clearTimeout() {} }, performance: { now: () => now * 1000 },
    // A constant random number will repeat takes every time unless the mixer avoids its previous take.
    Math: Object.assign(Object.create(Math), { random: () => .11 }),
    fetch: async url => ({ ok: true, arrayBuffer: async () => ({ url }) }),
  });
  modules.set('./' + name, exports);
}
const { OfficeImpactAudio } = modules.get('./office-impact-audio');
const { OFFICE_MATERIAL_CUES: materials } = modules.get('./office-material-cues');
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
