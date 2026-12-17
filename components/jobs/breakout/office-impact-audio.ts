import type { PerspectiveCamera } from "three";
import { OFFICE_ACTION_CUES } from "./office-action-cues";
import { CRT_RAT_CUES, OFFICE_MATERIAL_CUES, PIZZA_CUES, STAR_BEAM_CUE } from "./office-material-cues";

export type OfficeMaterial = keyof typeof OFFICE_MATERIAL_CUES | "pizza";
export type PizzaContact = keyof typeof PIZZA_CUES;
// The final mix appends these cues to the existing room bank, so opening
// the ceiling never needs to fetch or decode the outside pigeon bank.
const ACTIONS = {
  ...OFFICE_ACTION_CUES,
  laser: { offsets: [11.8], duration: .34, gain: .72 },
  ignite: { offsets: [12.21], duration: 1.8, gain: .66 },
  nest: { offsets: [14.08], duration: 1.32, gain: 1.18 },
} as const;
type Action = keyof typeof ACTIONS;
type Point = { x: number; y: number; z: number };
type Sample = { offsets: readonly number[]; duration: number };
type Bank = { url: string; buffer?: AudioBuffer; request?: AbortController; retryAfter: number };
type BankId = "materials" | "actions" | "debris" | "pigeon";
enum Priority { Landing, Rubble, Strike, Fracture, Action }
type Cue = Point & {
  key: string; bank: BankId; sample: Sample; gain: number; pitch: number; cutoff: number;
  priority: Priority; atListener: boolean; cooldown: number; created: number;
};
type Voice = {
  gain: GainNode; filter: BiquadFilterNode; pan?: StereoPannerNode;
  source?: AudioBufferSourceNode; key?: string; priority: Priority; started: number;
};

const SCATTER = { offsets: [0, 1.25, 2.5], duration: .46 };
const ROCKFALL = { offsets: [3.75, 5, 6.25], duration: 1.14 };
const PIGEON_CUES = {
  flyby: { offsets: [0, 1.61], duration: 1.55, gain: .78 },
  impact: { offsets: [3.22, 3.69], duration: .41, gain: 1.19 },
} as const;
const VOICES = 10;
const STAR_CONTACT = { offsets: [STAR_BEAM_CUE.offset], duration: .105 };

export class OfficeImpactAudio {
  private context?: AudioContext;
  private banks: Record<BankId, Bank> = {
    materials: { url: "/audio/office-impacts.m4a", retryAfter: 0 },
    actions: { url: "/audio/office-actions.m4a", retryAfter: 0 },
    debris: { url: "/audio/office-rubble.m4a", retryAfter: 0 },
    pigeon: { url: "/audio/breakout-pigeon.m4a", retryAfter: 0 },
  };
  private master?: GainNode;
  private masterLevel = .82;
  private sleepTimer?: number;
  private rested = false;
  private voices: Voice[] = [];
  private pending = new Map<string, Cue>();
  private lastPlayed = new Map<string, number>();
  private lastTake = new Map<Sample, number>();
  private lastReport = -1;
  private beamHeld = false;
  private beamContact = false;
  private beamSource?: { source: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode; pan?: StereoPannerNode; panTarget: number };
  private beamTail?: AudioBufferSourceNode;
  private beamPoint?: Point;
  private enabled = false;
  private outdoors = false;
  private disposed = false;

  get listening() { return this.enabled && !this.disposed; }

