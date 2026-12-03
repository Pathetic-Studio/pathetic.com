// Four milliseconds of silence lets the entry click unlock the same media
// element that will play when the office first renders, including on iOS.
const silence = "data:audio/wav;base64,UklGRkQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YSAAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==";
export const OFFICE_RADIO_FALLBACK = "/audio/office-radio.wav";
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
