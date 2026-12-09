// Four milliseconds of silence lets the entry click unlock the same media
// element that will play when the office first renders, including on iOS.
const silence = "data:audio/wav;base64,UklGRkQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YSAAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==";
export const DEFAULT_OFFICE_RADIO_TRACK = "/audio/i-want-to-break-free.mp3";
let primed: HTMLAudioElement | undefined;

export function primeOfficeRadio() {
  primed ??= new Audio(silence);
  if (primed.paused) void primed.play().catch(() => {});
}

export function takeOfficeRadio(source: string) {
  const audio = primed ?? new Audio();
  primed = undefined;
  audio.src = source;
  audio.loop = true;
  audio.volume = .23;
  audio.preload = "auto";
  return audio;
}

// Damage the music at its current playhead. This also works with a streamed
// station that can't be routed through a Web Audio filter because of CORS.
export function windDownOfficeRadio(audio: HTMLAudioElement, onStopped: () => void) {
  const volume = audio.volume, rate = audio.playbackRate, preservesPitch = audio.preservesPitch;
  const began = performance.now();
  let frame = 0;
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frame);
    audio.pause();
    audio.playbackRate = rate;
    audio.volume = volume;
    audio.preservesPitch = preservesPitch;
    onStopped();
  };
  // A brief loose speaker contact, then the tape loses speed and power.
  audio.preservesPitch = false;
  function tick(now: number) {
    const t = Math.max(0, Math.min(1, (now - began) / 860));
    if (t >= 1) { stop(); return; }
    const flutter = Math.sin(22 * t) * .065 * Math.sin(Math.PI * t);
    audio.playbackRate = Math.max(.3, rate * (1 - .68 * t + flutter));
    const dropout = 1 - .80 * Math.exp(-(((t - .17) / .045) ** 2))
                      - .58 * Math.exp(-(((t - .33) / .055) ** 2));
    audio.volume = volume * dropout * (1 - t ** 1.7);
    frame = requestAnimationFrame(tick);
  }
  frame = requestAnimationFrame(tick);
  return stop;
}