  prepare(gesture = false, outdoors = false) {
    if (this.disposed || !window.AudioContext) return;
    window.clearTimeout(this.sleepTimer);
    let ctx = this.context;
    if (!ctx) {
      try { ctx = new AudioContext({ latencyHint: "interactive" }); } catch { return; }
      this.context = ctx;
      const master = this.master = ctx.createGain(), limiter = ctx.createDynamicsCompressor();
      master.gain.value = this.masterLevel;
      limiter.threshold.value = -8; limiter.knee.value = 4; limiter.ratio.value = 8;
      limiter.attack.value = .002; limiter.release.value = .10;
      master.connect(limiter); limiter.connect(ctx.destination);
      for (let i = 0; i < VOICES; i++) {
        const gain = ctx.createGain(), filter = ctx.createBiquadFilter(), pan = ctx.createStereoPanner?.();
        filter.type = "lowpass"; filter.Q.value = .55; filter.connect(gain);
        if (pan) { gain.connect(pan); pan.connect(master); } else gain.connect(master);
        this.voices.push({ gain, filter, pan, priority: Priority.Landing, started: 0 });
      }
    }
    this.enabled = true;
    this.outdoors = outdoors;
    if (outdoors && this.beamHeld) this.starBeam(false);
    if (ctx.state !== "running" && (gesture || this.rested || navigator.userActivation?.isActive)) {
      void ctx.resume().catch(() => {});
    }
    for (const [id, bank] of Object.entries(this.banks)) {
      if ((id === "pigeon") !== outdoors) continue;
      if (!bank.buffer && !bank.request && performance.now() >= bank.retryAfter) {
        void this.loadBank(ctx, bank);
      }
    }
  }

  private async loadBank(ctx: AudioContext, bank: Bank) {
    const request = bank.request = new AbortController();
    try {
      const response = await fetch(bank.url, { signal: request.signal });
      if (!response.ok) throw new Error("Office sound unavailable");
      const decoded = await ctx.decodeAudioData(await response.arrayBuffer());
      if (!this.disposed) {
        bank.buffer = decoded;
        if (bank === this.banks.materials && this.beamHeld) this.starBeam(true, this.beamPoint, this.beamContact);
      }
    } catch {
      bank.retryAfter = performance.now() + 5000;
    } finally { bank.request = undefined; }
  }

  action(kind: Action, point?: Point) {
    const sample = ACTIONS[kind];
    this.offer(kind, "actions", sample, point, sample.gain, 1, Priority.Action, .055);
  }

  pigeon(kind: keyof typeof PIGEON_CUES, point: Point) {
    if (kind === "impact") this.pending.delete("flyby");
    const sample = PIGEON_CUES[kind];
    this.offer(kind, "pigeon", sample, point, sample.gain, 1, Priority.Action, .15);
  }

  rat(kind: keyof typeof CRT_RAT_CUES, point: Point) {
    this.offer("rat-" + kind, "materials", CRT_RAT_CUES[kind], point, kind === "reveal" ? .68 : .84,
      1, Priority.Action, .18);
  }

  food(kind: PizzaContact, point: Point) {
    this.offer("food-" + kind, "materials", PIZZA_CUES[kind], point, kind === "slice" ? .94 : .69,
      1, Priority.Action, .035);
  }

