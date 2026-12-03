// The two routes have different layouts. This short-lived layer belongs to the
// document so the last city frame survives the route change and shader warm-up.
export const OFFICE_ROUTE = "/jobs-breakout";
const GLYPHS = "01PATHETIC<>+/[]";
const EXIT_MS = 540;
const PULL_MS = 1950;
const SETTLE_MS = 200;
const PAINT_MS = 1530;

export type MatrixRainSettings = { color: string; density: number; softness: number; speed: number };

export type MatrixCityView = {
  rain?: MatrixRainSettings;
  position: [number, number, number];
  orientation: [number, number, number, number];
  fov: number;
  frame: { left: number; top: number; width: number; height: number };
  quality: "desktop" | "tablet" | "mobile";
  facade: HTMLCanvasElement | ImageBitmap;
  floor: HTMLCanvasElement | ImageBitmap;
  sky: HTMLCanvasElement | ImageBitmap;
};

type City = {
  available(): boolean;
  setExitProgress(progress: number | null): void;
  capture(canvas: HTMLCanvasElement): Omit<MatrixCityView, "frame"> | undefined;
};
const cities = new WeakMap<HTMLElement, City>();
export function registerMatrixCity(host: HTMLElement, city: City) {
  cities.set(host, city);
  return () => cities.delete(host);
}

type Letter = { x: number; y: number; width: number; height: number; delay: number };
function textPositions(copy: HTMLElement, w: number, h: number) {
  const letters: Letter[] = [];
  const walker = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const value = node.nodeValue || "";
    for (let i = 0; i < value.length; i++) {
      if (!value[i].trim()) continue;
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const r = range.getBoundingClientRect();
      if (r.width < 1 || r.bottom < 0 || r.top > h) continue;
      const x = (r.left + r.width / 2) / w;
      letters.push({ x, y: (r.top + r.height / 2) / h, width: r.width, height: r.height,
        delay: .34 * x + .14 * ((letters.length * 17 % 31) / 31) });
    }
  }
  return letters;
}

const clamp = (n: number) => Math.max(0, Math.min(1, n));
type Passage = {
  phase: "text" | "waiting" | "pullback" | "paint";
  view?: MatrixCityView;
  arrival: number;
  setPhase(phase: Passage["phase"]): void;
  reveal(): void;
  close(): void;
};
let passage: Passage | undefined;
let officeModule: Promise<unknown> | undefined;
// The office and homepage mount different scrollers. Keep the return section
// on its own history entry so it survives either layout's teardown.
export function matrixOfficeReturnAnchor(): string | undefined {
  const saved = window.history.state?.matrixOfficeReturn;
  return saved?.url === window.location.href ? saved.anchor : undefined;
}
export function finishMatrixOfficeReturn() {
  if (!matrixOfficeReturnAnchor()) return;
  const next = { ...window.history.state };
  delete next.matrixOfficeReturn;
  window.history.replaceState(next, "");
}

export function warmMatrixOffice() {
  if (officeModule) return;
  // Next skips Link prefetch in development. Start compiling the private office
  // route on approach as well, without downloading a second document.
  if (process.env.NODE_ENV === "development") {
    void fetch(OFFICE_ROUTE, { method: "HEAD", priority: "low" }).catch(() => {});
  }
  officeModule = import("@/components/jobs/breakout/engine").catch(() => { officeModule = undefined; });
}
export const matrixOfficeActive = () => !!passage;
export const matrixOfficeWaiting = () => passage?.phase === "waiting";
export const matrixCityView = () => passage?.view;

export function cancelMatrixOffice() { passage?.close(); }

