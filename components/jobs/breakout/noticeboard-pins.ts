import * as THREE from "three";
import { gsap } from "gsap";

const EDGE = .06;
const colors = ["#cb2623", "#1457bd", "#f6bb16"] as const;
const names = ["Red", "Blue", "Yellow"] as const;
// Offsets are in board units, so a bunch stays together on either shape of cork.
const bunches = [
  { right: false, bottom: false, pins: [[.09,.10,-31,0],[.20,.14,12,1],[.065,.219,34,2],[.175,.253,-15,0]] },
  { right: true, bottom: false, pins: [[.077,.112,-18,1],[.194,.089,29,2],[.151,.202,-43,0]] },
  { right: false, bottom: true, pins: [[.066,.117,11,2],[.156,.063,-30,0],[.186,.19,39,1]] },
  { right: true, bottom: true, pins: [[.083,.089,-36,0],[.206,.112,23,1],[.141,.215,-14,2]] },
] as const;

function turned(profile: number[][]) {
  return new THREE.LatheGeometry(profile.map(([radius, z]) => new THREE.Vector2(radius, z)), 20).rotateX(Math.PI / 2);
}

export class NoticeboardPins {
  private pins = bunches.flatMap(({ right, bottom, pins }) => pins.map(([x, y, angle, color]) =>
    ({ right, bottom, x, y, angle, color, u: 0, v: 0, placed: false, lift: 0 })));
  private buttons: HTMLButtonElement[] = [];
  private pose = new THREE.Object3D();
  private cap = new THREE.Vector3();
  private cameraX = 0;
  private cameraY = 0;
  private depth = 1;
  private width = 1;
  private height = 1;
  private px = 1;
  private detach?: () => void;
  readonly group = new THREE.Group();
  private heads = new THREE.InstancedMesh(turned([
    [0,.005],[.020,.005],[.023,.007],[.023,.011],[.021,.014],[.014,.016],
    [.011,.020],[.010,.029],[.012,.034],[.017,.036],[.018,.038],[.018,.043],[.016,.045],[0,.046],
  ]), new THREE.MeshStandardMaterial({ roughness: .28 }), this.pins.length);
  private needles = new THREE.InstancedMesh(turned([[0,-.023],[.0015,-.014],[.0015,.009]]),
    new THREE.MeshStandardMaterial({ color: 0xb5b9bd, metalness: .65, roughness: .26 }), this.pins.length);
  private shadows = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 20),
    new THREE.MeshBasicMaterial({ color: 0x422514, transparent: true, opacity: .20, depthWrite: false }), this.pins.length);

  constructor(private onPlacementChange: () => void) {
    this.group.name = "Pushpins";
    this.group.add(this.heads, this.needles, this.shadows);
    this.shadows.renderOrder = 1;
    this.pins.forEach((pin, i) => this.heads.setColorAt(i, new THREE.Color(colors[pin.color])));
    for (const mesh of [this.heads, this.needles, this.shadows]) mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.pose.rotation.order = "ZXY";
  }

  layout(corkWidth: number, corkHeight: number, pixelsPerUnit: number, depth: number) {
    const resized = this.width !== corkWidth - EDGE || this.height !== corkHeight - EDGE;
    if (!resized && this.px === pixelsPerUnit && this.depth === depth) return;
    this.width = corkWidth - EDGE;
    this.height = corkHeight - EDGE;
    this.px = pixelsPerUnit;
    this.depth = depth;
    if (!resized) return; // paintReader projects the buttons as the camera zooms.
    this.pins.forEach((pin, index) => {
      if (!pin.placed) {
        pin.u = pin.right ? 1 - pin.x / this.width : pin.x / this.width;
        pin.v = pin.bottom ? 1 - pin.y / this.height : pin.y / this.height;
      }
      this.position(index);
    });
    for (const mesh of [this.heads, this.needles, this.shadows]) {
      mesh.boundingSphere ??= new THREE.Sphere();
      mesh.boundingSphere.radius = Math.hypot(corkWidth, corkHeight) / 2 + .1;
    }
  }

  private position(index: number) {
    const { u, v, angle, lift } = this.pins[index];
    const x = (u - .5) * this.width, y = (.5 - v) * this.height;
    this.pose.scale.set(1, 1, 1);
    this.pose.rotation.set(-.47 - lift * .29, 0, THREE.MathUtils.degToRad(angle));
    this.pose.position.set(x, y, .015 + lift * .052);
    if (lift) {
      const cap = this.seatedOffset(index), raised = this.capAtLift(index, lift);
      const travel = (lift * .052 + raised.z - cap.z) / (this.depth - cap.z);
      this.pose.position.x += cap.x - raised.x + (this.cameraX - x - cap.x) * travel;
      this.pose.position.y += cap.y - raised.y + (-this.cameraY - y - cap.y) * travel;
    }
    this.pose.updateMatrix();
    this.heads.setMatrixAt(index, this.pose.matrix); this.needles.setMatrixAt(index, this.pose.matrix);
    this.heads.instanceMatrix.needsUpdate = this.needles.instanceMatrix.needsUpdate = true;
    this.pose.rotation.set(0, 0, -.24);
    this.pose.position.set(x + .006 + lift * .018, y - .004 - lift * .023, .016);
    this.pose.scale.set(.025 - lift * .006, .017 - lift * .004, 1);
    this.pose.updateMatrix(); this.shadows.setMatrixAt(index, this.pose.matrix); this.shadows.instanceMatrix.needsUpdate = true;
    this.positionButton(index);
  }

  // Project the seated grip, including perspective at the edges of the board.
  // Keeping that grip fixed through the lift prevents drift when the pin is reseated.
  private seatedOffset(index: number) {
    return this.capAtLift(index, 0, this.cap);
  }

  private raisedCap = new THREE.Vector3();
  private capAtLift(index: number, lift: number, out = this.raisedCap) {
    const a = THREE.MathUtils.degToRad(this.pins[index].angle), tilt = .47 + lift * .29, lean = .033 * Math.sin(tilt);
    return out.set(-Math.sin(a) * lean, Math.cos(a) * lean, .033 * Math.cos(tilt));
  }

  project(cameraX: number, cameraY: number) {
    this.cameraX = cameraX; this.cameraY = cameraY;
    this.buttons.forEach((_, index) => {
      if (this.pins[index].lift) this.position(index); else this.positionButton(index);
    });
  }

  covers(print: THREE.Object3D) {
    const cos = Math.cos(print.rotation.z), sin = Math.sin(print.rotation.z);
    return this.pins.some(({ u, v }) => {
      const x = (u - .5) * this.width - print.position.x, y = (.5 - v) * this.height - print.position.y;
      return Math.abs(x * cos + y * sin) < print.scale.x / 2 + .044 &&
        Math.abs(y * cos - x * sin) < print.scale.y / 2 + .044;
    });
  }

  private positionButton(index: number) {
    const button = this.buttons[index];
    if (!button) return;
    const { u, v } = this.pins[index], cap = this.seatedOffset(index), k = this.depth / (this.depth - cap.z);
    button.style.left = (this.cameraX + ((u - .5) * this.width + cap.x - this.cameraX) * k) * this.px + "px";
    button.style.top = (this.cameraY + ((v - .5) * this.height - cap.y - this.cameraY) * k) * this.px + "px";
  }

  private place(index: number, x: number, y: number) {
    const pin = this.pins[index], cap = this.seatedOffset(index), k = (this.depth - cap.z) / this.depth;
    pin.placed = true;
    pin.u = THREE.MathUtils.clamp(.5 + (this.cameraX + (x / this.px - this.cameraX) * k - cap.x) / this.width, 0, 1);
    pin.v = THREE.MathUtils.clamp(.5 + (this.cameraY + (y / this.px - this.cameraY) * k + cap.y) / this.height, 0, 1);
    this.position(index);
  }

  private lift(index: number, value: number) {
    gsap.to(this.pins[index], { lift: value, duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : .15,
      ease: "power2.out", overwrite: true, onUpdate: () => this.position(index) });
  }

  // The geometry stays in the scene. Buttons provide generous touch targets and keyboard input.
  setReader(layer: HTMLElement | null, stopPan: () => void, panBy: (dx: number, dy: number) => void) {
    this.detach?.();
    this.detach = undefined;
    const group = layer?.querySelector<HTMLElement>("[data-board-pins]"), region = layer?.parentElement;
    if (!layer || !group || !region) return;
    this.buttons = this.pins.map(({ color }, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.boardPin = String(index);
      button.setAttribute("aria-label", names[color] + " pushpin " + (index + 1));
      button.setAttribute("aria-describedby", group.getAttribute("aria-describedby")!);
      button.setAttribute("aria-pressed", "false");
      group.append(button);
      return button;
    });

    const controller = new AbortController();
    const capture = { signal: controller.signal, capture: true } as const;
    let held: { index: number; u: number; v: number; placed: boolean } | undefined;
    let drag: { id: number; x: number; y: number; moved: boolean; placing: boolean } | undefined;
    let gripX = 0, gripY = 0;
    const pick = (index: number) => {
      stopPan();
      const { u, v, placed } = this.pins[index];
      held = { index, u, v, placed };
      this.lift(index, 1);
      this.buttons[index].setAttribute("aria-pressed", "true");
      region.dataset.pinHeld = "";
      this.onPlacementChange();
    };
    const release = (restore = false) => {
      if (!held) return;
      const { index, u, v, placed } = held, button = this.buttons[index], id = drag?.id;
      if (restore) { Object.assign(this.pins[index], { u, v, placed }); this.position(index); }
      this.lift(index, 0);
      held = drag = undefined;
      button.setAttribute("aria-pressed", "false");
      delete region.dataset.pinHeld;
      this.onPlacementChange();
      if (id !== undefined && button.hasPointerCapture(id)) button.releasePointerCapture(id);
    };
    const underPointer = (event: PointerEvent) => {
      if (!held) return;
      const origin = layer.getBoundingClientRect();
      this.place(held.index, event.clientX - origin.left - gripX, event.clientY - origin.top - gripY);
    };
    const pinAt = (event: Event) => (event.target as HTMLElement).closest<HTMLButtonElement>("[data-board-pin]");

    region.addEventListener("pointerdown", event => {
      let button = pinAt(event);
      const placing = !!held;
      if ((!button && !held) || !event.isPrimary || event.button !== 0) return;
      event.preventDefault(); event.stopPropagation();
      if (!held && button) {
        // Touch hit areas can overlap in a bunch. Always pick the nearest physical cap.
        const origin = layer.getBoundingClientRect();
        const x = event.clientX - origin.left, y = event.clientY - origin.top;
        const distance = (b: HTMLElement) => Math.hypot(parseFloat(b.style.left) - x, parseFloat(b.style.top) - y);
        button = this.buttons.reduce((nearest, b) => distance(b) < distance(nearest) ? b : nearest, button);
        button.focus({ preventScroll: true });
        pick(Number(button.dataset.boardPin));
        const r = button.getBoundingClientRect();
        gripX = event.clientX - r.left - r.width / 2; gripY = event.clientY - r.top - r.height / 2;
      }
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, placing };
      this.buttons[held!.index].setPointerCapture(event.pointerId);
      if (placing) underPointer(event);
    }, capture);
    region.addEventListener("pointermove", event => {
      if (!held || !event.isPrimary || (drag && event.pointerId !== drag.id)) return;
      if (drag && !drag.moved) drag.moved = Math.hypot(event.clientX - drag.x, event.clientY - drag.y) >= (event.pointerType === "touch" ? 7 : 3);
      if (!drag || drag.moved || drag.placing) underPointer(event);
      event.stopPropagation();
    }, capture);
    region.addEventListener("pointerup", event => {
      if (!held || event.pointerId !== drag?.id) return;
      event.preventDefault(); event.stopPropagation();
      if (drag.moved || drag.placing) { underPointer(event); release(); }
      else {
        // A tap also works: lift on the first tap, place on the next.
        drag = undefined;
        this.buttons[held.index].releasePointerCapture(event.pointerId);
      }
    }, capture);
    const interrupt = (event: PointerEvent) => { if (drag?.id === event.pointerId) release(true); };
    region.addEventListener("pointercancel", interrupt, capture);
    region.addEventListener("lostpointercapture", interrupt, capture);
    group.addEventListener("focusin", event => {
      const button = pinAt(event);
      if (!button?.matches("[data-keyboard-navigation] :focus-visible")) return;
      const r = button.getBoundingClientRect(), view = region.getBoundingClientRect();
      if (r.top < view.top + 70 || r.bottom > view.bottom - 55 || r.left < view.left || r.right > view.right) {
        panBy(r.x + r.width / 2 - view.x - view.width / 2, r.y + r.height / 2 - view.y - view.height / 2);
      }
    }, capture);
    group.addEventListener("focusout", () => release(true), capture);
    group.addEventListener("keydown", event => {
      const button = pinAt(event);
      if (!button) return;
      const toggle = event.key === " " || event.key === "Enter";
      if (toggle && !event.repeat) {
        if (held) release(); else { pick(Number(button.dataset.boardPin)); gripX = gripY = 0; }
      } else if (held && event.key === "Escape") release(true);
      else if (held && event.key.startsWith("Arrow")) {
        const step = event.shiftKey ? 28 : 8;
        const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
        const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
        this.place(held.index, parseFloat(button.style.left) + dx, parseFloat(button.style.top) + dy);
      } else if (!toggle) return;
      event.preventDefault(); event.stopPropagation();
    }, capture);
    window.addEventListener("blur", () => release(true), capture);
    this.detach = () => { release(true); controller.abort(); group.replaceChildren(); this.buttons = []; };
  }

  dispose() {
    this.detach?.();
    gsap.killTweensOf(this.pins);
    for (const mesh of [this.heads, this.needles, this.shadows]) {
      mesh.geometry.dispose(); mesh.material.dispose(); mesh.dispose();
    }
  }
}