  starBeam(on: boolean, point?: Point, contacting = false) {
    const wasContacting = this.beamContact;
    this.beamHeld = on && this.listening && !this.outdoors;
    this.beamContact = this.beamHeld && contacting;
    this.beamPoint = this.beamHeld ? point : undefined;
    const ctx = this.context;
    if (!ctx || !this.master) return;
    const now = ctx.currentTime;
    if (!this.beamHeld) {
      this.pending.delete("star-contact");
      const voice = this.beamSource; if (!voice) return;
      this.beamSource = undefined;
      voice.gain.gain.cancelScheduledValues(now);
      voice.gain.gain.setTargetAtTime(0, now, .028);
      voice.source.playbackRate.setTargetAtTime(.56, now, .022);
      voice.filter.frequency.setTargetAtTime(1260, now, .023);
      voice.source.stop(now + .12);
      this.beamTail = voice.source;
      return;
    }
    const buffer = this.banks.materials.buffer;
    if (!buffer) return;
    // Open the upper harmonics when a conductive path is made. Change the
    // running voice in place, even when the pointer sweeps rapidly across props.
    const level = contacting ? .68 : .46, cutoff = contacting ? 9200 : 3850;
    if (this.beamSource) {
      if (wasContacting === contacting) return;
      const { gain, filter, source } = this.beamSource;
      gain.gain.setTargetAtTime(level, now, .014);
      filter.frequency.setTargetAtTime(cutoff, now, .012);
      source.playbackRate.setTargetAtTime(contacting ? .94 : 1.03, now, .027);
      if (contacting) this.offer("star-contact", "materials", STAR_CONTACT, point, .63, 1.1, Priority.Strike, .23);
      return;
    }
    this.beamTail?.stop(); this.beamTail = undefined;
    const source = ctx.createBufferSource(), gain = ctx.createGain(), filter = ctx.createBiquadFilter(), pan = ctx.createStereoPanner?.();
    source.buffer = buffer; source.loop = true;
    source.loopStart = STAR_BEAM_CUE.offset + STAR_BEAM_CUE.ignition;
    source.loopEnd = STAR_BEAM_CUE.offset + STAR_BEAM_CUE.duration;
    source.playbackRate.value = contacting ? .94 : 1.03;
    gain.gain.value = 0; gain.gain.setTargetAtTime(level, now, .003);
    filter.type = "lowpass"; filter.Q.value = .57; filter.frequency.value = cutoff;
    source.connect(filter); filter.connect(gain);
    if (pan) { pan.pan.value = .14; gain.connect(pan); pan.connect(this.master); } else gain.connect(this.master);
    this.beamSource = { source, gain, filter, pan, panTarget: .14 };
    source.onended = () => {
      source.disconnect(); filter.disconnect(); gain.disconnect(); pan?.disconnect();
      if (this.beamTail === source) this.beamTail = undefined;
    };
    source.start(now, STAR_BEAM_CUE.offset);
  }

  strike(material: OfficeMaterial, point: Point, power: number, fractured: boolean, mass = 1) {
    const gain = Math.min(1.12, .37 + .19 * power) * (material === "paper" ? .34 : 1);
    const kind = fractured ? "fracture" : "knock";
    const sample = material === "pizza" ? PIZZA_CUES.slice : OFFICE_MATERIAL_CUES[material][kind];
    this.offer(material + kind, "materials", sample, point, gain,
      this.massPitch(mass), fractured ? Priority.Fracture : Priority.Strike, .065);
  }

  land(material: OfficeMaterial, point: Point, speed: number, mass: number, carpet: boolean, support?: OfficeMaterial) {
    const impact = (speed - .8) * Math.sqrt(mass / (.5 + mass));
    if (impact <= .12) return;
    const gain = Math.min(.76, impact * .14) * (carpet ? .66 : 1) * (material === "paper" ? .46 : 1);
    if (gain < .025) return;
    // Thin props excite the whole desktop; a fabric wall absorbs their treble.
    // Paper and glass still have a distinct contact even on a resonant board.
    const contact = (support === "wood" || support === "partition") && material !== "glass" && material !== "paper" && material !== "pizza"
      ? support : material;
    const slice = contact === "pizza";
    const sample = slice ? PIZZA_CUES.slice : OFFICE_MATERIAL_CUES[contact].knock;
    // The thrown slice becomes a rigid body at contact. Its first physics
    // manifold and rebound belong to the slap that just played at that point.
    this.offer(slice ? "food-slice" : contact + "landing", "materials", sample, point,
      gain, this.massPitch(mass), Priority.Landing, slice ? .25 : .095, carpet ? 2000 + 4500 * gain : 17000);
  }

  rubble(point: Point, strength: number) {
    const heavy = strength >= .57;
    this.offer(heavy ? "rockfall" : "scatter", "debris", heavy ? ROCKFALL : SCATTER,
      point, .10 + .68 * strength, 1.12 - .26 * strength, Priority.Rubble, heavy ? .62 : .24,
      heavy ? 10800 : 7600);
  }

  private massPitch(mass: number) {
    return Math.max(.79, Math.min(1.20, Math.pow(Math.max(.04, mass), -.09)));
  }

