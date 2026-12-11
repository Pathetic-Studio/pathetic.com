import { createCurlRenderer, type PrintImage } from "./sticker-curl-renderer";
import { advancePeelEdge, CURL_SLICES, curlProfile, edgeAt, measureOutline, printOutline, stickerGrip, wrap } from "./sticker-outline";

type Print = { image: PrintImage; outline: ReturnType<typeof printOutline>; center: ReturnType<typeof measureOutline> };
type Mount = { stock: HTMLElement; aspect: number; print: Print; flightWidth: number };

function tracePrint(image: PrintImage, aspect: number) {
  const sample = document.createElement("canvas");
  sample.width = Math.max(1, Math.round(224 * Math.min(1, aspect)));
  sample.height = Math.max(1, Math.round(sample.width / aspect));
  const ctx = sample.getContext("2d", { willReadFrequently: true });
  if (ctx) {
    try {
      ctx.drawImage(image, 0, 0, sample.width, sample.height);
      return printOutline(ctx.getImageData(0, 0, sample.width, sample.height).data, sample.width, sample.height);
    } catch { /* A print without readable alpha still has a rectangular outline. */ }
  }
  return printOutline(null, sample.width, sample.height);
}

/** The board and the opened posting share the same piece of paper during the lift. */
export class StickerPaper {
  private renderer?: ReturnType<typeof createCurlRenderer>;
  private readonly lengths = new Float32Array(CURL_SLICES);
  private readonly prints = new Map<string, Print>();
  private readonly observer = new ResizeObserver(() => this.resize());
  private mount?: Mount;
  private lastPrint?: Print;
  private pose: ReturnType<typeof curlProfile> | null = null;
  private raised = false;
  private rise = 0;
  private grip = { x: 0, y: 0, edge: 0 };
  private pos = .24;
  private dest = this.pos;
  private edgeVelocity = 0;
  private lift = 0;
  private goal = 0;
  private liftVelocity = 0;
  private reseating = false;
  private lastFrame = 0;
  private frame = 0;

  constructor() {
    window.addEventListener("resize", this.resize);
  }

  show(stock: HTMLElement, space: HTMLElement, { image, aspect, jobKey, flightWidth }: {
    image: PrintImage; aspect: number; jobKey: string; flightWidth: number;
  }) {
    if (this.mount?.stock === stock) {
      if (flightWidth > this.mount.flightWidth) {
        this.mount.flightWidth = flightWidth;
        this.resize();
      }
      return;
    }
    if (this.renderer === undefined) this.renderer = createCurlRenderer(() => this.paint(), () => {
      this.hide(); this.renderer?.dispose(); this.renderer = undefined; this.lastPrint = undefined;
    });
    // A generated posting has separate board and dialog canvases of the same artwork.
    const key = image instanceof HTMLImageElement ? image.currentSrc || image.src : "posting:" + jobKey;
    let print = this.prints.get(key);
    if (!print) {
      const outline = tracePrint(image, aspect);
      print = { image, outline, center: measureOutline(outline) };
      this.prints.set(key, print);
    }
    const carrying = this.mount?.print === print || (flightWidth > 0 && this.lastPrint === print);
    this.hide();
    if (!carrying) {
      this.pos = this.dest = .24; this.edgeVelocity = this.lift = this.goal = this.liftVelocity = 0;
      this.reseating = this.raised = false; this.rise = this.grip.edge = 0;
      this.pose = null;
    }
    if (this.lastPrint !== print) {
      try { this.renderer?.print(print.image); } catch { return; }
    }
    this.lastPrint = print; this.mount = { stock, aspect, print, flightWidth };
    if (this.renderer) space.appendChild(this.renderer.canvas);
    this.observer.observe(stock); this.resize();
  }

  private resize = () => {
    if (!this.mount) return;
    const { stock, aspect, flightWidth } = this.mount;
    this.positionStock(stock);
    // Render once at the larger end of the flight, even when the detail sticker starts small.
    this.renderer?.resize(Math.max(stock.offsetWidth, flightWidth), aspect);
    this.paint();
  };

  aim(stock: HTMLElement, x: number, y: number, level: number, pinned = false) {
    if (this.mount?.stock !== stock) return;
    const { print } = this.mount;
    const flat = this.lift < .005 && !this.goal;
    const contact = stickerGrip(print.outline, print.center, x, y, flat ? undefined : this.dest);
    this.dest = contact.position;
    if (flat) { this.pos = this.dest; this.edgeVelocity = 0; }
    const travel = Math.abs(wrap(this.dest - this.pos + .5) - .5);
    if (pinned || travel < .095) this.reseating = false;
    else if (travel > .24 && this.lift > .065) this.reseating = true;
    this.grip = { x, y, edge: contact.amount };
    this.setLift(stock, level);
  }

