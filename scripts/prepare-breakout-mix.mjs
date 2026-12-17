// Final mix after rebuilding office-action and office-impact sounds. The two
// source sprites must be fresh. Keep their existing offsets and voice budget.
// Usage: node scripts/prepare-breakout-mix.mjs ../legally-global
import { execFileSync } from "node:child_process";
import path from "node:path";
const rate = 32000;
const ffmpeg = process.env.FFMPEG || "ffmpeg";
const env = path.resolve(process.argv[2] || "../legally-global", "public/assets/campus05/audio/environment");
const read = (file) => {
  const b = execFileSync(
    ffmpeg,
    ["-v", "error", "-i", file, "-f", "f32le", "-ac", "1", "-ar", String(rate), "pipe:1"],
    { maxBuffer: 8e6 },
  );
  return new Float32Array(b.buffer, b.byteOffset, b.length / 4);
};
const write = (data, file) =>
  execFileSync(
    ffmpeg,
    [
      "-y",
      "-v",
      "error",
      "-f",
      "f32le",
      "-ar",
      String(rate),
      "-ac",
      "1",
      "-i",
      "pipe:0",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-movflags",
      "+faststart",
      file,
    ],
    { input: data },
  );
const actions = "public/audio/office-actions.m4a",
  pigeon = "public/audio/breakout-pigeon.m4a";
const dry = read(actions),
  bird = read(pigeon);
if (dry.length > 11.8 * rate) throw new Error("Rebuild both original sprites before running this final mix.");
const bank = new Float32Array(15.5 * rate);
bank.set(dry);
let seed = 520;
const noise = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2147483648 - 1;
const clip = (track, start, duration) =>
  track.subarray(Math.round(start * rate), Math.round((start + duration) * rate));
function layer(out, source, gain, speed = 1, delay = 0) {
  for (let i = Math.round(delay * rate), p = 0; i < out.length && p < source.length - 1; i++, p += speed) {
    const j = Math.floor(p);
    out[i] += gain * (source[j] + (source[j + 1] - source[j]) * (p - j));
  }
}
function master(out, volume) {
  let peak = 0.01;
  for (let i = 0; i < out.length; i++) {
    out[i] = Math.tanh(out[i] * 1.48) * Math.min(1, i / 12, (out.length - i) / 600);
    peak = Math.max(peak, Math.abs(out[i]));
  }
  for (let i = 0; i < out.length; i++) out[i] *= volume / peak;
}
// Retain the four indoor recordings. Add a short pressure wave and a
// reflected crack under the direct attack, leaving the decay airy.
for (const [take, time] of [4.17, 4.845, 5.52, 6.195].entries()) {
  const src = clip(dry, time, 0.61),
    out = clip(bank, time, 0.61);
  const peak = src.findIndex((v) => Math.abs(v) > 0.1);
  const hit = src.subarray(Math.max(0, peak - 24));
  out.fill(0);
  layer(out, hit, 0.96, 0.92 + take * 0.022, 0.002);
  layer(out, hit, 0.45, 0.72, 0.007);
  layer(out, hit, 0.22, 1.04, 0.049);
  layer(out, hit, 0.09, 0.87, 0.092);
  let low = 0,
    band = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate,
      n = noise();
    low += (n - low) * 0.029;
    band += (n - band) * 0.47;
    const punch = Math.sin(6.283 * ((84 + take * 3) * t + 1.25 * (1 - Math.exp(-142 * t))));
    out[i] +=
      (0.45 * punch + 1.85 * low) * Math.exp(-29 * t) +
      (0.51 * n + band * 0.68) * Math.exp(-95 * t) +
      band * 0.11 * Math.exp(-14 * t);
  }
  master(out, 0.89);
}
// Fold the Legally Global ignition and ember tail into one voice.
const laser = clip(bank, 11.8, 0.34),
  fire = clip(bank, 12.21, 1.8),
  nest = clip(bank, 14.08, 1.32);
layer(laser, read(path.join(env, "plane-zap-v3.m4a")), 1);
layer(fire, read(path.join(env, "tree-ignite-v4.m4a")), 1);
layer(fire, read(path.join(env, "tree-embers-v1.wav")), 0.36, 1, 1.12);
layer(nest, clip(bird, 1.61, 1.55), 1, 1.22, 0.03);
master(laser, 0.86);
master(fire, 0.84);
master(nest, 0.79);
for (const [k, time] of [3.22, 3.69].entries()) {
  const out = clip(bird, time, 0.41),
    src = out.slice();
  out.fill(0);
  layer(out, src, 1, 0.81 + 0.1 * k);
  layer(out, src, 0.45, 1.38, 0.068);
  layer(out, clip(bird, 0.08, 0.29), 0.5, 1.43, 0.042);
  let low = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate,
      n = noise();
    low += (n - low) * 0.036;
    const puff = Math.exp(-Math.abs(t - 0.09) * 43) + 0.6 * Math.exp(-Math.abs(t - 0.165) * 46);
    out[i] +=
      (0.47 * Math.sin(6.283 * ((74 + k * 12) * t + 1.42 * (1 - Math.exp(-85 * t)))) + 1.42 * low) *
        Math.exp(-30 * t) +
      n * 0.24 * Math.exp(-97 * t) +
      puff * (n * 0.055 + low * 0.39);
  }
  master(out, 0.85);
}
write(bank, actions);
write(bird, pigeon);