  private offer(key: string, bank: BankId, sample: Sample, point: Point | undefined, gain: number,
    pitch: number, priority: Priority, cooldown: number, cutoff = 17000) {
    if (!this.listening || (bank === "pigeon") !== this.outdoors) return;
    const now = performance.now();
    const previous = this.pending.get(key);
    if (previous && now - previous.created <= 190 && previous.gain >= gain) return;
    this.pending.set(key, { key, bank, sample, gain, pitch, priority, cutoff, cooldown, created: now,
      atListener: !point, x: point?.x ?? 0, y: point?.y ?? 0, z: point?.z ?? 0 });
  }

  flush(camera: PerspectiveCamera) {
    const ctx = this.context;
    if (!this.enabled || !ctx || !this.master) return;
    const outside = this.outdoors ? 0 : Math.max(0, -6 - camera.position.z);
    const level = .82 / (1 + outside * .45);
    if (Math.abs(this.masterLevel - level) > .002) {
      this.masterLevel = level;
      this.master.gain.setTargetAtTime(level, ctx.currentTime, .035);
    }
    const point = this.beamPoint, beam = this.beamSource;
    if (point && beam?.pan) {
      const right = camera.matrixWorld.elements, position = camera.position;
      const x = point.x - position.x, y = point.y - position.y, z = point.z - position.z;
      const across = (right[0] * x + right[1] * y + right[2] * z) / Math.max(1, Math.hypot(x, y, z));
      const target = Math.max(-.80, Math.min(.80, across));
      if (Math.abs(target - beam.panTarget) > .01) {
        beam.pan.pan.setTargetAtTime(target, ctx.currentTime, .045);
        beam.panTarget = target;
      }
    }
    if (!this.pending.size) return;
    const now = performance.now();
    const ready: Cue[] = [];
    for (const [key, cue] of this.pending) {
      // A tap can hit the bird on touch-down before iOS unlocks sound on release.
      const lifetime = cue.bank === "pigeon" && cue.key === "impact" ? 1000 : 190;
      if (now - cue.created > lifetime) this.pending.delete(key);
      else if (ctx.state === "running" && this.banks[cue.bank].buffer) {
        ready.push(cue);
        this.pending.delete(key);
      }
    }
    ready.sort((a, b) => b.priority - a.priority || b.gain - a.gain);
    let newLandings = 0;
    for (const cue of ready) {
      if (ctx.currentTime - (this.lastPlayed.get(cue.key) ?? -1) < cue.cooldown) continue;
      if (cue.priority === Priority.Landing && newLandings >= 2) continue;
      // A shower of debris can use three landing voices and two rubble tails.
      // Leave room for overlapping reports at the tool's firing cadence and a handling cue.
      const busy = this.voices.filter(voice => voice.source);
      if (cue.priority <= Priority.Rubble && busy.filter(v => v.priority === cue.priority).length >= (cue.priority === Priority.Landing ? 3 : 2)) continue;
      const worldFull = cue.priority < Priority.Action && busy.filter(v => v.priority < Priority.Action).length >= VOICES - 4;
      // A struck pigeon stops calling. Reusing its voice crossfades the coo into the impact.
      const interruptedCall = cue.bank === "pigeon" && cue.key === "impact" && busy.find(v => v.key === "flyby");
      let voice = interruptedCall || (worldFull ? undefined : this.voices.find(v => !v.source));
      if (!voice && cue.priority >= Priority.Strike) {
        // A fresh hit can take over the quiet tail of a lower-priority collision.
        voice = busy.filter(v => v.priority < cue.priority && ctx.currentTime - v.started > .035)
          .sort((a, b) => a.priority - b.priority || a.started - b.started)[0];
      }
      if (!voice) continue;
      this.play(ctx, voice, cue, camera);
      if (cue.priority === Priority.Landing) newLandings++;
    }
  }

