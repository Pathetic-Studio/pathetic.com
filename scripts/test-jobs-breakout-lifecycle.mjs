import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = await fs.readFile(path.join(root, 'components/jobs/breakout/engine.ts'), 'utf8');
const ast = ts.createSourceFile('engine.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
const engine = ast.statements.find(node => ts.isClassDeclaration(node) && node.name.text === 'BreakoutEngine');
const get = name => engine.members.find(node => node.name?.getText(ast) === name);
const compileBody = get('compileScene').initializer.body.getText(ast);
const disposeBody = ts.transpileModule(`function dispose() ${get('dispose').body.getText(ast)}`, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
const compile = new Function('scene', 'camera', 'target', compileBody);
const dispose = new Function('cancelAnimationFrame', 'document', `${disposeBody}; return dispose.call(this);`);
const stopFiring = new Function(get('stopFiring').initializer.body.getText(ast));
const tick = () => new Promise(resolve => setImmediate(resolve));
const calls = [], pending = [];
const shared = { dispose: () => calls.push('material') };
const state = {
  impactAudio: { dispose: () => calls.push('effects off'), starBeam: active => calls.push(active ? 'beam on' : 'beam off') },
  shooting: true, stopFiring, starBeam: { active: true, stop() { this.active = false; } },
  pauseRadio: () => calls.push('radio off'),
  disposed: false, shaderWarmups: new Set(), raf: 1,
  cleanup: [() => calls.push('listeners')], resizeObserver: { disconnect: () => calls.push('resize') },
  physics: { dispose: () => calls.push('physics') }, pickup: { cancel: () => calls.push('pickup') }, resources: [shared, shared],
  host: { breakoutSnapshot() {} }, finishOfficeGrab() {}, finishStarDrag() {}, finishCorpseDrag() {},
  renderer: {
    domElement: { remove: () => calls.push('canvas') },
    compileAsync: () => new Promise(resolve => pending.push(resolve)),
    dispose: () => calls.push('renderer'),
  },
};
const first = compile.call(state, {}, {}), second = compile.call(state, {}, {});
dispose.call(state, () => calls.push('raf'), { pointerLockElement: null });
assert(calls.includes('radio off'));
assert(!state.shooting && !state.starBeam.active && calls.indexOf('beam off') === 0, 'Leaving while holding the star must stop both the visible and audible discharge before teardown');
assert(calls.includes('effects off'), 'The audio graph must stop immediately even while GPU cleanup is deferred');
assert(calls.includes('canvas') && calls.includes('listeners'), 'Leaving the page must stop drawing/input immediately');
assert(!('breakoutSnapshot' in state.host));
assert(!calls.includes('material') && !calls.includes('renderer'), 'Three must retain programs/materials while its async readiness poll is pending');
pending[0]({}); await first; await tick();
assert(!calls.includes('renderer'), 'Both parallel shader warmups must finish before GPU cleanup');
pending[1]({}); await second; await tick();
assert.deepEqual(calls.slice(-3), ['physics', 'material', 'renderer']);
assert.equal(state.shaderWarmups.size, 0);
dispose.call(state, () => {}, { pointerLockElement: null });
assert.equal(calls.filter(name => name === 'renderer').length, 1, 'Repeated cleanup must not free resources twice');
console.log('Jobs lifecycle passed: immediate unmount, deferred shader-resource cleanup, parallel warmup completion and idempotent disposal.');