export function startMatrixOffice(link: HTMLAnchorElement, navigate: () => void) {
  if (passage) return true;
  const source = link.closest<HTMLElement>("[data-matrix-office-source]");
  const scene = source?.querySelector<HTMLElement>("[data-matrix-scene]");
  const copy = source?.querySelector<HTMLElement>("[data-talent-copy]");
  if (!source || !scene || !copy) return false;
  const section = source.closest<HTMLElement>("[data-sequence-talent][id], section[id]");
  if (section) window.history.replaceState({
    ...window.history.state,
    matrixOfficeReturn: { url: window.location.href, anchor: section.id },
  }, "");
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || !cities.get(scene)?.available()) return false;

  const layer = document.createElement("div");
  layer.className = "matrix-office-passage";
  layer.setAttribute("aria-hidden", "true");
  const still = document.createElement("canvas"), ink = document.createElement("canvas");
  still.className = "matrix-office-city-frame";
  layer.append(still, ink);
  const ctx = ink.getContext("2d");
  if (!ctx) return false;
  document.body.append(layer);
  const abort = new AbortController();
  const signal = abort.signal;
  const started = performance.now();
  let width = 0, height = 0, raf = 0, timeout = 0, handedOff = false;
  let lastTick = started, elapsed = 0;
  const resize = () => {
    width = Math.max(1, layer.clientWidth); height = Math.max(1, layer.clientHeight);
    const scale = Math.min(1.4, 1250 / width, 1050 / height);
    ink.width = Math.max(1, Math.round(width * scale)); ink.height = Math.max(1, Math.round(height * scale));
    ctx.setTransform(ink.width / width, 0, 0, ink.height / height, 0, 0);
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
  };
  resize();
  const letters = textPositions(copy, width, height);
  const copyExit = copy.animate([
    { opacity: 1, clipPath: "inset(0 0 0% 0)" }, { opacity: .9, offset: .15 },
    { opacity: .14, offset: .72 }, { opacity: 0, clipPath: "inset(0 0 100% 0)" },
  ], { duration: 420, easing: "ease-in", fill: "forwards" });
  const labels = scene.querySelector<HTMLElement>("[data-matrix-avatar-labels]");
  const labelExit = labels?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 285, fill: "forwards" });
  const root = document.documentElement;
  const setPhase = (phase: Passage["phase"]) => { state.phase = phase; root.dataset.matrixOfficePassage = phase; };
  const close = () => {
    if (passage !== state) return;
    passage = undefined;
    cancelAnimationFrame(raf); clearTimeout(timeout); abort.abort();
    cities.get(scene)?.setExitProgress(null);
    copyExit.cancel(); labelExit?.cancel();
    layer.remove(); delete root.dataset.matrixOfficePassage;
  };
  const state: Passage = {
    phase: "text", arrival: 0, close, setPhase,
    reveal() {
      clearTimeout(timeout);
      timeout = window.setTimeout(close, PULL_MS + SETTLE_MS + PAINT_MS + 3000);
    },
  };
  passage = state; setPhase("text");
  cities.get(scene)?.setExitProgress(0);
  window.addEventListener("resize", resize, { signal });
  window.addEventListener("popstate", close, { signal });
  window.addEventListener("pagehide", close, { signal });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden || handedOff) return;
    handedOff = true; close(); navigate();
  }, { signal });
  layer.addEventListener("wheel", event => event.preventDefault(), { passive: false, signal });
  // History and a slow/failed destination must always release the page.
  timeout = window.setTimeout(() => {
    close();
    if (!handedOff) navigate();
  }, 30000);
  const tick = (now: number) => {
    if (passage !== state) return;
    // Keep the text exit readable if the browser misses a frame.
    elapsed += Math.min(55, Math.max(0, now - lastTick)); lastTick = now;
    ctx.clearRect(0, 0, width, height);
    if (!handedOff) {
      cities.get(scene)?.setExitProgress(clamp(elapsed / EXIT_MS));
      if (elapsed < 560) {
        for (let i = 0; i < letters.length; i++) {
          const letter = letters[i], p = (elapsed / 490 - letter.delay) / .62;
          if (p <= 0 || p >= 1) continue;
          ctx.globalAlpha = Math.sin(Math.PI * p) * .92;
          ctx.fillStyle = p < .32 ? "#caffd2" : "#45ff84";
          ctx.font = "bold " + Math.max(10, Math.min(letter.height * .78, letter.width * 1.75)) + "px monospace";
          ctx.fillText(GLYPHS[(i + Math.floor(p * 5)) % GLYPHS.length],
            letter.x * width, letter.y * height + p * p * Math.min(letter.height, 36));
        }
        ctx.globalAlpha = 1;
      }
      if (elapsed >= EXIT_MS) {
        handedOff = true;
        const bounds = scene.getBoundingClientRect();
        const frame = {
          left: bounds.left / width, top: bounds.top / height,
          width: bounds.width / width, height: bounds.height / height,
        };
        try {
          const capture = cities.get(scene)?.capture(still);
          if (capture && frame.width > 0 && frame.height > 0) state.view = { ...capture, frame };
        } catch { /* Continue to the room if the source context has been lost. */ }
        if (!state.view) { close(); navigate(); return; }
        layer.style.backgroundColor = "#020a06";
        // Keep the street exactly where the visitor clicked, including when
        // the section is partly scrolled. The live camera starts in this frame.
        still.style.left = `${frame.left * 100}%`;
        still.style.top = `${frame.top * 100}%`;
        still.style.width = `${frame.width * 100}%`;
        still.style.height = `${frame.height * 100}%`;
        still.style.visibility = "visible";
        setPhase("waiting");
        ctx.clearRect(0, 0, width, height);
        navigate();
        return;
      }
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return true;
}

// Start the clock only after the matching desk-model frame is on the GPU.
export function showMatrixOffice() {
  if (!passage || passage.phase !== "waiting") return;
  passage.arrival = performance.now();
  passage.setPhase("pullback");
  passage.reveal();
}
export function officePullbackProgress(now: number) {
  if (!passage) return 1;
  if (passage.phase === "waiting") return 0;
  return clamp((now - passage.arrival) / PULL_MS);
}
export function officePaintProgress(now: number) {
  if (!passage) return 1;
  if (passage.phase === "waiting") return 0;
  const elapsed = now - passage.arrival - PULL_MS - SETTLE_MS;
  if (elapsed <= 0) return 0;
  if (passage.phase === "pullback") passage.setPhase("paint");
  return clamp(elapsed / PAINT_MS);
}
