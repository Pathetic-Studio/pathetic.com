import * as THREE from "three";
import type { Resource } from "./weapons";
import { buildWorkshopRat } from "./workshop-rat";
import { buildWorkshopSet } from "./workshop-terminal";
import { buildWorkshopElectricity } from "./workshop-electricity";

const workingYaw = Math.PI / 2;
const firstBlink = 1.45;
const blinkIntervals = [3.28, .21, 4.3, 2.94, 3.86];
export type RatSound = (kind: "reveal" | "teleport", point: THREE.Vector3) => void;

function loadWorkshopTexture(path: string, resources: Resource[]) {
  const tex = new THREE.Texture(),
    image = new Image();
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  image.onload = () => {
    tex.image = image;
    tex.needsUpdate = true;
  };
  image.src = path;
  resources.push(tex, {
    dispose: () => {
      image.onload = null;
    },
  });
  return tex;
}

export class MonitorWorkshop {
  readonly root = new THREE.Group();
  private operator: ReturnType<typeof buildWorkshopRat>;
  private electricity: ReturnType<typeof buildWorkshopElectricity>;
  private actors = new THREE.Group();
  private state: "hidden" | "watching" | "departing" | "gone" = "hidden";
  private seconds = 0;
  private blinkAt = firstBlink;
  private blinkIndex = 0;
  private yaw = 0;
  private pitch = 0;
  private eye = new THREE.Vector3();
  private aim = new THREE.Vector3();
  private shadow: THREE.Object3D | undefined;

  constructor(
    opening: THREE.Box3,
    resources: Resource[],
    private sound?: RatSound,
  ) {
    this.root.name = "Inside the CRT";
    this.root.position.set((opening.min.x + opening.max.x) / 2, opening.min.y + 0.04, opening.min.z);
    this.root.scale.setScalar(opening.max.x - opening.min.x);
    const texture = (file: string) => loadWorkshopTexture("/images/jobs-breakout/" + file, resources);
    buildWorkshopSet(this.root, resources, texture("rat-pants-screen.webp"));
    this.shadow = this.root.getObjectByName("Rat contact shadow");
    this.operator = buildWorkshopRat(
      texture("rat-coat.webp"),
      resources,
      this.root,
      loadWorkshopTexture("/images/header/pink-cap.webp", resources),
    );
    this.operator.rat.position.set(-0.155, 0.008, -0.245);
    this.operator.head.name = "Rat head";
    this.operator.head.rotation.order = "YXZ";
    this.actors.add(this.operator.rat);
    this.electricity = buildWorkshopElectricity(this.actors, resources, this.operator.rat);
    this.reset();
  }

  reveal() {
    if (this.state !== "hidden") return;
    this.state = "watching";
    this.root.visible = true;
    this.sound?.("reveal", this.operator.rat.getWorldPosition(this.eye));
  }

  teleport() {
    if (this.state !== "watching") return;
    this.state = "departing";
    this.seconds = 0;
    this.sound?.("teleport", this.operator.rat.getWorldPosition(this.eye));
  }

  breakHousing(surroundings: THREE.Object3D | null) {
    this.teleport();
    // The physical case disappears immediately. Complete the flash where the rat was.
    if (this.state === "departing" && surroundings) surroundings.attach(this.actors);
    this.root.visible = false;
  }

  update(dt: number, camera: THREE.Camera, reduced: boolean, pointer: THREE.Vector2 | null) {
    if (this.state === "hidden" || this.state === "gone") return;
    const t = (this.seconds += dt);
    const { rat, head, paws, ears } = this.operator;
    if (this.state === "departing") {
      this.electricity(t, reduced);
      rat.visible = t < .35;
      if (this.shadow) this.shadow.visible = rat.visible;
      if (t >= 0.55) {
        this.actors.visible = false;
        this.state = "gone";
      }
      return;
    }

    const blinkTime = t - this.blinkAt;
    if (blinkTime >= .24) {
      this.operator.setBlink(0);
      this.blinkAt = t + blinkIntervals[this.blinkIndex];
      this.blinkIndex = (this.blinkIndex + 1) % blinkIntervals.length;
    } else if (blinkTime >= 0) {
      const closure = THREE.MathUtils.smootherstep(blinkTime, 0, .068)
        * (1 - THREE.MathUtils.smootherstep(blinkTime, .107, .24));
      this.operator.setBlink(closure);
    }
    const tailPhase = ((t % 5.7) - .76) / 2.72;
    this.operator.tail.morphTargetInfluences![0] = reduced || tailPhase < 0 || tailPhase > 1
      ? 0 : Math.sin(Math.PI * tailPhase) ** 2 * (.82 + .18 * Math.cos(tailPhase*12));

    head.getWorldPosition(this.eye);
    if (pointer) {
      // Measure the cursor from the skull in units of the CRT opening. Even a
      // distant monitor gets the full gesture as the cursor crosses its glass.
      camera.updateWorldMatrix(true, false);
      this.aim.copy(this.eye).project(camera);
      this.aim.set(pointer.x, pointer.y, this.aim.z).unproject(camera);
    } else camera.getWorldPosition(this.aim);
    this.root.worldToLocal(this.aim).sub(this.root.worldToLocal(this.eye));
    // With the cursor outside, follow the viewer gently as the cabinet turns.
    if (!pointer) this.aim.normalize();
    const gazeX = pointer ? Math.tanh(this.aim.x / .21) : .45 * this.aim.x;
    const gazeY = pointer ? Math.tanh(this.aim.y / .14) : .65 * this.aim.y;
    // Keep the paws working; the neck provides almost all of the glance.
    const turn = -.67 + .40 * gazeX;
    const tilt = -.21 * gazeY;
    this.yaw = THREE.MathUtils.damp(this.yaw, turn, 7, dt);
    this.pitch = THREE.MathUtils.damp(this.pitch, tilt, 7.8, dt);
    rat.rotation.y = workingYaw + this.yaw * .08;
    head.rotation.y = this.yaw * .92;
    head.rotation.x = this.pitch;
    paws.forEach((arm, i) => {
      arm.rotation.x = reduced ? 0 : 0.035 * Math.sin(t * 13 + i * Math.PI);
      // Keep both paws at the keyboard when the shoulders turn toward the visitor.
      arm.rotation.y = -this.yaw * .08;
    });
    ears.forEach((ear, i) => {
      const phase = (t + i * 0.17) % 4.6;
      const flick = reduced || phase > 0.27 ? 0 : 0.12 * Math.sin(phase * 38) * Math.sin((phase * Math.PI) / 0.27);
      ear.rotation.x = -0.22 + flick;
    });
  }

  reset() {
    this.seconds = this.yaw = this.pitch = 0;
    this.blinkAt = firstBlink;
    this.blinkIndex = 0;
    this.state = "hidden";
    this.root.visible = false;
    this.root.add(this.actors);
    this.actors.position.set(0, 0, 0);
    this.actors.quaternion.identity();
    this.actors.scale.setScalar(1);
    this.actors.visible = true;
    const { rat, head, paws, ears } = this.operator;
    this.operator.setBlink(0);
    this.operator.tail.morphTargetInfluences![0] = 0;
    rat.visible = true;
    if (this.shadow) this.shadow.visible = true;
    rat.rotation.y = workingYaw;
    head.rotation.set(0, 0, 0);
    paws.forEach((arm) => {
      arm.rotation.x = 0;
      arm.rotation.y = 0;
    });
    ears.forEach((ear) => (ear.rotation.x = -0.22));
    this.electricity(-1, false);
  }
}