  private play(ctx: AudioContext, voice: Voice, cue: Cue, camera: PerspectiveCamera) {
    const dx = cue.x - camera.position.x, dy = cue.y - camera.position.y, dz = cue.z - camera.position.z;
    const distance = cue.atListener ? 0 : Math.hypot(dx, dy, dz), right = camera.matrixWorld.elements;
    const pan = cue.atListener ? 0 : (right[0] * dx + right[1] * dy + right[2] * dz) / Math.max(1.6, distance);
    const gain = cue.gain / (1 + Math.max(0, distance - 1.5) * .11);
    if (gain < .012) return;
    const takes = cue.sample.offsets, previous = this.lastTake.get(cue.sample);
    const take = previous === undefined ? Math.floor(Math.random() * takes.length)
      : (previous + 1 + Math.floor(Math.random() * (takes.length - 1))) % takes.length;
    this.lastTake.set(cue.sample, take);
    const source = ctx.createBufferSource();
    source.buffer = this.banks[cue.bank].buffer!;
    source.playbackRate.value = cue.key === "pistol" ? 1 : cue.pitch * (.955 + Math.random() * .09);
    const now = ctx.currentTime;
    // Impacts and debris can arrive in the same frame as the shot. Leave its
    // first transient clear, then bring the room sounds back through its tail.
    const answeringHit = cue.priority < Priority.Action && now - this.lastReport < .10;
    const delay = answeringHit ? Math.max(0, this.lastReport + .046 + Math.min(distance / 343, .026) - now) : 0;
    const start = now + Math.max(delay, voice.source ? .012 : 0);
    const length = cue.sample.duration / source.playbackRate.value;
    const envelope = voice.gain.gain;
    if (voice.source) {
      const currentGain = envelope.value;
      envelope.cancelScheduledValues(now);
      envelope.setValueAtTime(currentGain, now);
      envelope.linearRampToValueAtTime(0, now + .010);
      voice.source.stop(now + .010);
    } else envelope.cancelScheduledValues(now);
    voice.pan?.pan.setValueAtTime(Math.max(-.94, Math.min(.94, pan)), start);
    voice.filter.frequency.setValueAtTime(Math.min(cue.cutoff, ctx.sampleRate * .45), start);
    if (answeringHit) {
      const recovery = Math.min(1, (start - this.lastReport) / .16);
      envelope.setValueAtTime(gain * (.22 + .78 * recovery), start);
      envelope.linearRampToValueAtTime(gain, start + Math.min(.105, length * .5));
    } else envelope.setValueAtTime(gain, start);
    envelope.setValueAtTime(gain, start + Math.max(0, length - .024));
    envelope.linearRampToValueAtTime(0, start + length);
    voice.source = source; voice.key = cue.key; voice.priority = cue.priority; voice.started = start;
    source.connect(voice.filter);
    source.onended = () => { source.disconnect(); if (voice.source === source) voice.source = undefined; };
    source.start(start, takes[take], cue.sample.duration);
    if (cue.key === "pistol") this.lastReport = ctx.currentTime;
    this.lastPlayed.set(cue.key, ctx.currentTime);
  }

  quiet() {
    this.starBeam(false);
    this.enabled = false; this.pending.clear(); this.lastPlayed.clear(); this.lastReport = -1;
    const ctx = this.context;
    if (!ctx) return;
    for (const voice of this.voices) {
      if (!voice.source) continue;
      const envelope = voice.gain.gain;
      envelope.cancelScheduledValues(ctx.currentTime);
      if (ctx.state === "running") {
        envelope.setTargetAtTime(0, ctx.currentTime, .004);
        voice.source.stop(ctx.currentTime + .021);
      } else {
        envelope.value = 0;
        voice.source.stop();
      }
    }
    window.clearTimeout(this.sleepTimer);
    if (ctx.state === "running") this.sleepTimer = window.setTimeout(() => {
      if (this.enabled || this.disposed) return;
      this.rested = true;
      void ctx.suspend().then(() => {
        if (this.enabled && !this.disposed) void ctx.resume().catch(() => {});
      }).catch(() => {});
    }, 35);
  }

  dispose() {
    this.quiet(); this.disposed = true;
    window.clearTimeout(this.sleepTimer);
    for (const bank of Object.values(this.banks)) { bank.request?.abort(); bank.buffer = undefined; }
    if (this.context) void this.context.close().catch(() => {});
  }
}