  pull(stock: HTMLElement, dx: number, dy: number) {
    if (this.mount?.stock !== stock) return;
    const { print } = this.mount;
    const x = this.grip.x + dx, y = this.grip.y + dy;
    const contact = stickerGrip(print.outline, print.center, x, y, this.dest);
    if (this.lift < .005 && !this.goal) this.pos = this.dest = contact.position;
    this.grip.edge = contact.amount;
    const e = edgeAt(print.outline, this.dest);
    this.setLift(stock, Math.min(1.48, Math.max(.20, 1.18 - (dx * e.nx + dy * e.ny) * 3.4)));
  }

  setLift(stock: HTMLElement, value: number) {
    if (this.mount?.stock !== stock) return;
    this.raised = value > 0;
    this.goal = Math.min(1.48, value * this.grip.edge);
    if (!this.frame && (!this.raised || this.rise !== 1 || this.goal !== this.lift || this.dest !== this.pos || this.reseating)) {
      this.lastFrame = performance.now(); this.frame = requestAnimationFrame(this.tick);
    }
  }

  private positionStock(stock: HTMLElement) {
    // Perspective magnification for a sheet lifted directly towards the viewer.
    stock.style.transform = this.rise ? `scale(${1 / (1 - .028 * this.rise)})` : "";
  }

  private paint() {
    if (!this.mount) return;
    if (this.pose && this.renderer?.draw(this.pose, this.lengths)) {
      if (!this.mount.stock.hasAttribute("data-paper-live")) this.mount.stock.dataset.paperLive = "true";
    } else delete this.mount.stock.dataset.paperLive;
  }

  private tick = (now: number) => {
    this.frame = 0;
    if (!this.mount) return;
    const dt = Math.max(.001, Math.min(.05, (now - this.lastFrame) / 1000)); this.lastFrame = now;
    const oldPos = this.pos, oldLift = this.lift;
    if (this.reseating && this.lift < .015) {
      this.pos = this.dest; this.edgeVelocity = this.lift = this.liftVelocity = 0; this.reseating = false;
    }
    if (!this.reseating) {
      const edge = advancePeelEdge(this.pos, this.dest, this.edgeVelocity, dt);
      this.pos = edge.position; this.edgeVelocity = edge.velocity;
    }
    // When the hand crosses the print, let the old edge touch down before lifting the new one.
    const target = this.reseating ? 0 : this.goal, stiffness = this.reseating ? 23 : 16;
    const delta = this.lift - target, d = Math.exp(-stiffness * dt), v = this.liftVelocity + stiffness * delta;
    this.lift = target + (delta + v * dt) * d; this.liftVelocity = (this.liftVelocity - stiffness * v * dt) * d;
    const foldSettled = !this.reseating && Math.abs(wrap(this.dest - this.pos + .5) - .5) < .00015 &&
      Math.abs(this.edgeVelocity) < .003 && Math.abs(this.liftVelocity) < .012 && Math.abs(this.lift - this.goal) < .001;
    if (foldSettled) { this.pos = this.dest; this.lift = this.goal; this.edgeVelocity = this.liftVelocity = 0; }
    const { stock, aspect, print } = this.mount;
    const targetRise = this.raised ? 1 : 0, previousRise = this.rise;
    this.rise += (targetRise - this.rise) * -Math.expm1(-18 * dt);
    if (Math.abs(targetRise - this.rise) < .001) this.rise = targetRise;
    if (this.rise !== previousRise) this.positionStock(stock);
    const settled = foldSettled && this.rise === targetRise;
    if (settled && !this.raised) { this.hide(); return; }
    const curlChanged = this.lift < .003 ? this.pose !== null : oldPos !== this.pos || oldLift !== this.lift;
    if (curlChanged) {
      this.pose = this.lift < .003 ? null : curlProfile(print.outline, this.pos, this.lift, this.lengths, 1 / aspect, print.center);
      this.paint();
    }
    if (!settled) this.frame = requestAnimationFrame(this.tick);
  };

  hide(stock?: HTMLElement) {
    if (!this.mount || stock && this.mount.stock !== stock) return;
    cancelAnimationFrame(this.frame); this.frame = 0; this.observer.disconnect();
    this.mount.stock.style.removeProperty("transform");
    delete this.mount.stock.dataset.paperLive; this.renderer?.canvas.remove(); this.mount = undefined;
  }

  dispose() {
    this.hide(); window.removeEventListener("resize", this.resize);
    this.renderer?.dispose(); this.renderer = undefined; this.prints.clear();
  }
}
