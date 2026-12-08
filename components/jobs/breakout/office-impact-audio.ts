import type { PerspectiveCamera } from "three";
import { OFFICE_ACTION_CUES } from "./office-action-cues";
import { OFFICE_MATERIAL_CUES } from "./office-material-cues";

export type OfficeMaterial = keyof typeof OFFICE_MATERIAL_CUES;
type Action = keyof typeof OFFICE_ACTION_CUES;
type Point = { x: number; y: number; z: number };
type Sample = { offsets: readonly number[]; duration: number };
type Bank = { url: string; buffer?: AudioBuffer; request?: AbortController; retryAfter: number };
type BankId = "materials" | "actions" | "debris";
enum Priority { Landing, Rubble, Strike, Fracture, Action }
type Cue = Point & {
  key: string; bank: BankId; sample: Sample; gain: number; pitch: number; cutoff: number;
  priority: Priority; atListener: boolean; cooldown: number; created: number;
};
type Voice = {
  gain: GainNode; filter: BiquadFilterNode; pan?: StereoPannerNode;
  source?: AudioBufferSourceNode; priority: Priority; started: number;
};

const SCATTER = { offsets: [0, 1.25, 2.5], duration: .46 };
const ROCKFALL = { offsets: [3.75, 5, 6.25], duration: 1.14 };
const VOICES = 10;

export class OfficeImpactAudio {
  private context?: AudioContext;
  private banks: Record<BankId, Bank> = {
    materials: { url: "/audio/office-impacts.m4a", retryAfter: 0 },
    actions: { url: "/audio/office-actions.m4a", retryAfter: 0 },
    debris: { url: "/audio/office-rubble.m4a", retryAfter: 0 },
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
  private enabled = false;
  private disposed = false;

  get listening() { return this.enabled && !this.disposed; }

  prepare(gesture = false) {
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
    if (ctx.state !== "running" && (gesture || this.rested || navigator.userActivation?.isActive)) {
      void ctx.resume().catch(() => {});
    }
    for (const bank of Object.values(this.banks)) {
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
      if (!this.disposed) bank.buffer = decoded;
    } catch {
      bank.retryAfter = performance.now() + 5000;
    } finally { bank.request = undefined; }
  }

  action(kind: Action, point?: Point) {
    const sample = OFFICE_ACTION_CUES[kind];
    this.offer(kind, "actions", sample, point, sample.gain, 1, Priority.Action, .055);
  }

  strike(material: OfficeMaterial, point: Point, power: number, fractured: boolean, mass = 1) {
    const gain = Math.min(1.12, .37 + .19 * power) * (material === "paper" ? .34 : 1);
    const kind = fractured ? "fracture" : "knock";
    this.offer(material + kind, "materials", OFFICE_MATERIAL_CUES[material][kind], point, gain,
      this.massPitch(mass), fractured ? Priority.Fracture : Priority.Strike, .065);
  }

  land(material: OfficeMaterial, point: Point, speed: number, mass: number, carpet: boolean) {
    const impact = (speed - .8) * Math.sqrt(mass / (.5 + mass));
    if (impact <= .12) return;
    const gain = Math.min(.76, impact * .14) * (carpet ? .66 : 1) * (material === "paper" ? .46 : 1);
    if (gain < .025) return;
    this.offer(material + "landing", "materials", OFFICE_MATERIAL_CUES[material].knock, point,
      gain, this.massPitch(mass), Priority.Landing, .095, carpet ? 2000 + 4500 * gain : 17000);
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
    if (!this.listening) return;
    const now = performance.now();
    const previous = this.pending.get(key);
    if (previous && now - previous.created <= 190 && previous.gain >= gain) return;
    this.pending.set(key, { key, bank, sample, gain, pitch, priority, cutoff, cooldown, created: now,
      atListener: !point, x: point?.x ?? 0, y: point?.y ?? 0, z: point?.z ?? 0 });
  }

  flush(camera: PerspectiveCamera) {
    const ctx = this.context;
    if (!this.enabled || !ctx || !this.master) return;
    const outside = Math.max(0, -6 - camera.position.z);
    const level = .82 / (1 + outside * .45);
    if (Math.abs(this.masterLevel - level) > .002) {
      this.masterLevel = level;
      this.master.gain.setTargetAtTime(level, ctx.currentTime, .035);
    }
    if (!this.pending.size) return;
    const now = performance.now();
    const ready: Cue[] = [];
    for (const [key, cue] of this.pending) {
      if (now - cue.created > 190) this.pending.delete(key);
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
      let voice = worldFull ? undefined : this.voices.find(v => !v.source);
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
    voice.source = source; voice.priority = cue.priority; voice.started = start;
    source.connect(voice.filter);
    source.onended = () => { source.disconnect(); if (voice.source === source) voice.source = undefined; };
    source.start(start, takes[take], cue.sample.duration);
    if (cue.key === "pistol") this.lastReport = ctx.currentTime;
    this.lastPlayed.set(cue.key, ctx.currentTime);
  }

  quiet() {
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
