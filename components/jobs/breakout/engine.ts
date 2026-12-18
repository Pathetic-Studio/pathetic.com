import * as THREE from "three";
import type { Body } from "cannon-es";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
import { OfficeDestruction, BREAKOUT_TARGET } from "./destruction";
import { OfficeEquipment } from "./office-equipment";
import { OfficeMonitor } from "./office-monitor";
import { buildEnvironment, createStarGeometry, terrainHeight } from "./environment";
import { createWeapon, fitPortfolioPistol, getGripDropNdc, hammerColliderParts, WEAPONS, type MeleeTool, type Resource, type WeaponId } from "./weapons";
import { LANDSCAPE_ARRIVAL_Z, LANDSCAPE_STAR_Z, LANDSCAPE_EYE_HEIGHT } from "./landscape";
import { CursorHammer } from "./melee";
import { WeaponPickup } from "./weapon-pickup";
import { StarBeam } from "./star-beam";
import { PhoneMemes } from "./phone-memes";
import { paperPlane, PlaneBlast } from "./paper-plane";
import { PrinterPizza, pizzaFinish } from "./printer-pizza";
import { CUP, LatteCup } from "./latte-cup";
import { LatteEffects } from "./latte-effects";
import { MatrixDeskModel } from "./matrix-desk-model";
import { MatrixOfficePaint } from "./matrix-office-paint";
import { matrixOfficeWaiting, showMatrixOffice, officePullbackProgress, officePaintProgress, matrixCityView, cancelMatrixOffice } from "@/lib/matrix-office-passage";
import { findToolLanding } from "./tool-landing";
import { takeOfficeRadio, windDownOfficeRadio } from "@/lib/office-radio";
import { OfficeImpactAudio } from "./office-impact-audio";
import { jobGridSlots, type JobGridSlot } from "./job-grid";
import { jobOverheadPlan, OVERHEAD_ROTATION, positionOverheadJobs } from "./job-overhead";
import { STAR_GLOW, createBreakoutStarGlowTexture, createBreakoutStarGlowMaterial, updateBreakoutStarAppearance } from "./star-appearance";
import { createBreakoutLighting } from "./lighting";
import { PigeonFlyby } from "./pigeon-flyby";
import { FieldNoticeboard } from "./noticeboard";
import { postingType, type PostingFilters } from "./noticeboard-postings";
import { STOP_AT_FIELD_BEFORE_BOARD, type BoardLocation } from "./noticeboard-location";
import type { JobsSceneJob } from "../jobs-office-scene";
import { resolveJobStarColor } from "../office-visuals";

export type Phase = "ready" | "office" | "escaping" | "landscape";
export type JobLayout = "free" | "grid" | "overhead";
export type BoardStage = "field" | "approaching" | "reading" | "leaving";
const isMeleeTool = (id: WeaponId | null): id is MeleeTool => id === "hammer" || id === "bat";
const isHiddenTool = (id: WeaponId): id is "star" | "pizza" | "plane" => id === "star" || id === "pizza" || id === "plane";
const FLAT_STAR_ROTATION = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
export type BreakoutState = { phase: Phase; weapon: WeaponId | null; drawerMode: boolean; availableTools: WeaponId[]; destroyed: number; prompt: string; locked: boolean; boardStage: BoardStage };
type Callbacks = { entry(): BoardLocation; ready(): void; openDrawer(): void; update(state: BreakoutState): void; job(job: JobsSceneJob): void; error(): void };
type Effect = { mesh: THREE.Mesh; velocity: THREE.Vector3; life: number; total: number };
type DeskTool = { id: WeaponId; root: THREE.Group; hit: THREE.Mesh; home: THREE.Vector3; body?: Body; height: number; pickedUp?: boolean };
type ReturningTool = { start: number; from: THREE.Vector3; to: THREE.Vector3; rotation: THREE.Quaternion; rest: THREE.Quaternion; duration?: number; arc?: number };
type JobStar = { mesh: THREE.Mesh<THREE.ExtrudeGeometry, THREE.MeshBasicMaterial>; glow: THREE.Sprite; job: JobsSceneJob; home: THREE.Vector3; origin: THREE.Vector3; velocity: THREE.Vector3; outsideTime: number; recovering: boolean; label: HTMLButtonElement | null; included: boolean; layoutIndex: number; reveal: number; hover: number; baseColor: THREE.Color };
type StarDrag = { star: JobStar; pointerId: number; x: number; y: number; threshold: number; moved: boolean; plane: THREE.Plane; offset: THREE.Vector3; sampleTime: number };

export class BreakoutEngine {
  private deskModel: MatrixDeskModel;
  private cityProp?: { body: Body; home: THREE.Vector3 };
  private deskLoading = false;
  private deskReady = false;
  private entryPaint?: MatrixOfficePaint;
  private landscapeWarmupPending = false;
  private meadowRequested = false;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(65, 1, 0.06, 450);
  private physics: OfficeDestruction;
  private equipment: OfficeEquipment;
  private radioPlaying = false;
  private radioManuallyPaused = false;
  private radioSound: HTMLAudioElement;
  private stopRadioWindDown?: () => void;
  private impactAudio = new OfficeImpactAudio();
  private resources: Resource[] = [];
  private shaderWarmups = new Set<Promise<unknown>>();
  private environment: ReturnType<typeof buildEnvironment>;
  private lighting: ReturnType<typeof createBreakoutLighting>;
  private reflectionsReady: Promise<void>;
  private pigeon: PigeonFlyby;
  private tools: DeskTool[] = [];
  private computer: OfficeMonitor | null = null;
  private pendingDrops = new Map<Body, { home: THREE.Vector3; delay: number }>();
  private instructionsCleared = false;
  private drawerEntry: { elapsed: number; settleUntil: number } | "pickup" | null = null;
  private held = new THREE.Group();
  private weaponScene = new THREE.Scene();
  private weaponCamera = new THREE.PerspectiveCamera(55, 1, .03, 10);
  private hammer: CursorHammer;
  private pickup = new WeaponPickup();
  private phoneMemes: PhoneMemes;
  private pizza?: PrinterPizza;
  private sliceFinish?: ReturnType<typeof pizzaFinish>;
  private glassesBody?: Body;
  private ceilingFlights = new Map<Body, {
    root: THREE.Object3D; from: THREE.Vector3; to: THREE.Vector3; elapsed: number; plane: boolean;
  }>();
  private ceilingVersion = 0;
  private plane?: ReturnType<typeof paperPlane>;
  private planeAvailable = false;
  private planeBlast?: PlaneBlast;
  private radioStar?: DeskTool & { body: Body };
  private latte: LatteCup;
  private latteEffects: LatteEffects;
  private latteTool!: DeskTool;
  private lattePose = new THREE.Matrix4();
  private returningTools = new Map<DeskTool, ReturningTool>();
  private officeGrab: { pointerId: number; x: number; y: number; distance: number; carryDistance: number; moved: boolean } | null = null;
  private grabTarget = new THREE.Vector3();
  private officeCursor: "default" | "pointer" | "grab" | "crosshair" = "default";
  private officePickRay = new THREE.Ray();
  private officePickRevision = -1;
  private officePick?: THREE.Intersection;
  private pickupDestination = new THREE.Matrix4();
  private toolModels = new Map<WeaponId, THREE.Group>();
  private stars: JobStar[] = [];
  private starGroup = new THREE.Group();
  private board?: FieldNoticeboard;
  private boardOpen = false;
  private boardReader: HTMLElement | null = null;
  private get escapeToBoard() { return !!this.board && !STOP_AT_FIELD_BEFORE_BOARD; }
  private jobLayout: JobLayout = "free";
  private overhead = jobOverheadPlan(0, 1, 1);
  private overheadScroll = -1;
  private meadowScroll = -1;
  private viewTravel: {
    start: number; position: THREE.Vector3; clearance: number; rotation: THREE.Quaternion; boardBlend: number; boardPath?: THREE.CatmullRomCurve3;
    stars: { position: THREE.Vector3; rotation: THREE.Quaternion; scale: number }[];
  } | null = null;
  private viewBlend = 1;
  private cameraGoal = new THREE.Vector3();
  private layoutEuler = new THREE.Euler();
  private cameraOrientation = new THREE.Quaternion();
  private jobFilter: string | null = null;
  private hoveredStar: JobStar | null = null;
  private labelHover: JobStar | null = null;
  private gridSlots: JobGridSlot[] = [];
  private gridTarget = new THREE.Vector3();
  private starDrag: StarDrag | null = null;
  private corpsePointer: number | null = null;
  private effects: Effect[] = [];
  private effectGeometry = new THREE.IcosahedronGeometry(1, 0);
  private effectMaterial = new THREE.MeshBasicMaterial({ color: 0xffdd85, transparent: true, depthWrite: false });
  private dustMaterial = new THREE.MeshBasicMaterial({ color: 0xe6dec6, transparent: true, opacity: 0.6, depthWrite: false });
  private flashInstances = new THREE.InstancedMesh(this.effectGeometry, this.effectMaterial, 96);
  private dustInstances = new THREE.InstancedMesh(this.effectGeometry, this.dustMaterial, 96);
  private ray = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private pointerInside = false;
  private vegetationPointer = new THREE.Vector2();
  private vegetationPointerActive = false;
  private vegetationPointerRevision = 0;
  private vegetationRay = new THREE.Raycaster();
  private previousVegetationRay = new THREE.Raycaster();
  private previousVegetationPointer = new THREE.Vector2();
  private hasVegetationSample = false;
  private aim = new THREE.Vector3();
  private movement = new THREE.Vector2();
  private player = new THREE.Vector3(0, 2.85, 2.6);
  private parallax = new THREE.Vector2();
  private weaponRay = new THREE.Raycaster();
  private weaponAim = new THREE.Vector3();
  private weaponRotation = new THREE.Quaternion();
  private gunClearanceRay = new THREE.Raycaster();
  private gunClearancePoint = new THREE.Vector2();
  private gunRetraction = 0;
  private keys = new Set<string>();
  private phase: Phase = "ready";
  private weapon: WeaponId | null = null;
  private disposed = false;
  private paused = false;
  private active = false;
  private starBeam?: StarBeam;
  private starTip = new THREE.Vector3();
  private shooting = false;
  private firingPointer: number | null = null;
  private dragging = false;
  private dragPointer: number | null = null;
  private touchedHeldTool: WeaponId | null = null;
  private dragX = 0;
  private dragY = 0;
  private dragDistance = 0;
  private lastShot = -10;


  private equipStart = -10;
  private landscapeArrival = -1;
  private recoil = 0;
  private yaw = 0;
  private pitch = -0.2;
  private time = 0;
  private lastTime = 0;
  private frame = 0;
  private raf = 0;
  private fpsSamples: number[] = [];
  private framesSinceHud = 0;
  private escapeStart = 0;
  private escapePath: THREE.CatmullRomCurve3 | null = null;
  private escapeQuaternion = new THREE.Quaternion();
  private autoDemolition: { start: number; step: number } | null = null;
  private resizeObserver: ResizeObserver;
  private cleanup: (() => void)[] = [];
  private lastState = "";
  private compact: boolean;
  private usingRoomResolution = false;
  private lowRoomResolution = false;
  private roomSampleSeconds = 0;
  private roomSampleFrames = 0;
  private lastIdlePaint = -Infinity;
  private lastReelFrame = -1;
  private lastIdleView = new THREE.Matrix4();
  private drawerMode = false;
  private reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor(private host: HTMLElement, private jobs: JobsSceneJob[], private callbacks: Callbacks, radioSource: string, presentation: "noticeboard" | "stars") {
    this.compact = matchMedia("(pointer: coarse)").matches || host.clientWidth < 800;
    this.camera.fov = this.compact ? 78 : 62;
    this.renderer = new THREE.WebGLRenderer({ antialias: !this.compact, alpha: false, powerPreference: "high-performance" });
    this.radioSound = takeOfficeRadio(radioSource);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;
    this.renderer.domElement.setAttribute("aria-label", "Interactive office. Drag loose items, or pick up a desk tool using the mouse, touch or keys 1 to 5. The iPhone shoots memes. The latte shoots its ice, then its straw, then the cup. Swing the bat at the copier. Select the radio with an empty hand to stop or play it, or smash it to stop the music. Right-click, press Q, or tap with two fingers to drop a tool.");
    this.renderer.domElement.tabIndex = 0;
    host.prepend(this.renderer.domElement);
    this.scene.background = new THREE.Color(0xc6d2d1);
    this.scene.fog = new THREE.Fog(0x9fc4df, 140, 700);
    this.lighting = createBreakoutLighting(this.scene, this.resources, this.compact);
    // This cube-UV atlas is the prefiltered RoomEnvironment used by both scenes.
    // Baking it once saves a sequence of offscreen GPU passes on every visit.
    this.reflectionsReady = new HDRLoader().loadAsync("/images/jobs-breakout/office-reflections.hdr").then(texture => {
      if (this.disposed) { texture.dispose(); return; }
      texture.mapping = THREE.CubeUVReflectionMapping;
      this.scene.environment = this.weaponScene.environment = texture;
      this.resources.push(texture);
    }).catch(() => { /* The office fixtures still light the room if the reflection map is unavailable. */ });
    this.scene.environmentIntensity = .14;
    this.physics = new OfficeDestruction(this.scene, this.compact ? 48 : 80, this.impactAudio);
    this.environment = buildEnvironment(this.scene, this.physics, this.resources, this.compact, this.jobs, this.ceilingDrop);
    this.deskModel = new MatrixDeskModel(this.environment.office.layout.tableY, this.resources, matrixCityView());
    this.resources.push(this.deskModel);
    this.scene.add(this.deskModel.root);
    this.phoneMemes = new PhoneMemes(this.scene, this.resources);
    this.latte = new LatteCup(this.resources);
    this.latteEffects = new LatteEffects(this.scene, this.resources, this.compact, this.latte);
    this.lighting.attachFixtures(this.environment.fixtures);
    this.player.set(0, 2.85, this.compact ? 4 : 2.6);
    this.camera.position.copy(this.player); this.camera.rotation.order = "YXZ"; this.scene.add(this.camera);
    this.weaponScene.environmentIntensity = .35;
    this.weaponScene.add(new THREE.HemisphereLight(0xfff2da, 0x45443b, .65));
    const weaponLight = new THREE.DirectionalLight(0xfff2da, 1.7); weaponLight.position.set(-2, 4, 2); this.weaponScene.add(weaponLight);
    this.weaponCamera.add(this.held); this.weaponScene.add(this.weaponCamera); this.held.visible = false;
    this.hammer = new CursorHammer(this.scene, this.physics, this.resources, () => this.checkEscape());
    this.resources.push(this.effectGeometry, this.effectMaterial, this.dustMaterial);
    this.pigeon = new PigeonFlyby(this.scene, this.renderer, this.resources, terrainHeight, this.compileScene,
      (cue, position) => this.impactAudio.pigeon(cue, position));
    for (const batch of [this.flashInstances, this.dustInstances]) {
      batch.count = 1; batch.setMatrixAt(0, new THREE.Matrix4().makeScale(0, 0, 0));
      batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage); batch.frustumCulled = false;
      this.scene.add(batch); this.resources.push(batch);
    }
    this.equipment = new OfficeEquipment(this.scene, this.physics, this.resources, this.environment.office.layout.tableY, this.revealRadioStar, this.revealPizza);
    this.buildTools();
    if (presentation === "stars") this.buildJobs();
    else {
      const z = LANDSCAPE_STAR_Z - 1.25;
      this.board = new FieldNoticeboard(jobs, terrainHeight, z, LANDSCAPE_ARRIVAL_Z, this.resources);
      this.environment.landscape.root.add(this.board.root);
      this.board.root.visible = false;
    }
    this.bindEvents();
    this.resizeObserver = new ResizeObserver(this.resize); this.resizeObserver.observe(host); this.resize();
    this.raf = requestAnimationFrame(this.animate);
    void this.prepare();
    if (process.env.NODE_ENV === "development") {
      (host as HTMLElement & { breakoutSnapshot?: () => unknown }).breakoutSnapshot = this.snapshot;
    }
  }

  private revealPizza = (position: THREE.Vector3, rotation: THREE.Quaternion, velocity: THREE.Vector3) => {
    if (!this.pizza) {
      this.pizza = new PrinterPizza(this.scene, this.physics, this.resources,
        (kind, point) => this.impactAudio.food(kind, point), this.sliceFinish ??= pizzaFinish(this.resources));
      const { root, body, held, hit } = this.pizza;
      this.tools.push({ id: "pizza", root, body, hit, home: position.clone(), height: .046, pickedUp: true });
      this.toolModels.set("pizza", held);
    }
    this.pizza.reveal(position, rotation, velocity);
    this.emit();
  };

  private ceilingDrop = (item: "glasses" | "plane" | "nest", origin: THREE.Vector3) => {
    if (this.phase !== "office" || this.autoDemolition) return;
    if (item === "nest") {
      this.impactAudio.action("nest", origin);
      return;
    }
    if (item === "glasses") {
      void this.dropGlasses(origin);
      return;
    }
    if (!this.plane) {
      this.plane = paperPlane(this.scene, this.physics, this.resources);
      const { root, body, hit, held } = this.plane;
      this.tools.push({ id: "plane", root, body, hit, home: origin.clone(), height: 0.068, pickedUp: true });
      this.toolModels.set("plane", held);
    }
    this.planeAvailable = true;
    this.guideCeilingDrop(this.plane.body, origin, true);
    this.emit();
  };

  private async dropGlasses(origin: THREE.Vector3) {
    if (!this.glassesBody) {
      const version = this.ceilingVersion;
      const model = await new GLTFLoader().loadAsync("/models/jobs-breakout/glasses.glb").catch(() => null);
      if (!model) return;
      if (this.disposed || version !== this.ceilingVersion) {
        this.disposeObject(model.scene);
        return;
      }
      model.scene.name = "Pathetic glasses";
      model.scene.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return;
        child.castShadow = child.receiveShadow = true;
        this.resources.push(child.geometry, child.material);
      });
      this.scene.add(model.scene);
      const half = new THREE.Box3().setFromObject(model.scene).getSize(new THREE.Vector3()).multiplyScalar(0.5);
      this.glassesBody = this.physics.addProp(model.scene, half, 0.21, undefined, "metal");
    }
    this.guideCeilingDrop(this.glassesBody, origin, false);
  }

  // Give the tile debris a head start. Otherwise it can swat the reward
  // behind the rear partition where it can never be reached from the desk.
  private guideCeilingDrop(body: Body, from: THREE.Vector3, plane: boolean) {
    const root = this.physics.props.find((p) => p.body === body)!.object;
    this.physics.setPropEnabled(body, false);
    const to = plane ? new THREE.Vector3(1.46, 1.84, -1.92) : new THREE.Vector3(-1.42, 1.98, -0.12);
    root.visible = true;
    root.position.copy(from);
    this.ceilingFlights.set(body, { root, from, to, elapsed: 0, plane });
  }

  private updateCeilingDrops(dt: number) {
    for (const [body, flight] of this.ceilingFlights) {
      const { root, from, to, plane } = flight;
      const t = Math.min(1, (flight.elapsed += dt) / (plane ? 1.08 : 0.74));
      const arc = Math.sin(t * Math.PI);
      root.position.lerpVectors(from, to, 1 - (1 - t) ** 1.4);
      root.position.y = THREE.MathUtils.lerp(from.y, to.y, t * t);
      root.position.x += (plane ? 0.62 : 0.27) * arc;
      if (plane) root.rotation.set(0.22 + arc * 0.26, 2.48 + 0.9 * t, -0.52 * Math.sin(t * Math.PI * 2));
      else root.rotation.set(0.16 + Math.PI * 2 * t, 0.36 * arc, -0.3 * arc);
      if (t < 1) continue;
      this.ceilingFlights.delete(body);
      this.physics.releaseProp(
        body,
        root.position,
        root.quaternion,
        1,
        new THREE.Vector3(0, plane ? -1.4 : -4.1, 0.16),
      );
      body.angularVelocity.set(plane ? 0.42 : 1.6, plane ? 0.2 : -0.3, 0);
    }
  }

  private resetCeilingDrops() {
    this.ceilingVersion++;
    this.ceilingFlights.clear();
    this.planeAvailable = false;
    if (this.glassesBody) this.physics.setPropEnabled(this.glassesBody, false);
    if (this.plane) this.physics.setPropEnabled(this.plane.body, false);
    this.planeBlast?.reset();
    this.environment.office.files.reset();
  }

  private revealRadioStar = (position: THREE.Vector3, rotation: THREE.Quaternion, velocity: THREE.Vector3) => {
    this.breakRadio();
    if (!this.radioStar) {
      const color = resolveJobStarColor("yellow");
      const geometry = createStarGeometry();
      geometry.scale(.356, .356, .356);
      const face = new THREE.MeshBasicMaterial({ color, toneMapped: false });
      const edge = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: .18, roughness: .4, metalness: .18 });
      const glowMap = createBreakoutStarGlowTexture();
      const halo = createBreakoutStarGlowMaterial(glowMap, color);
      const proxy = new THREE.MeshBasicMaterial({ visible: false });
      this.resources.push(geometry, face, edge, glowMap, halo, proxy);
      const art = new THREE.Group(), star = new THREE.Mesh(geometry, [face, edge]), glow = new THREE.Sprite(halo);
      star.castShadow = true; glow.scale.setScalar(.356 * STAR_GLOW.scale); glow.position.z = -.03;
      glow.raycast = () => {};
      art.add(star, glow);
      const held = art.clone(true);
      held.rotation.y = -.28;
      const root = new THREE.Group(), hit = new THREE.Mesh(geometry, proxy);
      root.name = "Radio job star"; hit.userData.pickupProxy = true;
      root.add(art, hit); root.traverse(child => { child.userData.weapon = "star"; });
      this.scene.add(root);
      geometry.computeBoundingBox();
      const half = geometry.boundingBox!.getSize(new THREE.Vector3()).multiplyScalar(.5);
      const body = this.physics.addProp(root, half, .24, undefined, "metal");
      this.radioStar = { id: "star", root, hit, body, home: position.clone(), height: half.y * 2, pickedUp: true };
      this.tools.push(this.radioStar); this.toolModels.set("star", held);
    }
    this.physics.releaseProp(this.radioStar.body, position, rotation, 1, velocity);
    this.radioStar.body.angularVelocity.set(-2.4, .31, -.78);
    this.emit();
  };

  private get starAvailable() { return !!this.radioStar && !this.equipment.radioIntact; }

  private hideRadioStar() {
    if (this.radioStar) this.physics.setPropEnabled(this.radioStar.body, false);
  }

  private buildTools() {
    const hitGeometry = new THREE.BoxGeometry(0.78, 0.45, 0.9), hitMaterial = new THREE.MeshBasicMaterial({ visible: false }); this.resources.push(hitGeometry, hitMaterial);
    WEAPONS.forEach((weapon) => {
      if (isHiddenTool(weapon.id)) return;
      if (weapon.id === "latte") {
        const root = new THREE.Group(); root.name = "Iced latte";
        root.position.copy(this.latteHome());
        root.add(this.latte.art); this.scene.add(root);
        const held = this.latte.art.clone(true); held.rotation.set(.12, .14, -.11);
        const hitShape = new THREE.CylinderGeometry(CUP.top + .018, CUP.bottom + .014, CUP.half * 2 + .02, 14);
        this.resources.push(hitShape);
        const hit = new THREE.Mesh(hitShape, hitMaterial); root.add(hit);
        const body = this.physics.addProp(root, new THREE.Vector3(CUP.top, CUP.half, CUP.top), .46,
          { topRadius: CUP.top, bottomRadius: CUP.bottom });
        root.traverse(child => { child.userData.weapon = weapon.id; });
        this.latteTool = { id: weapon.id, root, body, hit, home: root.position.clone(), height: CUP.half * 2 };
        this.tools.push(this.latteTool); this.toolModels.set(weapon.id, held);
        return;
      }
      if (weapon.id === "phone") {
        const { root, body, held } = this.environment.office.phone;
        const hit = new THREE.Mesh(hitGeometry, hitMaterial);
        hit.scale.set(.275 / .78, .055 / .45, .465 / .9); root.add(hit);
        root.traverse(child => { child.userData.weapon = "phone"; });
        this.tools.push({ id: weapon.id, root, body, hit, home: root.position.clone(), height: .032 });
        this.toolModels.set(weapon.id, held);
        return;
      }
      const root = new THREE.Group();
      root.position.copy(this.deskToolPosition(weapon.id));
      const held = createWeapon(weapon.id, this.resources);
      const art = held.clone(true); this.layOnDesk(art, weapon.id); root.add(art);
      const hit = new THREE.Mesh(hitGeometry, hitMaterial); hit.userData.weapon = weapon.id; root.add(hit); this.scene.add(root);
      this.tools.push({ id: weapon.id, root, hit, home: root.position.clone(), height: 0 });
      this.toolModels.set(weapon.id, held);
    });
    for (const tool of this.tools) tool.hit.userData.pickupProxy = true;
  }

  private deskToolPosition(id: WeaponId) {
    // Keep the gun's whole collider clear of the CRT so its entry drop cannot
    // catch the monitor and kick sideways.
    const placements = this.compact ? [[1.08, -1.90], [-.86, -2.12]] : [[1.08, -1.90], [-1.58, -.45]];
    const bat = this.compact ? [-1.22, -.42] : [-1.48, -1.02];
    const [x, z] = id === "bat" ? bat : placements[id === "hammer" ? 1 : 0];
    return new THREE.Vector3(x, this.environment.office.layout.tableY + .025, z);
  }

  private latteHome() {
    // The gap beside the CRT leaves both the hammer and speaker cones exposed in portrait.
    return new THREE.Vector3(this.compact ? .84 : -.68,
      this.environment.office.layout.tableY + CUP.half + .006, this.compact ? -1.79 : -1.25);
  }

  private layOnDesk(model: THREE.Group, id: WeaponId) {
    model.rotation.order = "YXZ";
    if (isMeleeTool(id)) model.rotation.set(Math.PI / 2, id === "bat" ? 1.31 : .08, 0);
    else model.rotation.set(0, Math.PI / 2 - .18, -Math.PI / 2);
    model.scale.setScalar(id === "pistol" ? 1.06 : id === "bat" ? 1 : .78);
    const bounds = new THREE.Box3().setFromObject(model);
    model.position.x -= (bounds.min.x + bounds.max.x) / 2;
    model.position.y -= bounds.min.y;
    model.position.z -= (bounds.min.z + bounds.max.z) / 2;
  }

  private addToolBody(tool: DeskTool) {
    if (tool.body) return;
    tool.root.position.copy(this.deskToolPosition(tool.id));
    const art = tool.root.children.find(child => child !== tool.hit)!;
    art.updateWorldMatrix(true, true);
    const bounds = new THREE.Box3().setFromObject(art), size = bounds.getSize(new THREE.Vector3());
    const center = tool.root.worldToLocal(bounds.getCenter(new THREE.Vector3()));
    // Give the display a centred rigid body while keeping its feet exactly
    // on the tabletop. The pickup proxy follows the same physical transform.
    art.position.sub(center); tool.root.position.add(center);
    tool.height = size.y;
    tool.hit.position.set(0, 0, 0);
    tool.hit.scale.set(Math.max(.18, size.x) / .78, Math.max(.12, size.y) / .45, Math.max(.18, size.z) / .9);
    tool.home.copy(tool.root.position);
    tool.body = this.physics.addProp(tool.root, size.multiplyScalar(.5).max(new THREE.Vector3(.025, .025, .025)), tool.id === "hammer" ? 2.3 : .9,
      isMeleeTool(tool.id) ? hammerColliderParts(art) : undefined, tool.id === "bat" ? "wood" : "metal");
    tool.root.traverse(child => { child.userData.weapon = tool.id; });
  }

  private resetToolPositions(untouchedOnly = false) {
    this.tools.forEach(tool => {
      if (isHiddenTool(tool.id)) return;
      if (tool.id === "phone") tool.home.z = this.compact ? -.89 : .38;
      else if (tool.id === "latte") tool.home.copy(this.latteHome());
      else {
        tool.home.copy(this.deskToolPosition(tool.id));
        tool.home.y += tool.height / 2;
      }
      if (untouchedOnly && tool.pickedUp) return;
      if (tool.body) this.physics.moveProp(tool.body, tool.home, true);
      else tool.root.position.copy(tool.home);
    });
  }

  private queueDrop(body: Body, home: THREE.Vector3, delay = .08) {
    const inRoom = (this.phase === "ready" || this.phase === "office") && !this.autoDemolition;
    const immediate = this.reducedMotion && !this.drawerEntry;
    this.physics.setPropEnabled(body, inRoom && immediate);
    if (!inRoom) return;
    if (immediate) this.physics.moveProp(body, home);
    else this.pendingDrops.set(body, { home, delay });
  }

  private beginToolDrop() {
    this.pendingDrops.clear();
    this.drawerEntry = this.drawerMode ? { elapsed: 0, settleUntil: 0 } : null;
    this.latteTool.root.traverse(part => { part.userData.weapon = "latte"; });
    if (this.computer) this.queueDrop(this.computer.body, this.computer.home, .20);
    if (this.cityProp) this.queueDrop(this.cityProp.body, this.cityProp.home, .11);
    this.tools.forEach((tool, index) => {
      tool.pickedUp = isHiddenTool(tool.id);
      if (!tool.body || tool.pickedUp) tool.root.visible = false;
      else this.queueDrop(tool.body, tool.home, .14 + index * .09);
    });
  }

  finishInstructions(gesture: boolean) {
    this.instructionsCleared = true;
    if (gesture) this.resumeSceneMedia(true);
  }

  cancelDrawerEntry() {
    this.drawerEntry = null;
  }

  private updateToolDrop(dt: number) {
    if (!this.pendingDrops.size && !this.drawerEntry) return;
    if (this.phase !== "office" || this.autoDemolition) {
      this.pendingDrops.clear(); this.drawerEntry = null; return;
    }
    if (!this.drawerMode) this.drawerEntry = null;
    // Stream models behind the instructions, but start their stagger on dismissal.
    const entry = this.drawerEntry;
    if (entry && (!this.instructionsCleared || this.entryPaint)) return;
    for (const [body, drop] of this.pendingDrops) {
      drop.delay -= dt;
      if (!this.reducedMotion && drop.delay > 0) continue;
      this.pendingDrops.delete(body);
      this.physics.setPropEnabled(body, true);
      this.physics.moveProp(body, this.reducedMotion ? drop.home : drop.home.clone().add(new THREE.Vector3(0, .40, 0)));
      if (entry && entry !== "pickup" && !this.reducedMotion) entry.settleUntil = this.time + .42;
    }
    if (!entry) return;
    if (entry === "pickup") {
      if (this.pickup.active) return;
      this.drawerEntry = null;
      if (this.weapon) this.callbacks.openDrawer();
      return;
    }
    entry.elapsed += dt;
    // A delayed model can still join the desk later. Don't stall the whole introduction.
    if (this.pendingDrops.size || this.time < entry.settleUntil || (!this.deskReady && entry.elapsed < 2)) return;
    this.drawerEntry = null;
    if (this.weapon || this.dragging || this.officeGrab) return;
    this.equip(this.tools.some(tool => tool.id === "hammer" && tool.body) ? "hammer" : "bat");
    if (this.weapon) this.drawerEntry = "pickup";
  }

  private async loadPistol() {
    try {
      const model = await new GLTFLoader().loadAsync("/models/jobs-breakout/pistol.glb");
      if (this.disposed) { this.disposeObject(model.scene); return; }
      // Track the source once: the display and held copies share these resources.
      model.scene.traverse(child => {
        if (!(child instanceof THREE.Mesh)) return;
        this.resources.push(child.geometry);
        for (const m of Array.isArray(child.material) ? child.material : [child.material]) {
          this.resources.push(m); Object.values(m).forEach(v => { if (v instanceof THREE.Texture) this.resources.push(v); });
        }
      });
      const template = fitPortfolioPistol(model.scene, this.resources);
      const tool = this.tools[0], old = tool.root.children[0]; tool.root.remove(old);
      const deskModel = createWeapon("pistol", this.resources, template); this.layOnDesk(deskModel, "pistol"); tool.root.add(deskModel);
      const heldModel = createWeapon("pistol", this.resources, template); this.toolModels.set("pistol", heldModel);
      if (this.weapon === "pistol") { this.held.clear(); this.held.add(heldModel); }
    } catch { /* The geometric pistol remains usable if a model download fails. */ }
  }

  private async loadHammer() {
    try {
      const model = await new GLTFLoader().loadAsync("/models/jobs-breakout/workshop-claw-hammer.glb");
      if (this.disposed) { this.disposeObject(model.scene); return; }
      // The static textured asset is shared by its desk, pickup and cursor
      // copies. The existing procedural version remains the loading fallback.
      const owned = new Set<Resource>();
      model.scene.traverse(object => {
        if (!(object instanceof THREE.Mesh)) return;
        owned.add(object.geometry);
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
          owned.add(material);
          for (const value of Object.values(material)) if (value instanceof THREE.Texture) owned.add(value);
        }
      });
      this.resources.push(...owned);
      const tool = this.tools.find(item => item.id === "hammer")!;
      const previous = tool.root.children.find(child => child !== tool.hit); if (previous) tool.root.remove(previous);
      const deskModel = createWeapon("hammer", this.resources, model.scene); this.layOnDesk(deskModel, "hammer"); tool.root.add(deskModel);
      this.toolModels.set("hammer", createWeapon("hammer", this.resources, model.scene));
      this.hammer.setModel(model.scene);
    } catch { /* Keep the usable procedural hammer if the asset is unavailable. */ }
  }

  private async loadComputer() {
    const model = await new GLTFLoader().loadAsync("/desktop-flow/stack-toy/computer.glb");
    if (this.disposed) { this.disposeObject(model.scene); return; }
    this.computer = new OfficeMonitor(model.scene, this.environment.computerMount, this.environment.office.layout, this.physics, this.resources,
      (cue, position) => this.impactAudio.rat(cue, position), this.compact);
  }

  private compileScene = (scene: THREE.Object3D, camera: THREE.Camera, target?: THREE.Scene) => {
    const pending = this.renderer.compileAsync(scene, camera, target);
    this.shaderWarmups.add(pending);
    void pending.then(() => this.shaderWarmups.delete(pending), () => this.shaderWarmups.delete(pending));
    return pending;
  };

  private async warmLandscapePrograms() {
    if (this.disposed) return;
    const landscape = this.environment.landscape.root;
    if (this.board) this.board.root.visible = true;
    // The exposed doorway sees these surfaces under office lights first.
    const officePrograms = this.compileScene(landscape, this.camera, this.scene);
    if (this.board) this.board.root.visible = this.physics.exteriorOpen || this.phase === "landscape" || this.phase === "escaping";
    await officePrograms;
    if (this.disposed) return;
    this.lighting.update(LANDSCAPE_ARRIVAL_Z);
    try {
      // compileAsync submits the programs synchronously, then polls the GPU.
      // Restore the actual lights before the next visible frame.
      if (this.board) this.board.root.visible = true;
      return this.compileScene(landscape, this.camera, this.scene);
    } finally {
      if (this.board) this.board.root.visible = this.physics.exteriorOpen || this.phase === "landscape" || this.phase === "escaping";
      this.lighting.update(this.camera.position.z, this.physics.broken, this.physics.shadowsMoving);
    }
  }

  private whenIdle(task: () => void) {
    const run = () => { if (!this.disposed) task(); };
    if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(run, { timeout: 650 });
    else window.setTimeout(run, 32);
  }

  // Load one hidden surface at a time. Uploading all the grass maps together
  // on the first wall hit cost more than a frame even after shader compilation.
  private async prepareTextures(textures: Iterable<THREE.Texture | void>) {
    for (const texture of textures) {
      if (!texture || !(texture.image instanceof HTMLImageElement)) continue;
      if (this.disposed || this.phase !== "office") return;
      try {
        await texture.image.decode();
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
        if (this.disposed || this.phase !== "office") return;
        this.renderer.initTexture(texture);
      } catch { /* The regular render path can still upload a late image. */ }
    }
  }

  private requestMeadow() {
    if (this.meadowRequested) return;
    this.meadowRequested = true;
    this.whenIdle(() => {
      const landscape = this.environment.landscape;
      void landscape.ready.then(textures => {
        if (this.disposed || this.phase !== "office" || this.physics.exteriorOpen) return;
        void this.compileScene(landscape.root, this.camera, this.scene);
        void this.prepareTextures(textures);
      });
    });
  }

  private async streamDeskItems() {
    if (this.disposed || this.deskLoading || this.phase !== "office") return;
    this.deskLoading = true;
    const loadTool = async (id: "hammer" | "pistol", loading: Promise<void>) => {
      await loading;
      if (this.disposed) return;
      const tool = this.tools.find(item => item.id === id)!;
      this.addToolBody(tool);
      this.queueDrop(tool.body!, tool.home);
      this.emit();
    };
    await Promise.all([
      loadTool("hammer", this.loadHammer()),
      loadTool("pistol", this.loadPistol()),
      this.loadComputer().then(() => {
        if (this.disposed || !this.computer) return;
        this.queueDrop(this.computer.body, this.computer.home);
        // Direct entry streams the CRT after the room warmup. Compile the hidden
        // workshop during idle time so the first glass impact doesn't stall.
        this.whenIdle(() => {
          if (this.phase !== "office" || !this.computer || this.computer.broken) return;
          const mount = this.environment.computerMount;
          void this.compileScene(mount, this.camera, this.scene);
          if (this.computer.glassShard) void this.compileScene(this.computer.glassShard, this.camera, this.scene);
          const maps = new Set<THREE.Texture>();
          mount.traverse(child => {
            if (child instanceof THREE.Mesh && child.material.map) maps.add(child.material.map);
          });
          void this.prepareTextures(maps);
        });
        if (this.phase === "office" && !this.autoDemolition && !this.paused && !document.hidden) this.computer.play();
      }).catch(error => console.warn("Could not load the office monitor", error)),
      this.deskModel.ready.then(loaded => {
        if (!loaded || this.disposed) return;
        const root = this.deskModel.root;
        this.cityProp = { body: this.physics.addProp(root, this.deskModel.half, .95), home: root.position.clone() };
        this.queueDrop(this.cityProp.body, this.cityProp.home);
      }),
    ]);
    this.deskReady = true;
  }

  private async openDirectEntry() {
    this.deskModel.root.visible = false;
    const bat = this.tools.find(tool => tool.id === "bat")!;
    this.addToolBody(bat);
    this.beginToolDrop();
    if (this.board && this.callbacks.entry().view !== "office") {
      await this.environment.landscape.ready;
      if (this.disposed) return;
    }
    const entry = this.callbacks.entry();
    if (this.board && entry.view !== "office") {
      this.restoreBoardLocation(entry);
    } else {
      this.environment.landscape.update(0, false);
      this.starGroup.visible = false;
      if (this.board) this.board.root.visible = false;
      this.camera.rotation.set(this.pitch, this.yaw, 0);
      this.lighting.update(this.camera.position.z, this.physics.broken, true);
    }
    this.renderer.autoClear = true;
    this.renderer.render(this.scene, this.camera);
    this.renderer.domElement.dataset.firstFrame = "true";
    if (this.phase === "ready") this.start();
    this.callbacks.ready();
    // Yield the room frame to the browser before fetching and assembling the desk models.
    this.scheduleDeskItems();
  }

  private scheduleDeskItems() {
    if (this.deskLoading || this.phase !== "office") return;
    requestAnimationFrame(() => { void this.streamDeskItems().catch(error => console.warn("Could not finish loading the desk", error)); });
  }

  private async prepare() {
    try {
      await Promise.all([this.lighting.ready, this.reflectionsReady]);
      if (this.disposed) return;
      const initialView = this.callbacks.entry().view;
      if (initialView === "office") this.whenIdle(() => { this.sliceFinish ??= pizzaFinish(this.resources); });
      const city = matrixCityView();
      if (initialView === "office" && !this.reducedMotion && matrixOfficeWaiting() && city) {
        this.entryPaint = new MatrixOfficePaint(this.renderer, this.deskModel.root.position, city);
      }
      if (!this.entryPaint) {
        await this.openDirectEntry();
        return;
      }
      this.deskLoading = true;
      const roomAssets = Promise.all([
        this.deskModel.ready, this.loadComputer().catch(error => console.warn("Could not load the office monitor", error)),
        this.loadPistol(), this.loadHammer(), this.environment.office.ready,
        this.compileScene(this.entryPaint.scene, this.entryPaint.camera),
      ]);
      // Warm the small sound bank alongside the models. A first-tap auto
      // demolition should not have to wait for an audio download.
      if (initialView === "office" && !this.paused && !document.hidden) this.impactAudio.prepare();
      await roomAssets;
      if (this.disposed) return;
      this.deskReady = true;
      if (this.deskModel.root.visible) this.physics.addProp(this.deskModel.root, this.deskModel.half, .95);
      this.tools.forEach(tool => this.addToolBody(tool));
      const entry = this.callbacks.entry();
      if (this.board && entry.view !== "office") {
        this.restoreBoardLocation(entry);
        this.renderer.autoClear = true;
        this.renderer.render(this.scene, this.camera);
        this.renderer.domElement.dataset.firstFrame = "true";
        this.callbacks.ready();
        return;
      }
      if (this.entryPaint) {
        this.environment.landscape.update(0, false);
        this.starGroup.visible = false;
        this.lighting.update(this.camera.position.z);
        await this.entryPaint.warmRoom(this.renderer, this.scene, this.camera, this.compileScene, "travel");
        if (this.disposed) return;
      }
      this.environment.landscape.update(0, false);
      if (this.board) this.board.root.visible = false;
      this.hammer.setActive(true);
      this.held.visible = true;
      this.toolModels.forEach(model => this.held.add(model));
      this.physics.setFracturePrewarm(true);
      this.lighting.update(this.camera.position.z);
      await Promise.all([
        this.entryPaint
          ? this.entryPaint.warmRoom(this.renderer, this.scene, this.camera, this.compileScene, "office")
          : this.compileScene(this.scene, this.camera),
        this.compileScene(this.weaponScene, this.weaponCamera),
        this.entryPaint && this.compileScene(this.deskModel.stage, this.deskModel.camera),
      ]);
      if (this.disposed) return;
      // compileAsync does not allocate shadow targets or submit the driver's
      // first draw. One small tile uploads the same geometry and textures
      // without shading a whole landscape that no one can see yet.
      const renderer = this.renderer;
      const originalScissor = renderer.getScissor(new THREE.Vector4());
      const originalScissorTest = renderer.getScissorTest();
      const warmFrame = (scene: THREE.Scene, camera: THREE.Camera) => {
        renderer.setScissor(0, 0, 32, 32);
        renderer.setScissorTest(true);
        try { renderer.render(scene, camera); }
        finally { renderer.setScissor(originalScissor); renderer.setScissorTest(originalScissorTest); }
      };
      this.landscapeWarmupPending = !this.compact;
      if (!this.disposed) {
        // Upload fracture buffers before the first interaction.
        this.renderer.autoClear = true;
        warmFrame(this.scene, this.camera);
        this.renderer.autoClear = false; this.renderer.clearDepth();
        warmFrame(this.weaponScene, this.weaponCamera);
        this.physics.setFracturePrewarm(false);
        this.held.clear(); this.held.visible = false; this.hammer.setActive(false);
        this.syncEffects();
        this.beginToolDrop();
        this.environment.landscape.update(0, false);
        if (this.board) this.board.root.visible = false;
        this.lighting.invalidate();
        this.lighting.update(this.camera.position.z, this.physics.broken, true);
        this.camera.rotation.set(this.pitch, this.yaw, 0);
        // Reveal only the ordinary office, never the hidden compilation frame.
        this.renderer.autoClear = true;
        if (this.entryPaint && matrixOfficeWaiting()) {
          this.entryPaint.draw(this.renderer, this.scene, this.deskModel.entryCamera(0, this.camera), 0, this.deskModel);
          this.entryPaint.markFirstFrame(this.renderer);
        } else {
          this.entryPaint?.dispose(); this.entryPaint = undefined;
          this.renderer.render(this.scene, this.camera);
        }
        const latest = this.callbacks.entry();
        if (this.board && latest.view !== "office") this.restoreBoardLocation(latest);
        else this.start();
        this.callbacks.ready();
      }
    } catch { if (!this.disposed) this.callbacks.error(); }
  }

  private jobHome(index: number, count = this.jobs.length) {
    const x = (index - (count - 1) / 2) * 5, z = LANDSCAPE_STAR_Z - (index % 2) * 2;
    const portrait = this.compact && this.host.clientWidth < this.host.clientHeight * .85;
    // Three full-size stars need a second row in portrait so their labels
    // remain separate. Keep the desktop spread and the existing single role.
    const lift = portrait && count === 3 && index === 1 ? 3.2 : 0;
    return new THREE.Vector3(x, terrainHeight(x, z) + 2.7 + lift, z);
  }

  private buildJobs() {
    this.scene.add(this.starGroup);
    const geometry = createStarGeometry(); this.resources.push(geometry);
    const glowTexture = createBreakoutStarGlowTexture(); this.resources.push(glowTexture);
    this.jobs.forEach((job, i) => {
      const color = resolveJobStarColor(job.starColor);
      const material = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, toneMapped: false }); this.resources.push(material);
      const mesh = new THREE.Mesh(geometry, material); mesh.scale.setScalar(1.8);
      mesh.position.copy(this.jobHome(i)); mesh.userData.job = job;
      const glowMaterial = createBreakoutStarGlowMaterial(glowTexture, color);
      this.resources.push(glowMaterial);
      const glow = new THREE.Sprite(glowMaterial); glow.scale.setScalar(mesh.scale.x * STAR_GLOW.scale);
      this.starGroup.add(mesh, glow); this.stars.push({ mesh, glow, job, home: mesh.position.clone(), origin: mesh.position.clone(), velocity: new THREE.Vector3(), outsideTime: 0, recovering: false, label: null, included: true, layoutIndex: i, reveal: 1, hover: 0, baseColor: material.color.clone() });
    });
  }

  private sizeDrawingBuffer(width: number, height: number) {
    if (!width || !height) return;
    this.lastIdlePaint = -Infinity;
    this.usingRoomResolution = this.compact && this.phase !== "landscape";
    let maxRatio = this.compact ? 1.5 : 1.75;
    let pixelBudget = this.compact ? 1_400_000 : 3_000_000;
    if (this.usingRoomResolution) {
      maxRatio = this.lowRoomResolution ? .85 : 1.25;
      pixelBudget = this.lowRoomResolution ? 550_000 : 850_000;
    }
    const ratio = Math.min(devicePixelRatio, maxRatio, Math.sqrt(pixelBudget / (width * height)));
    this.renderer.setDrawingBufferSize(width, height, ratio);
  }

  private updateRoomResolution(dt: number) {
    if (!this.compact) return;
    if (this.usingRoomResolution !== (this.phase !== "landscape")) {
      this.roomSampleFrames = this.roomSampleSeconds = 0;
      this.sizeDrawingBuffer(this.host.clientWidth, this.host.clientHeight);
    }
    if (this.phase !== "office" || this.entryPaint) return;
    this.roomSampleFrames++;
    this.roomSampleSeconds += Math.min(dt, .1);
    if (this.roomSampleSeconds < (this.lowRoomResolution ? 8 : 1.5)) return;
    const frameTime = this.roomSampleSeconds / this.roomSampleFrames;
    this.roomSampleFrames = this.roomSampleSeconds = 0;
    // A steady 30 Hz display keeps its detail. Reduce only after sustained
    // missed frames, and require several smooth seconds before increasing it.
    const lower = this.lowRoomResolution ? frameTime >= .019 : frameTime > .041;
    if (lower !== this.lowRoomResolution) {
      this.lowRoomResolution = lower;
      this.sizeDrawingBuffer(this.host.clientWidth, this.host.clientHeight);
    }
  }

  private resize = () => {
    this.finishCorpseDrag(false); this.pigeon.resetContacts();
    const { clientWidth: width, clientHeight: height } = this.host;
    if (!width || !height || this.disposed) return;
    const touch = matchMedia("(pointer: coarse)").matches;
    this.drawerMode = touch || width <= 1024;
    const compact = touch || width < 800;
    if (compact !== this.compact) {
      this.compact = compact;
      this.camera.fov = this.phase === "landscape" ? 60 : compact ? 78 : 62;
      if (this.phase === "ready" || (this.phase === "office" && !this.weapon && !this.physics.broken)) this.player.set(0, 2.85, compact ? 4 : 2.6);
      if (!this.physics.broken) this.resetToolPositions(true);
    }
    this.sizeDrawingBuffer(width, height);
    this.camera.aspect = width / height; this.camera.updateProjectionMatrix();
    if (this.board) {
      const bottomInset = this.drawerMode ? parseFloat(getComputedStyle(this.host).scrollPaddingBottom) || 0 : 0;
      this.board.resize(width, height, 60, touch, bottomInset);
    }
    if (this.phase === "escaping" && this.escapeToBoard && this.board && this.escapePath) {
      this.board.cameraPosition(this.escapePath.points[this.escapePath.points.length - 1]);
      this.escapePath.updateArcLengths();
    }
    // A held item and its desk copy share projection and physical dimensions through handoff.
    this.weaponCamera.aspect = width / height; this.weaponCamera.fov = this.compact ? 78 : 62; this.weaponCamera.updateProjectionMatrix();
    this.refreshJobLayout();
    this.stars.forEach(star => {
      if (this.jobLayout === "free" && !this.viewTravel && star.included) star.mesh.position.copy(star.home);
      star.velocity.set(0, 0, 0);
    });
    if (this.phase === "landscape" && this.jobLayout === "free" && !this.viewTravel) {
      this.finishStarDrag(false); this.finishCorpseDrag(false);
      this.stars.forEach(star => {
        this.constrainStar(star.mesh.position); star.velocity.set(0, 0, 0);
        star.home.copy(star.origin); this.constrainStar(star.home);
        star.outsideTime = 0; star.recovering = false;
      });
    }
  };

  private listen(target: EventTarget, type: string, listener: EventListener, options?: AddEventListenerOptions) {
    target.addEventListener(type, listener, options); this.cleanup.push(() => target.removeEventListener(type, listener, options));
  }

  private updatePointer(event: Pick<PointerEvent, "clientX" | "clientY">) {
    if (document.pointerLockElement === this.renderer.domElement) { this.pointer.set(0, 0); return; }
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
    this.host.style.setProperty("--aim-x", `${(this.pointer.x + 1) * 50}%`);
    this.host.style.setProperty("--aim-y", `${(1 - this.pointer.y) * 50}%`);
  }

  private updateVegetationPointer(event: PointerEvent) {
    const canvas = this.renderer.domElement;
    const overCanvas = event.target === canvas || canvas.hasPointerCapture(event.pointerId);
    const wasActive = this.vegetationPointerActive;
    this.vegetationPointerActive = this.phase === "landscape" && overCanvas && !this.boardOpen && !this.starDrag && !this.pigeon.isCorpseDragging && !document.pointerLockElement;
    if (!this.vegetationPointerActive) return;
    const rect = canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width * 2 - 1, y = 1 - (event.clientY - rect.top) / rect.height * 2;
    if (!wasActive || Math.abs(x - this.vegetationPointer.x) + Math.abs(y - this.vegetationPointer.y) > 1e-7) this.vegetationPointerRevision++;
    this.vegetationPointer.set(x, y);
    this.vegetationPointerActive = Math.abs(this.vegetationPointer.x) <= 1 && Math.abs(this.vegetationPointer.y) <= 1;
  }

  private constrainStar(position: THREE.Vector3, scale = 1.8, ground = true) {
    this.camera.updateMatrixWorld();
    const projected = position.clone().project(this.camera);
    const right = new THREE.Vector3(.6 * scale, 0, 0).applyQuaternion(this.camera.quaternion).add(position).project(this.camera);
    const bobMargin = this.reducedMotion ? 0 : .2 * scale;
    const up = new THREE.Vector3(0, 1.12 / 1.8 * scale + bobMargin, 0).applyQuaternion(this.camera.quaternion).add(position).project(this.camera);
    const radiusX = Math.abs(right.x - projected.x), radiusY = Math.abs(up.y - projected.y);
    const edgeX = Math.max(.08, 1 - radiusX - .06);
    projected.x = THREE.MathUtils.clamp(projected.x, -edgeX, edgeX);
    projected.y = THREE.MathUtils.clamp(projected.y, -1 + radiusY + 170 / this.host.clientHeight, 1 - radiusY - 180 / this.host.clientHeight);
    position.copy(projected.unproject(this.camera));
    if (ground) position.y = Math.max(position.y, terrainHeight(position.x, position.z) + 1.15 + bobMargin);
  }

  private beginStarDrag(event: PointerEvent) {
    if (this.phase !== "landscape" || document.pointerLockElement || (event.pointerType !== "touch" && event.button !== 0)) return false;
    this.targetRay();
    const hit = this.ray.intersectObjects(this.stars.filter(star => star.included).map(star => star.mesh), false)[0];
    const star = this.stars.find(item => item.mesh === hit?.object);
    if (!star) return false;
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(this.camera.getWorldDirection(new THREE.Vector3()), star.mesh.position);
    const point = this.ray.ray.intersectPlane(plane, new THREE.Vector3());
    if (!point) return false;
    star.velocity.set(0, 0, 0); star.outsideTime = 0; star.recovering = false;
    this.starDrag = { star, pointerId: event.pointerId, x: event.clientX, y: event.clientY, threshold: event.pointerType === "touch" ? 10 : 6, moved: false, plane, offset: star.mesh.position.clone().sub(point), sampleTime: performance.now() };
    this.renderer.domElement.setPointerCapture(event.pointerId);
    this.renderer.domElement.style.cursor = "grabbing";
    event.preventDefault();
    return true;
  }

  private moveStarDrag(event: PointerEvent) {
    const drag = this.starDrag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) >= drag.threshold) drag.moved = true;
    if (!drag.moved) return;
    this.updatePointer(event); this.targetRay();
    const point = this.ray.ray.intersectPlane(drag.plane, new THREE.Vector3());
    if (!point) return;
    point.add(drag.offset); this.constrainStar(point, drag.star.mesh.scale.x, this.jobLayout === "free");
    // Sample real movement only: pointerup often repeats the final coordinates.
    // It must not erase the velocity just before the throw.
    if (point.distanceToSquared(drag.star.mesh.position) > .000001) {
      const now = performance.now();
      drag.star.velocity.copy(point).sub(drag.star.mesh.position).divideScalar(Math.max(.016, (now - drag.sampleTime) / 1000));
      drag.sampleTime = now;
      drag.star.mesh.position.copy(point);
    }
    event.preventDefault();
  }

  private finishStarDrag(open: boolean) {
    const drag = this.starDrag; if (!drag) return;
    this.starDrag = null;
    if (open && drag.moved && performance.now() - drag.sampleTime < 120) {
      drag.star.velocity.multiplyScalar(1.18);
      // Match the office release, including the smaller touch throw limit.
      drag.star.velocity.clampLength(0, this.compact ? 12 : 22);
    } else drag.star.velocity.set(0, 0, 0);
    const canvas = this.renderer.domElement;
    if (canvas.hasPointerCapture(drag.pointerId)) canvas.releasePointerCapture(drag.pointerId);
    this.updateCursor();
    if (open && !drag.moved && this.active && !this.paused && this.phase === "landscape") this.openJob(drag.star.job);
  }

  private beginCorpseDrag(event: PointerEvent) {
    if (this.phase !== "landscape" || document.pointerLockElement || (event.pointerType !== "touch" && event.button !== 0)) return false;
    this.targetRay();
    const id = this.pigeon.hitCorpse(this.ray);
    if (id === null || !this.pigeon.beginCorpseDrag(id, this.ray, this.camera)) return false;
    this.corpsePointer = event.pointerId;
    this.renderer.domElement.setPointerCapture(event.pointerId);
    this.vegetationPointerActive = false;
    this.updateCursor(); event.preventDefault();
    return true;
  }

  private moveCorpseDrag(event: PointerEvent) {
    if (event.pointerId !== this.corpsePointer) return;
    this.updatePointer(event); this.targetRay(); this.pigeon.moveCorpseDrag(this.ray);
    event.preventDefault();
  }

  private finishCorpseDrag(throwIt: boolean) {
    const pointerId = this.corpsePointer;
    this.corpsePointer = null;
    this.pigeon.endCorpseDrag(throwIt);
    const canvas = this.renderer.domElement;
    if (pointerId !== null && canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
  }

  private updateStarMotion(star: JobStar, index: number, dt: number) {
    const slot = this.gridSlots[star.layoutIndex];
    star.reveal = this.reducedMotion ? Number(star.included) : THREE.MathUtils.damp(star.reveal, Number(star.included), 12, dt);
    star.mesh.visible = star.glow.visible = star.reveal > .005;
    const unitsPerPixel = 12 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) / this.host.clientHeight;
    const groundSlot = this.jobLayout === "overhead" ? this.overhead.slots[star.layoutIndex] : null;
    const targetScale = (groundSlot?.scale ?? (this.jobLayout === "grid" && slot ? slot.size * unitsPerPixel / 1.07 : 1.8)) * star.reveal;
    const start = this.viewTravel?.stars[index];
    star.mesh.scale.setScalar(start ? THREE.MathUtils.lerp(start.scale, targetScale, this.viewBlend) :
      this.reducedMotion || groundSlot ? targetScale : THREE.MathUtils.damp(star.mesh.scale.x, targetScale, 8, dt));
    if (!star.included) return;
    if (this.starDrag?.star === star) return;
    const position = star.mesh.position, velocity = star.velocity;
    if (groundSlot) {
      if (start) position.lerpVectors(start.position, groundSlot.position, this.viewBlend);
      else position.copy(groundSlot.position);
      return;
    }
    if (this.jobLayout === "grid" && slot && this.phase === "landscape") {
      // A camera-aligned plane keeps all four columns readable after a pan or
      // resize. The stars remain 3D, clickable and draggable over the meadow.
      this.gridTarget.set((slot.x - this.host.clientWidth / 2) * unitsPerPixel,
        (this.host.clientHeight / 2 - slot.y) * unitsPerPixel, -6).applyMatrix4(this.camera.matrixWorld);
      if (start) position.lerpVectors(start.position, this.gridTarget, this.viewBlend);
      else if (this.reducedMotion) position.copy(this.gridTarget);
      else {
        velocity.multiplyScalar(Math.exp(-8 * dt));
        position.addScaledVector(velocity, dt).lerp(this.gridTarget, 1 - Math.exp(-7 * dt));
      }
      return;
    }
    const bob = this.reducedMotion ? 0 : Math.sin(this.time * 1.15 + index) * .1;
    if (this.phase !== "landscape") { position.y = star.home.y + bob; return; }
    if (start) {
      this.gridTarget.copy(star.home); this.gridTarget.y += bob;
      position.lerpVectors(start.position, this.gridTarget, this.viewBlend);
      return;
    }
    // A touch swipe can turn the camera away from the original home. As in
    // the office, recover into the current view rather than an unseen spot.
    const home = star.home.clone(), homeProjection = home.clone().project(this.camera);
    if (homeProjection.z < -1 || homeProjection.z > 1) {
      home.copy(this.camera.getWorldDirection(new THREE.Vector3())).multiplyScalar(10).add(this.camera.position);
    }
    this.constrainStar(home);
    const targetY = home.y + bob;
    const safe = position.clone(); this.constrainStar(safe);
    const projected = position.clone().project(this.camera);
    const outside = safe.distanceToSquared(position) > .0025 || projected.z > 1 || projected.z < -1;
    star.outsideTime = outside ? star.outsideTime + dt : 0;
    if (star.outsideTime > .32) star.recovering = true;
    // Same vertical spring and free drift as the original office. A thrown
    // star keeps its original home so it can always return from the edges.
    const steps = Math.max(1, Math.ceil(dt * 60)), step = dt / steps;
    for (let i = 0; i < steps; i++) {
      if (star.recovering) {
        const returnTarget = home.clone(); returnTarget.y = targetY;
        const acceleration = returnTarget.sub(position).multiplyScalar(12).addScaledVector(velocity, -(this.compact ? 5.8 : 3.4));
        velocity.addScaledVector(acceleration, step);
      } else velocity.y += ((targetY - position.y) * 5.2 - velocity.y * 1.55) * step;
      velocity.multiplyScalar(Math.pow(.88, step));
      position.addScaledVector(velocity, step);
      const floor = terrainHeight(position.x, position.z) + 1.15;
      if (position.y < floor) { position.y = floor; velocity.y = Math.abs(velocity.y) * .35; }
    }
    if (star.outsideTime > 2) {
      position.lerp(home, 1 - Math.exp(-dt * 5));
      velocity.multiplyScalar(Math.exp(-dt * 8));
    }
    if (star.recovering && Math.hypot(position.x - home.x, position.z - home.z) < .03 && Math.hypot(velocity.x, velocity.z) < .05 && Math.abs(position.y - targetY) < .3) {
      // Finish the return before restoring free drift. Even a small leftover
      // horizontal velocity otherwise carries a filtered job metres away.
      star.recovering = false; velocity.x = 0; velocity.z = 0;
    }
  }

  private endLookDrag() {
    const pointerId = this.dragPointer;
    this.dragging = false; this.dragPointer = null; this.dragDistance = 0;
    this.touchedHeldTool = null;
    const canvas = this.renderer.domElement;
    if (pointerId !== null && canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
  }

  resumeSceneMedia(gesture = false) {
    if (this.phase === "ready" || this.paused || this.disposed || document.hidden) return;
    this.impactAudio.prepare(gesture, this.phase === "landscape");
    if (this.phase !== "office" || this.autoDemolition) return;
    this.computer?.play();
    if (!this.equipment.radioIntact || this.radioManuallyPaused || this.radioSound.error || !this.radioSound.paused) return;
    // A direct visit can require a gesture. Input retries the same recording.
    void this.radioSound.play().catch(() => {});
  }

  private pauseOfficeMedia(keepImpacts = false) {
    if (!keepImpacts) this.impactAudio.quiet();
    this.computer?.pause();
    if (!(keepImpacts && this.stopRadioWindDown)) this.pauseRadio();
  }

  private pauseRadio() {
    this.stopRadioWindDown?.();
    this.radioSound.pause();
    this.radioPlaying = false;
    this.equipment.updateRadioWaves(false, 0);
  }

  private breakRadio() {
    if (this.stopRadioWindDown) return;
    if (!this.radioPlaying || this.radioSound.paused || this.radioSound.muted || !this.radioSound.volume) {
      this.pauseRadio();
      return;
    }
    this.radioPlaying = false;
    this.equipment.updateRadioWaves(false, 0);
    this.stopRadioWindDown = windDownOfficeRadio(this.radioSound, () => { this.stopRadioWindDown = undefined; });
  }

  private tuneRadio() {
    this.radioManuallyPaused = !this.radioManuallyPaused;
    if (this.radioManuallyPaused) this.pauseRadio();
    else this.resumeSceneMedia();
  }

  private beginOfficeGrab(event: PointerEvent) {
    if (this.phase !== "office" || this.autoDemolition || this.weapon || event.button !== 0) return false;
    const hit = this.pickOfficeItem();
    if (!hit || hit.object.userData.weapon || this.equipment.isRadio(hit.object) || !this.physics.beginGrab(hit.object, hit.point)) return false;
    this.grabTarget.copy(hit.point);
    this.officeGrab = {
      pointerId: event.pointerId, x: event.clientX, y: event.clientY, distance: hit.distance,
      carryDistance: Math.max(.6, hit.distance - Math.min(1.35, hit.distance * .2)), moved: false,
    };
    this.renderer.domElement.setPointerCapture(event.pointerId);
    this.updateCursor(); event.preventDefault(); return true;
  }

  private finishOfficeGrab(audible = false) {
    if (!this.officeGrab) return;
    if (audible && this.officeGrab.moved) {
      this.impactAudio.action(this.physics.grabbedOnSupport ? "setdown" : "release", this.grabTarget);
    }
    const id = this.officeGrab.pointerId;
    this.officeGrab = null; this.physics.endGrab();
    const canvas = this.renderer.domElement;
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    this.updateCursor();
  }

  private bindEvents() {
    // Direct board visits can reach the meadow before the browser grants audio playback.
    const unlockField = () => { if (this.phase === "landscape") this.resumeSceneMedia(true); };
    this.listen(window, "pointerup", unlockField, { capture: true });
    this.listen(window, "keydown", unlockField, { capture: true });
    this.listen(this.radioSound, "playing", () => {
      this.radioPlaying = !this.radioSound.paused && !this.radioManuallyPaused && this.equipment.radioIntact;
    });
    for (const event of ["pause", "waiting", "seeking", "ended", "emptied", "error"]) {
      this.listen(this.radioSound, event, () => { this.radioPlaying = false; this.equipment.updateRadioWaves(false, 0); });
    }
    const canvas = this.renderer.domElement;
    this.listen(canvas, "contextmenu", e => {
      e.preventDefault();
      // A second mouse button does not dispatch pointerdown while the first
      // is held. Also release here so right-click works during firing/swinging.
      if (this.phase === "office" && this.weapon && (e as PointerEvent).pointerType !== "touch") this.dropTool();
    });
    this.listen(this.host, "pointerover", ((event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      this.labelHover = this.stars.find(star => star.included && star.label === event.target) ?? null;
      this.updateCursor();
    }) as EventListener);
    this.listen(this.host, "pointerout", ((event: PointerEvent) => {
      if (this.labelHover?.label === event.target) { this.labelHover = null; this.updateCursor(); }
    }) as EventListener);
    this.listen(canvas, "pointerleave", () => { this.vegetationPointerActive = false; this.pointerInside = false; this.updateCursor(); });
    this.listen(canvas, "pointerleave", ((event: PointerEvent) => {
      // The job card is part of this view: crossing onto it should not recenter
      // the camera before the next pointer move over its text or buttons.
      const overJob = this.phase === "landscape" && event.relatedTarget instanceof Element && event.relatedTarget.closest("[data-active-job]");
      if (!overJob && event.pointerType !== "touch" && !this.dragging && !this.starDrag && !this.pigeon.isCorpseDragging && !document.pointerLockElement) {
        this.pointer.set(0, 0); this.host.style.setProperty("--aim-x", "50%"); this.host.style.setProperty("--aim-y", "50%");
      }
    }) as EventListener);
    this.listen(canvas, "pointerdown", ((e: PointerEvent) => {
      if (e.pointerType === "touch" && !e.isPrimary && this.phase === "office" && this.weapon && !this.paused) {
        this.endLookDrag(); this.dropTool(); e.preventDefault(); return;
      }
      // A mouse pointerdown starts a new button sequence. An interrupted look
      // gesture must not swallow this click if its release never reached us.
      if (e.pointerType !== "touch" && this.dragging) this.endLookDrag();
      if (!this.active || this.paused || this.phase === "escaping" || this.starDrag || this.pigeon.isCorpseDragging || this.dragging || this.officeGrab) return;
      if (e.button === 2 && this.phase === "office" && this.weapon) {
        e.preventDefault(); this.dropTool(); return;
      }
      this.pointerInside = true; this.updatePointer(e); canvas.focus({ preventScroll: true });
      this.updateVegetationPointer(e);
      // Let the native scroller distinguish a pan from a tap, including when
      // a gesture starts directly on a star.
      if (this.jobLayout === "overhead" || this.boardOpen || this.viewTravel) return;
      if (e.button === 0 && e.pointerType !== "touch") this.resumeSceneMedia(true);
      if (this.beginStarDrag(e) || this.beginCorpseDrag(e) || this.beginOfficeGrab(e)) return;
      const officeTouch = e.pointerType === "touch" && this.phase === "office";
      this.touchedHeldTool = officeTouch && this.drawerMode && this.hitHeldTool() ? this.weapon : null;
      // An empty hand or a tap on the held model needs tap detection on release.
      // Anywhere else in the room, start the action immediately, like a mouse press.
      if ((e.pointerType === "touch" && (!officeTouch || !this.weapon || this.touchedHeldTool)) || e.button === 2) {
        this.dragging = true; this.dragPointer = e.pointerId; this.dragX = e.clientX; this.dragY = e.clientY; this.dragDistance = 0; canvas.setPointerCapture(e.pointerId); return;
      }
      if (e.button === 0) {
        if (officeTouch) e.preventDefault();
        const equipped = this.weapon;
        this.interact();
        // Picking a tool up is one action; it must not also fire it.
        if (this.phase === "office" && !this.autoDemolition && this.weapon && equipped === this.weapon) {
          this.shooting = true; this.firingPointer = e.pointerId;
          if (officeTouch || this.weapon === "star") canvas.setPointerCapture(e.pointerId);
        }
      }
    }) as EventListener);
    this.listen(canvas, "click", ((event: MouseEvent) => {
      if (this.jobLayout !== "overhead" || !this.active || this.paused) return;
      this.updatePointer(event); this.targetRay();
      const hit = this.ray.intersectObjects(this.stars.filter(star => star.included).map(star => star.mesh), false)[0];
      if (hit) this.openJob(hit.object.userData.job);
    }) as EventListener);
    this.listen(canvas, "mousedown", ((e: MouseEvent) => {
      // Pressing left while right is held emits mousedown, not pointerdown.
      // Keep the flying bird clickable during right-button camera control.
      if (e.button !== 0 || !(e.buttons & 2) || !this.dragging || this.phase !== "landscape" || this.paused || !this.active) return;
      this.pointerInside = true; this.updatePointer(e); this.interact(); e.preventDefault();
    }) as EventListener);
    this.listen(window, "pointermove", ((e: PointerEvent) => {
      if (!this.active || this.paused) return;
      if (this.dragging && e.pointerId === this.dragPointer && e.pointerType !== "touch" && !(e.buttons & 2)) this.endLookDrag();
      if (e.pointerId === this.firingPointer && e.pointerType !== "touch" && !(e.buttons & 1)) this.stopFiring();
      const overBoard = e.pointerType !== "touch" && this.boardReader && !this.boardReader.inert &&
        e.target instanceof Element && this.boardReader.contains(e.target) && !e.target.closest("[data-board-pin]");
      this.pointerInside = !!overBoard || e.target === canvas || canvas.hasPointerCapture(e.pointerId);
      this.updateVegetationPointer(e);
      if (this.officeGrab) {
        if (this.officeGrab.pointerId === e.pointerId) {
          if (e.pointerType !== "touch" && !(e.buttons & 1)) this.finishOfficeGrab(true);
          else {
            const grip = this.officeGrab;
            if (!grip.moved && Math.hypot(e.clientX - grip.x, e.clientY - grip.y) >= 4) {
              grip.moved = true;
              this.impactAudio.action("pickup", this.grabTarget);
            }
            this.updatePointer(e);
          }
        }
      } else if (this.pigeon.isCorpseDragging) this.moveCorpseDrag(e);
      else if (this.starDrag) this.moveStarDrag(e);
      else if (e.pointerType === "touch" && e.pointerId === this.firingPointer) this.updatePointer(e);
      else if (document.pointerLockElement === canvas) this.look(e.movementX, e.movementY);
      else if (this.dragging && e.pointerId === this.dragPointer) {
        const dx = e.clientX - this.dragX, dy = e.clientY - this.dragY;
        if (e.pointerType !== "touch" || this.phase === "landscape") this.look(dx, dy);
        this.dragDistance += Math.abs(dx) + Math.abs(dy); this.dragX = e.clientX; this.dragY = e.clientY;
      } else if (overBoard || e.target === canvas || (this.phase === "landscape" && e.pointerType !== "touch" && e.target instanceof Element && e.target.closest("[data-active-job]"))) this.updatePointer(e);
      this.updateCursor();
    }) as EventListener);
    const release = ((e: PointerEvent) => {
      if (e.pointerType === "touch" || e.type === "pointercancel") this.vegetationPointerActive = false;
      // Touch grants media playback on release. Keep the first tap on the radio
      // available for tuning after this gesture unlocks sound.
      if (e.pointerType === "touch" && e.type === "pointerup" && this.active && !this.paused &&
          (e.target === canvas || canvas.hasPointerCapture(e.pointerId))) this.resumeSceneMedia(true);
      if (this.officeGrab?.pointerId === e.pointerId) { this.finishOfficeGrab(e.type === "pointerup"); return; }
      if (e.pointerId === this.corpsePointer) {
        if (e.type === "pointerup") this.moveCorpseDrag(e);
        this.finishCorpseDrag(e.type === "pointerup"); this.updateCursor(); return;
      }
      if (e.pointerId === this.starDrag?.pointerId) {
        if (e.type === "pointerup") this.moveStarDrag(e);
        this.finishStarDrag(e.type === "pointerup"); return;
      }
      if (e.pointerId === this.firingPointer) this.stopFiring();
      if (this.dragging && e.pointerId === this.dragPointer) {
        const tap = e.type === "pointerup" && e.pointerType === "touch" && this.dragDistance < 10;
        const heldAtStart = this.touchedHeldTool;
        this.endLookDrag();
        if (tap && heldAtStart) {
          if (this.weapon === heldAtStart) this.dropTool();
        } else if (tap) { this.updatePointer(e); this.interact(); }
      }
    }) as EventListener;
    this.listen(window, "pointerup", release); this.listen(window, "pointercancel", release);
    this.listen(canvas, "lostpointercapture", ((event: PointerEvent) => {
      this.vegetationPointerActive = false;
      if (this.officeGrab?.pointerId === event.pointerId) this.finishOfficeGrab();
      if (event.pointerId === this.corpsePointer) this.finishCorpseDrag(false);
      if (event.pointerId === this.dragPointer) this.endLookDrag();
      if (event.pointerId === this.starDrag?.pointerId) this.finishStarDrag(false);
      if (event.pointerId === this.firingPointer) this.stopFiring();
    }) as EventListener);
    this.listen(window, "keydown", ((e: KeyboardEvent) => {
      if (!this.active || this.paused || this.entryPaint || (e.target instanceof HTMLElement && e.target.closest("button,a,input,dialog,[data-active-job]"))) return;
      if (this.jobLayout === "overhead" || this.boardOpen || this.viewTravel) return;
      if (!e.repeat) this.resumeSceneMedia(true);
      if (["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) { e.preventDefault(); this.keys.add(e.code); }
      const shortcut = /^Digit([1-9])$/.exec(e.code);
      const tool = shortcut && WEAPONS[Number(shortcut[1]) - 1];
      if (tool && !e.repeat) this.equip(tool.id);
      if (e.code === "KeyQ" && !e.repeat) this.dropTool();
      if (e.code === "KeyE") this.interact(true);
      if (e.code === "Space" && !e.repeat) {
        const equipped = this.weapon;
        this.interact();
        if (equipped === "star" && this.weapon === equipped && this.phase === "office") this.shooting = true;
      }
    }) as EventListener);
    this.listen(window, "keyup", ((e: KeyboardEvent) => { this.keys.delete(e.code); if (e.code === "Space" && this.weapon === "star" && this.firingPointer === null) this.stopFiring(); }) as EventListener);
    this.listen(window, "focus", () => this.resumeSceneMedia());
    this.listen(window, "blur", () => { this.stopFiring(); this.impactAudio.quiet(); this.finishOfficeGrab(); this.pointerInside = false; this.hoveredStar = this.labelHover = null; this.vegetationPointerActive = false; this.finishStarDrag(false); this.finishCorpseDrag(false); this.endLookDrag(); this.keys.clear(); this.shooting = false; this.movement.set(0, 0); });
    this.listen(document, "visibilitychange", () => { if (document.hidden) { this.stopFiring(); this.pauseOfficeMedia(); this.finishOfficeGrab(); this.vegetationPointerActive = false; this.finishStarDrag(false); this.finishCorpseDrag(false); this.endLookDrag(); } else this.resumeSceneMedia(); this.lastTime = 0; this.keys.clear(); this.shooting = false; this.movement.set(0, 0); });
    this.listen(document, "pointerlockchange", () => { this.vegetationPointerActive = false; this.pointer.set(0, 0); this.host.style.setProperty("--aim-x", "50%"); this.host.style.setProperty("--aim-y", "50%"); this.emit(); });
    this.listen(canvas, "webglcontextlost", e => { e.preventDefault(); this.paused = true; this.pauseOfficeMedia(); this.callbacks.error(); });
  }

  start = () => { this.active = true; this.phase = "office"; this.resumeSceneMedia(); this.renderer.domElement.focus({ preventScroll: true }); this.emit(); };
  look = (dx: number, dy: number) => { this.yaw -= dx * 0.003; this.pitch = THREE.MathUtils.clamp(this.pitch - dy * 0.0025, -1.1, 1.0); this.pointer.set(0, 0); this.host.style.setProperty("--aim-x", "50%"); this.host.style.setProperty("--aim-y", "50%"); };
  move = (x: number, y: number) => { this.movement.set(x, y); };
  setPaused = (paused: boolean) => {
    const resuming = this.paused && !paused;
    if (paused) { this.stopFiring(); this.pauseOfficeMedia(); this.finishOfficeGrab(); this.hoveredStar = this.labelHover = null; this.finishStarDrag(false); this.finishCorpseDrag(false); this.endLookDrag(); this.vegetationPointerActive = false; this.environment.landscape.resetInfluence(); }
    this.paused = paused; this.keys.clear(); this.shooting = false; this.movement.set(0, 0); this.hammer.setActive(isMeleeTool(this.weapon) && !this.paused && !this.autoDemolition && this.phase === "office");
    if (paused && document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
    if (!paused) {
      if (resuming) this.resumeSceneMedia();
      if (!this.compact && !this.boardOpen) this.renderer.domElement.focus({ preventScroll: true });
    }
  };
  fire = () => {
    const held = this.weapon;
    this.look(0, 0); this.interact();
    this.shooting = !!held && this.weapon === held && this.phase === "office";
  };
  stopFiring = () => {
    this.shooting = false;
    const pointer = this.firingPointer;
    this.firingPointer = null;
    if (pointer != null && this.renderer.domElement.hasPointerCapture(pointer)) this.renderer.domElement.releasePointerCapture(pointer);
    if (!this.starBeam?.active) return;
    this.starBeam.stop();
    this.impactAudio.starBeam(false);
  };
  lockPointer = () => { void this.renderer.domElement.requestPointerLock()?.catch(() => { /* Drag-to-look remains available. */ }); };

  selectDrawerTool(id: WeaponId) {
    this.resumeSceneMedia(true);
    this.equip(id);
  }

  private hitHeldTool() {
    if (!this.weapon || this.pickup.active || this.autoDemolition) return false;
    const melee = isMeleeTool(this.weapon);
    const root = melee ? this.hammer.root : this.held;
    const camera = melee ? this.camera : this.weaponCamera;
    this.weaponRay.setFromCamera(this.pointer, camera);
    let nearest = Infinity;
    root.traverseVisible(part => {
      if (!(part instanceof THREE.Mesh)) return;
      const hit = this.weaponRay.intersectObject(part, false)[0];
      if (hit) nearest = Math.min(nearest, hit.distance);
    });
    return Number.isFinite(nearest) && (!melee || !this.physics.closestHit(this.weaponRay, nearest, true));
  }

  equip = (id: WeaponId) => {
    if (!this.active || this.paused || this.autoDemolition || this.phase !== "office" || this.weapon === id) return;
    if (id === "latte" && this.latte.spent) return;
    if (id === "pizza" && (!this.pizza?.available || this.pizza.spent)) return;
    if (id === "star" && !this.starAvailable) return;
    if (id === "plane" && !this.planeAvailable) return;
    const selected = this.tools.find(tool => tool.id === id);
    if (!selected?.body) return;
    this.drawerEntry = null;
    this.pendingDrops.delete(selected.body);
    this.ceilingFlights.delete(selected.body);
    this.finishOfficeGrab();
    if (this.weapon) this.dropTool();
    this.impactAudio.action(id === "latte" || id === "phone" || isHiddenTool(id) ? "pickup" : "equip", selected?.root.position);
    if (selected) { selected.pickedUp = true; this.returningTools.delete(selected); }
    const art = selected?.root.children.find(child => child !== selected.hit);
    if (!this.reducedMotion && selected?.root.visible && art) this.pickup.begin(art, this.scene, this.time, isMeleeTool(id));
    if (isMeleeTool(id)) this.hammer.useTool(id, this.toolModels.get(id), art?.scale.x);
    else if (art) this.toolModels.get(id)?.scale.copy(art.scale);
    this.weapon = id; this.hammer.setActive(isMeleeTool(id)); this.shooting = false; this.lastShot = -10; this.held.clear(); this.held.add(this.toolModels.get(id)!); this.held.visible = !isMeleeTool(id);
    if (this.pickup.active) { this.held.visible = false; this.hammer.root.visible = false; }
    this.tools.forEach(tool => {
      if (!tool.body || this.ceilingFlights.has(tool.body) || this.returningTools.has(tool) || (tool === this.latteTool && this.latteEffects.cupFlying)) return;
      if (tool.id === "pizza" && (!this.pizza?.available || this.pizza.spent)) return;
      if (tool.id === "star" && !this.starAvailable) return;
      if (tool.id === "plane" && !this.planeAvailable) return;
      const waitingToDrop = this.pendingDrops.has(tool.body);
      const visible = tool.id !== id && !waitingToDrop;
      this.physics.setPropEnabled(tool.body, visible);
    });
    this.gunRetraction = 0; this.equipStart = this.time; this.emit();
    this.requestMeadow();
    this.host.style.setProperty("--aim-x", `${(this.pointer.x + 1) * 50}%`);
    this.host.style.setProperty("--aim-y", `${(1 - this.pointer.y) * 50}%`);
    if (!this.compact) this.renderer.domElement.focus({ preventScroll: true });
  };

  private heldToolWorldPose(target: THREE.Matrix4) {
    this.camera.updateMatrixWorld(true);
    if (isMeleeTool(this.weapon)) {
      this.hammer.root.updateMatrixWorld(true);
      return target.copy(this.hammer.root.children[0].matrixWorld);
    }
    this.weaponScene.updateMatrixWorld(true);
    target.copy(this.weaponCamera.matrixWorld).invert().multiply(this.toolModels.get(this.weapon!)!.matrixWorld);
    return target.premultiply(this.camera.matrixWorld);
  }

  private dropTool() {
    if (!this.weapon || this.phase !== "office" || this.paused || this.autoDemolition) return;
    this.drawerEntry = null;
    const tool = this.tools.find(item => item.id === this.weapon)!;
    if (!tool.body) return;
    const art = tool.root.children.find(child => child !== tool.hit)!;
    const pose = new THREE.Matrix4();
    art.updateMatrix();
    if (!this.pickup.copyPose(pose)) this.heldToolWorldPose(pose);
    this.pickup.cancel();
    // Start the return at the exact visible pose, including an interrupted pickup.
    pose.multiply(art.matrix.clone().invert());
    const position = new THREE.Vector3(), rotation = new THREE.Quaternion(), scale = new THREE.Vector3();
    pose.decompose(position, rotation, scale);
    this.impactAudio.action("release", position);
    const { landing, rotation: rest } = findToolLanding(this.physics, this.camera, tool.body);
    const target = landing.clone(); target.y += .25;
    this.returningTools.set(tool, { start: this.time, from: position, to: target,
      rotation: rotation.normalize(), rest: tool.id === "latte" ? rotation.clone() : rest });
    tool.root.position.copy(position); tool.root.quaternion.copy(rotation); tool.root.scale.setScalar(1);
    tool.root.visible = true;
    this.clearHeldTool();
  }

  private clearHeldTool() {
    this.weapon = null; this.held.visible = false; this.hammer.setActive(false);
    this.stopFiring(); this.recoil = 0; this.equipStart = this.time;
    this.emit();
  }

  private updateToolReturns() {
    for (const [tool, flight] of this.returningTools) {
      const t = this.reducedMotion ? 1 : Math.min(1,(this.time-flight.start)/(flight.duration ?? .34));
      const eased = THREE.MathUtils.smoothstep(t,0,1);
      tool.root.position.lerpVectors(flight.from,flight.to,eased);
      tool.root.position.y += (flight.arc ?? .22)*Math.sin(Math.PI*t);
      tool.root.quaternion.slerpQuaternions(flight.rotation,flight.rest,eased);
      tool.root.updateMatrixWorld(true);
      if (t < 1) continue;
      this.physics.releaseProp(tool.body!, flight.to, flight.rest, 1, new THREE.Vector3(0,-.22,0));
      this.returningTools.delete(tool);
    }
  }

  private targetRay() {
    this.camera.updateMatrixWorld(); this.ray.setFromCamera(this.pointer, this.camera);
    // A pigeon passing in front of the board remains pickable. The solid
    // frame stops the same pointer from selecting a bird behind it.
    if (this.board) this.ray.far = this.phase === "landscape" ? this.board.distanceTo(this.ray) : Infinity;
  }

  private pickOfficeItem() {
    this.targetRay();
    const rev = this.physics.pickRevision, ray = this.ray.ray;
    if (!this.returningTools.size && rev >= 0 && rev === this.officePickRevision &&
        ray.origin.distanceToSquared(this.officePickRay.origin) < 1e-12 &&
        ray.direction.distanceToSquared(this.officePickRay.direction) < 1e-12) return this.officePick;
    this.officePick = this.physics.closestHit(this.ray, 12, true);
    for (const tool of this.returningTools.keys()) {
      const hit = this.ray.intersectObject(tool.hit,false)[0];
      if (hit && hit.distance < (this.officePick?.distance ?? 12)) this.officePick = hit;
    }
    this.officePickRay.copy(ray); this.officePickRevision = this.physics.pickRevision;
    return this.officePick;
  }

  private pickupAt(hit?: THREE.Intersection) {
    if (!hit || hit.distance >= 8) return;
    const id = hit.object.userData.weapon as WeaponId | undefined;
    if (id && id !== this.weapon) return WEAPONS.find(tool => tool.id === id);
  }

  interact = (pickupOnly = false) => {
    if (!this.active || this.paused || this.autoDemolition || this.phase === "escaping") return;
    if (this.phase === "landscape") {
      this.targetRay();
      if (this.board && (this.boardOpen || this.viewTravel)) return;
      const hit = this.ray.intersectObjects(this.stars.filter(s => s.included).map(s => s.mesh), false)[0];
      if (hit) this.openJob(hit.object.userData.job as JobsSceneJob);
      else if (!pickupOnly && this.pigeon.hitTest(this.ray)) this.pigeon.triggerFall();
      else if (this.board && Number.isFinite(this.ray.far)) this.setBoardOpen(true);
      this.updateCursor();
      return;
    }
    const hit = this.pickOfficeItem();
    if (!this.weapon && hit && this.equipment.isRadio(hit.object)) { this.tuneRadio(); return; }
    const tool = this.pickupAt(hit);
    if (tool) { this.equip(tool.id); return; }
    if (!pickupOnly) this.shoot();
  };

  private shoot() {
    if (!this.weapon || this.pickup.active || this.phase !== "office" || this.paused || this.autoDemolition) return;
    if (this.weapon === "star") return; // Traced continuously from the animated tip while held.
    if (isMeleeTool(this.weapon)) {
      this.targetRay(); this.hammer.swing(this.ray); return;
    }
    const spec = WEAPONS.find(w => w.id === this.weapon)!;
    if (this.time - this.lastShot < spec.cooldown) return;
    this.lastShot = this.time; this.recoil = 1; this.targetRay();
    const direction = this.ray.ray.direction.clone(), origin = this.ray.ray.origin.clone();
    const hit = this.physics.projectileHit(this.ray, spec.reach);
    if (this.weapon === "pizza") {
      // Aim down the cursor ray even when the initial pick found a nearby ragged edge.
      // The flying topping or slice tests that edge with its own width on arrival.
      const aim = this.ray.ray.at(hit?.distance ?? spec.reach, origin);
      const shot = this.pizza?.launch(this.heldToolWorldPose(this.pickupDestination), aim);
      if (shot === "slice") this.clearHeldTool();
      return;
    }
    const end = hit && hit.distance <= spec.reach ? hit.point : origin.clone().addScaledVector(direction, spec.reach);
    if (this.weapon === "plane") {
      const blast = this.planeBlast ??= new PlaneBlast(this.scene, this.resources);
      blast.fire(end, !!hit, hit?.face?.normal.clone().transformDirection(hit.object.matrixWorld));
      this.impactAudio.action("laser");
      if (hit) {
        this.impactAudio.action("ignite", end);
        this.physics.hit(hit.object, hit.point, direction, spec.power, spec.radius);
        this.checkEscape();
      }
      return;
    }
    if (this.weapon === "phone") {
      const start = new THREE.Vector3(0, .012, -.208).applyMatrix4(this.heldToolWorldPose(this.pickupDestination));
      this.phoneMemes.launch(start, end, spec.reach);
      this.impactAudio.action("phone", start);
      return;
    }
    if (this.weapon === "latte") {
      const {root, body} = this.latteTool;
      const shot = this.latteEffects.launch(this.heldToolWorldPose(this.lattePose), end, { root, body: body! });
      if (shot) this.impactAudio.action(shot);
      if (shot === "cup") {
        root.traverse(part => { delete part.userData.weapon; });
        this.clearHeldTool();
      }
      return;
    }
    const muzzle = this.held.localToWorld(new THREE.Vector3(0, .08, -.29)).project(this.weaponCamera);
    this.weaponRay.setFromCamera(new THREE.Vector2(muzzle.x, muzzle.y), this.camera);
    const start = this.weaponRay.ray.at(.75, new THREE.Vector3());
    this.impactAudio.action("pistol", start);
    this.tracer(start, end);
    if (hit && hit.distance <= spec.reach) { this.physics.hit(hit.object, hit.point, direction, spec.power, spec.radius); this.checkEscape(); }
  }

  private tracer(start: THREE.Vector3, end: THREE.Vector3) {
    const mesh = new THREE.Mesh(this.effectGeometry, this.effectMaterial);
    const length = start.distanceTo(end); mesh.position.copy(start).lerp(end, 0.5); mesh.scale.set(0.012, 0.012, length * 0.5); mesh.lookAt(end);
    this.effects.push({ mesh, velocity: new THREE.Vector3(), life: 0.055, total: 0.055 });
  }

  private burst(point: THREE.Vector3, count: number, explosive: boolean) {
    for (let i = 0; i < count; i++) {
      if (this.effects.length >= (this.compact ? 50 : 90)) break;
      const mesh = new THREE.Mesh(this.effectGeometry, explosive && i < 6 ? this.effectMaterial : this.dustMaterial); mesh.position.copy(point); const size = explosive ? 0.16 : 0.055; mesh.scale.setScalar(size * (0.7 + Math.random()));
      const total = explosive ? 0.8 : 0.5;
      this.effects.push({ mesh, velocity: new THREE.Vector3((Math.random() - 0.5) * 5, 1 + Math.random() * 4, (Math.random() - 0.5) * 5), life: total, total });
    }
  }

  private syncEffects() {
    // The existing sparks/dust share geometry and two materials. Submit each
    // material once instead of a draw call for every small impact particle.
    this.flashInstances.count = this.dustInstances.count = 0;
    for (const effect of this.effects) {
      const batch = effect.mesh.material === this.effectMaterial ? this.flashInstances : this.dustInstances;
      effect.mesh.updateMatrix(); batch.setMatrixAt(batch.count++, effect.mesh.matrix);
    }
    for (const batch of [this.flashInstances, this.dustInstances]) {
      batch.visible = batch.count > 0;
      if (batch.visible) batch.instanceMatrix.needsUpdate = true;
    }
  }

  private checkEscape = () => { if (this.physics.broken >= BREAKOUT_TARGET && this.phase === "office") this.escape(); else this.emit(); };

  autoDestruct = () => {
    if (!this.active || this.paused || this.phase !== "office" || this.autoDemolition) return;
    this.finishOfficeGrab(); this.phoneMemes.clear();
    this.impactAudio.prepare(true);
    this.pauseOfficeMedia(true);
    this.autoDemolition = { start: this.time, step: 0 };
    this.requestMeadow();
    this.pickup.cancel(); this.stopFiring(); this.hammer.reset(); this.hammer.setActive(false); this.held.visible = false;
    this.keys.clear(); this.movement.set(0, 0);
  };

  private updateAutoDestruction() {
    const sequence = this.autoDemolition; if (!sequence) return;
    const elapsed = this.time - sequence.start;
    const parts = ["Drawer pedestal bottom", "Cubicle back 2", "Ceiling 1,-3"];
    while (sequence.step < 4 && elapsed >= sequence.step * .16) {
      const step = sequence.step++;
      const target = step < 3 ? this.scene.getObjectByName(parts[step]) : this.physics.panels
        .filter(panel => panel.front && !panel.broken)
        .sort((a, b) => Math.abs(a.mesh.position.x) - Math.abs(b.mesh.position.x))[0]?.mesh;
      if (target?.visible) {
        target.updateWorldMatrix(true, true);
        const point = new THREE.Box3().setFromObject(target).getCenter(new THREE.Vector3());
        const direction = step === 2 ? new THREE.Vector3(0, -1, 0) : new THREE.Vector3(0, -.2, -1).normalize();
        this.physics.hit(target, point, direction, 3, 0);
        this.burst(point, this.compact ? 6 : 10, false);
      }
      this.emit();
    }
    if (elapsed >= .8) { this.autoDemolition = null; this.escape(); }
  }

  escape = () => {
    if (this.phase === "escaping" || this.phase === "landscape") return;
    this.pauseOfficeMedia(true);
    this.latteEffects.reset(); this.pizza?.reset(); this.hideRadioStar(); this.resetCeilingDrops();
    this.finishOfficeGrab(); this.phoneMemes.clear();
    this.pickup.cancel();
    this.autoDemolition = null;
    this.active = true; this.paused = false; this.phase = "escaping"; this.physics.openExit(); this.escapeStart = this.time; this.stopFiring(); this.hammer.setActive(false); this.keys.clear(); this.movement.set(0, 0);
    this.escapeQuaternion.copy(this.camera.quaternion);
    const from = this.camera.position.clone();
    // Rise above the original CRT, then travel straight through the breach.
    const overDesk = from.z > -2.3 ? [new THREE.Vector3(0, 3.5, -1.5)] : [];
    const field = new THREE.Vector3(0, terrainHeight(0, LANDSCAPE_ARRIVAL_Z) + LANDSCAPE_EYE_HEIGHT, LANDSCAPE_ARRIVAL_Z);
    const path = [from, ...overDesk, new THREE.Vector3(0, 3.25, -5.8), field];
    if (this.escapeToBoard && this.board) path.push(this.board.cameraPosition(new THREE.Vector3()));
    this.escapePath = new THREE.CatmullRomCurve3(path, false, "centripetal");
    this.emit();
  };

  openJob = (job: JobsSceneJob) => {
    if (this.phase !== "landscape" || !this.active || this.paused) return;
    if (this.board) {
      if (!this.boardOpen || this.viewTravel || !this.board.includes(job)) return;
      this.board.stopPan();
    } else if (!this.stars.some(star => star.included && star.job.key === job.key)) return;
    // Release the input gesture, but keep the meadow, birds, stars and camera
    // running behind this lightweight card. Full-page modals still pause us.
    this.finishStarDrag(false); this.finishCorpseDrag(false); this.endLookDrag(); this.keys.clear(); this.movement.set(0, 0);
    if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
    this.callbacks.job(job);
  };

  setBoardOpen(open: boolean) {
    if (!open && this.escapeToBoard) return;
    if (!this.board || this.phase !== "landscape" || !this.active || this.paused || this.boardOpen === open) return;
    this.finishCorpseDrag(false); this.endLookDrag(); this.keys.clear(); this.movement.set(0, 0);
    this.vegetationPointerActive = false; this.board.stopPan();
    if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
    this.beginLayoutTravel();
    if (this.viewTravel) this.viewTravel.boardPath = this.board.pathAroundBoard(this.camera.position,
      open ? this.board.cameraPosition(this.cameraGoal) : this.player);
    this.boardOpen = open;
    this.emit();
  }

  /** History and shared links land at the destination. In-scene navigation uses the existing camera journey. */
  restoreBoardLocation({ view, filters, slug }: BoardLocation) {
    if (!this.board) return;
    if (view === "office") { this.reset(); return; }
    this.pauseOfficeMedia();
    this.autoDemolition = null; this.escapePath = null; this.viewTravel = null;
    this.pickup.cancel(); this.hammer.setActive(false); this.held.visible = false; this.stopFiring();
    this.finishOfficeGrab(); this.finishCorpseDrag(false); this.endLookDrag();
    this.keys.clear(); this.movement.set(0, 0); this.vegetationPointerActive = false;
    if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
    this.entryPaint?.dispose(); this.entryPaint = undefined; cancelMatrixOffice();
    if (this.phase !== "landscape") {
      this.physics.openExit(1.5, 0);
      this.player.set(0, terrainHeight(0, LANDSCAPE_ARRIVAL_Z) + LANDSCAPE_EYE_HEIGHT, LANDSCAPE_ARRIVAL_Z);
      this.camera.position.copy(this.player);
      this.camera.lookAt(0, terrainHeight(0, LANDSCAPE_STAR_Z) + 2.8, LANDSCAPE_STAR_Z);
      this.yaw = this.camera.rotation.y; this.pitch = this.camera.rotation.x;
      this.landscapeArrival = this.time;
      this.physics.clearWallDebris();
    }
    this.active = true; this.phase = "landscape";
    this.resumeSceneMedia();
    this.boardOpen = view === "board"; this.board.root.visible = true;
    this.jobFilter = filters.team;
    this.board.setFilter(filters.team, filters);
    const selected = slug && this.jobs.find(job => job.slug === slug);
    if (selected) this.board.centerJob(selected, true);
    this.board.stopPan(); this.board.update(this.boardOpen ? 1 : 0, 0, true);
    this.parallax.set(0, 0); this.camera.fov = 60; this.camera.updateProjectionMatrix();
    this.updateLayoutCamera(0); this.camera.updateMatrixWorld();
    this.environment.landscape.update(this.time, !(this.boardOpen && this.board.fillsLens));
    this.lighting.update(this.camera.position.z, this.physics.broken, true);
    this.emit();
  }

  setBoardReader(layer: HTMLElement | null) {
    this.boardReader = layer?.parentElement ?? null;
    this.board?.setReader(layer);
  }

  pickBoardPigeon(event: Pick<PointerEvent, "clientX" | "clientY">) {
    if (!this.boardOpen || this.viewTravel || this.paused || !this.pigeon.crossingBoard) return false;
    this.updatePointer(event);
    this.targetRay();
    if (!this.pigeon.hitTest(this.ray)) return false;
    this.resumeSceneMedia(true);
    return this.pigeon.triggerFall();
  }

  wheelBoard(x: number, y: number) {
    if (this.boardOpen && !this.viewTravel && !this.paused) this.board?.wheelPixels(x, y);
  }

  boardPrint(job: JobsSceneJob) { return this.board?.printFor(job); }

  get boardCanPan() { return this.board?.canPan ?? false; }

  panBoard(x: number, y: number, immediate = false) {
    if (this.boardOpen && !this.viewTravel && !this.paused) this.board?.panPixels(x, y, immediate || this.reducedMotion);
  }

  stopBoardPan() { this.board?.stopPan(); }
  focusBoardJob(job: JobsSceneJob) { if (this.boardOpen) this.board?.centerJob(job); }

  private refreshJobLayout() {
    const count = this.stars.filter(star => star.included).length;
    this.gridSlots = jobGridSlots(count, this.host.clientWidth, this.host.clientHeight);
    this.overhead = jobOverheadPlan(count, this.host.clientWidth, this.host.clientHeight);
    const overhead = this.jobLayout === "overhead";
    this.overheadScroll = -1;
    const width = (overhead ? this.overhead.slots : this.gridSlots)[0]?.labelWidth ?? 100;
    this.host.style.setProperty("--job-grid-label-width", `${width}px`);
    this.host.parentElement!.style.setProperty("--job-scroll-height",
      `${overhead ? this.overhead.maxScroll : 0}px`);
    let index = 0;
    for (const star of this.stars) {
      star.layoutIndex = star.included ? index++ : -1;
      if (star.included) {
        star.origin.copy(this.jobHome(star.layoutIndex, count));
        star.home.copy(star.origin);
      }
    }
  }

  setJobFilter = (team: string | null, boardFilters?: Pick<PostingFilters, "source" | "query">) => {
    if (this.phase !== "landscape" || !this.active || this.paused) return false;
    const value = team?.trim() || null;
    if (value && !this.jobs.some(job => postingType(job) === value)) return false;
    this.jobFilter = value; this.hoveredStar = this.labelHover = null;
    if (this.board) { this.board.setFilter(value, boardFilters, !this.reducedMotion); return true; }
    this.finishStarDrag(false); this.finishCorpseDrag(false); this.endLookDrag();
    this.pigeon.resetContacts();
    if (this.jobLayout === "overhead") {
      this.beginLayoutTravel();
      this.host.parentElement!.scrollTop = 0;
    }
    for (const star of this.stars) {
      star.included = value === null || postingType(star.job) === value;
      star.velocity.set(0, 0, 0); star.outsideTime = 0; star.recovering = star.included;
      if (!star.included && star.label) star.label.hidden = true;
    }
    this.refreshJobLayout();
    this.updateCursor();
    return true;
  };

  private updateStarAppearance(star: JobStar, dt: number) {
    const highlighted = star.included && this.phase === "landscape" && !this.paused && this.hoveredStar === star;
    updateBreakoutStarAppearance(star, highlighted, dt, this.reducedMotion);
  }

  private beginLayoutTravel() {
    this.viewTravel = {
      start: this.time, position: this.camera.position.clone(), rotation: this.camera.quaternion.clone(), boardBlend: this.board?.blend ?? 0,
      clearance: this.camera.position.y - terrainHeight(this.camera.position.x, this.camera.position.z),
      stars: this.stars.map(({ mesh }) => ({
        position: mesh.position.clone(), rotation: mesh.quaternion.clone(), scale: mesh.scale.x,
      })),
    };
  }

  setJobLayout = (layout: JobLayout): JobLayout => {
    if (this.phase !== "landscape" || !this.active || this.paused || layout === this.jobLayout) return this.jobLayout;
    this.finishStarDrag(false); this.finishCorpseDrag(false); this.endLookDrag();
    this.pigeon.resetContacts();
    if (layout === "overhead" || this.jobLayout === "overhead" || this.viewTravel) {
      this.beginLayoutTravel();
    }
    this.jobLayout = layout;
    this.host.dataset.jobsGrid = String(layout === "grid");
    this.keys.clear();
    this.movement.set(0, 0);
    this.host.parentElement!.scrollTop = 0;
    this.refreshJobLayout();
    for (const star of this.stars) {
      star.velocity.set(0, 0, 0); star.outsideTime = 0; star.recovering = layout === "free";
      star.home.copy(star.origin);
      star.mesh.material.depthTest = layout !== "grid";
      star.mesh.renderOrder = layout === "grid" ? 2 : 0;
      star.glow.material.depthTest = layout !== "grid"; star.glow.renderOrder = layout === "grid" ? 1 : 0;
    }
    return layout;
  };

  positionJobDetail = (job: JobsSceneJob, element: HTMLElement) => {
    const star = this.stars.find(item => item.job.key === job.key);
    if (!star || this.host.clientWidth < 1024) return;
    const point = star.mesh.position.clone().project(this.camera);
    const width = this.host.clientWidth, height = this.host.clientHeight;
    const halfWidth = element.offsetWidth / 2;
    const x = THREE.MathUtils.clamp((point.x + 1) * width / 2, halfWidth + 18, width - halfWidth - 18);
    const y = THREE.MathUtils.clamp((1 - point.y) * height / 2 + 20, 90, Math.max(90, height - element.offsetHeight - 42));
    element.style.setProperty("--job-detail-x", `${x}px`);
    element.style.setProperty("--job-detail-y", `${y}px`);
  };

  reset = () => {
    this.impactAudio.quiet();
    this.pauseRadio();
    this.boardOpen = false; this.board?.setFilter(null); this.board?.update(0, 0, true);
    this.returningTools.clear(); this.latte.reset(); this.latteEffects.reset();
    this.finishOfficeGrab(); this.phoneMemes.clear();
    this.pickup.cancel();
    this.endLookDrag();
    this.vegetationPointerActive = false; this.environment.landscape.resetInfluence();
    this.finishStarDrag(false); this.finishCorpseDrag(false);
    this.pigeon.resetContacts();
    this.jobLayout = "free"; this.viewTravel = null; this.host.dataset.jobsGrid = "false";
    this.jobFilter = null; this.hoveredStar = this.labelHover = null;
    this.stars.forEach(star => { star.included = true; star.reveal = 1; star.hover = 0; });
    this.refreshJobLayout();
    this.stars.forEach(star => {
      star.mesh.visible = star.glow.visible = true;
      if (star.label) star.label.hidden = true;
      updateBreakoutStarAppearance(star, false, 0, this.reducedMotion);
      star.home.copy(star.origin); star.mesh.position.copy(star.origin); star.velocity.set(0, 0, 0); star.outsideTime = 0; star.recovering = false;
      star.mesh.scale.setScalar(1.8); star.mesh.material.depthTest = true; star.mesh.renderOrder = 0;
      star.glow.material.depthTest = true; star.glow.renderOrder = 0;
    });
    this.autoDemolition = null;
    this.physics.reset(); this.equipment.reset(); this.computer?.reset(); this.pizza?.reset(); this.hideRadioStar(); this.resetCeilingDrops();
    this.radioManuallyPaused = false;
    this.radioSound.currentTime = 0;
    this.resetToolPositions(); this.gunRetraction = 0; this.effects.length = 0; this.syncEffects();
    this.player.set(0, 2.85, this.compact ? 4 : 2.6); this.camera.position.copy(this.player); this.parallax.set(0, 0);
    this.yaw = 0; this.pitch = -0.2; this.camera.fov = this.compact ? 78 : 62; this.camera.updateProjectionMatrix();
    this.weapon = null; this.held.visible = false; this.tools.forEach(t => { t.root.visible = !isHiddenTool(t.id); }); this.environment.ceiling.visible = true; this.environment.ceiling.position.y = 0;
    this.stopFiring(); this.starBeam?.reset();
    this.phase = "office"; this.active = true; this.paused = false; this.hammer.setActive(false); this.recoil = 0; this.lastShot = -10; this.hammer.reset(); this.keys.clear(); this.shooting = false; this.movement.set(0, 0); this.escapePath = null; this.look(0, 0); this.emit();
    this.landscapeArrival = -1;
    this.beginToolDrop();
    this.scheduleDeskItems();
    this.resumeSceneMedia();
    if (!this.compact) this.renderer.domElement.focus({ preventScroll: true });
  };

  private updateCursor() {
    let cursor = this.officeGrab ? "grabbing" : this.officeCursor;
    this.hoveredStar = null;
    if (this.phase === "landscape") {
      cursor = "default";
      if (this.pigeon.isCorpseDragging) cursor = "grabbing";
      else if (this.starDrag) { cursor = "grabbing"; this.hoveredStar = this.starDrag.star; }
      else if (this.pointerInside && !this.paused && this.boardOpen && !this.viewTravel && this.pigeon.crossingBoard) {
        this.targetRay();
        if (this.pigeon.hitTest(this.ray)) cursor = "pointer";
      } else if (this.pointerInside && !this.paused && !this.boardOpen && !(this.board && this.viewTravel)) {
        this.targetRay();
        this.stars.forEach(star => star.mesh.updateWorldMatrix(true, false));
        const hit = this.ray.intersectObjects(this.stars.filter(star => star.included).map(star => star.mesh), false)[0];
        if (hit) { cursor = this.jobLayout === "overhead" ? "pointer" : "grab"; this.hoveredStar = this.stars.find(star => star.mesh === hit.object) ?? null; }
        else if (this.jobLayout !== "overhead") {
          if (this.pigeon.hitCorpse(this.ray) !== null) cursor = "grab";
          else if ((this.board && Number.isFinite(this.ray.far)) || this.pigeon.hitTest(this.ray)) cursor = "pointer";
        }
      }
    }
    if (this.phase === "landscape" && !this.paused && this.labelHover?.included) this.hoveredStar = this.labelHover;
    const focused = this.stars.find(star => star.included && star.label === document.activeElement && star.label?.matches(":focus-visible"));
    if (this.phase === "landscape" && !this.paused && focused) this.hoveredStar = focused;
    this.boardReader?.toggleAttribute("data-bird-hover", cursor === "pointer" && !this.boardReader.inert);
    if (this.renderer.domElement.style.cursor !== cursor) this.renderer.domElement.style.cursor = cursor;
  }

  private emit() {
    let prompt = this.weapon ? "Break the walls. Find what’s outside." : this.drawerMode ? "Tap a tool or open the weapon drawer" : "Pick a tool from the desk";
    if (this.phase === "office") {
      const hit = this.pointerInside && !this.officeGrab && !this.autoDemolition ? this.pickOfficeItem() : undefined;
      const tool = this.pickupAt(hit);
      const radio = !this.weapon && hit && this.equipment.isRadio(hit.object);
      const grabbable = tool || (!this.weapon && hit && !hit.object.userData.weapon && this.physics.canGrab(hit.object));
      this.officeCursor = radio ? "pointer" : grabbable ? "grab" : this.weapon ? "crosshair" : "default";
      if (radio) prompt = this.radioManuallyPaused ? "Play the radio" : "Stop the radio";
      else if (tool) prompt = `Pick up ${tool.name}`;
      else if (isMeleeTool(this.weapon)) prompt = "Point at a surface. Click to swing.";
    } else if (this.phase === "escaping") prompt = "There’s more out there";
    else if (this.phase === "landscape") prompt = this.board ? "View the opportunities noticeboard" : "Choose a star. Find your next role.";
    this.updateCursor();
    const boardStage = this.phase === "escaping" && this.escapeToBoard ? "approaching" : this.boardOpen ? (this.viewTravel ? "approaching" : "reading") : this.board && this.viewTravel ? "leaving" : "field";
    const state: BreakoutState = { phase: this.phase, weapon: this.weapon, drawerMode: this.drawerMode,
      availableTools: this.tools.filter(tool => tool.body && (tool.id !== "latte" || !this.latte.spent)
        && (tool.id !== "pizza" || (this.pizza?.available && !this.pizza.spent))
        && (tool.id !== "plane" || this.planeAvailable)
        && (tool.id !== "star" || this.starAvailable)).map(tool => tool.id),
      destroyed: Math.min(100, Math.round(this.physics.broken / BREAKOUT_TARGET * 100)), prompt, locked: document.pointerLockElement === this.renderer.domElement, boardStage };
    const json = JSON.stringify(state); if (json !== this.lastState) { this.lastState = json; this.callbacks.update(state); }
    this.host.dataset.phase = this.phase; this.host.dataset.destroyed = String(this.physics.broken);
  }

  private updateMovement(dt: number) {
    const x = Number(this.keys.has("KeyD") || this.keys.has("ArrowRight")) - Number(this.keys.has("KeyA") || this.keys.has("ArrowLeft")) + this.movement.x;
    const z = Number(this.keys.has("KeyS") || this.keys.has("ArrowDown")) - Number(this.keys.has("KeyW") || this.keys.has("ArrowUp")) + this.movement.y;
    const length = Math.max(1, Math.hypot(x, z)), speed = (this.phase === "landscape" ? 5 : 3.5) * dt;
    const next = this.player.clone(); next.x += (x * Math.cos(this.yaw) + z * Math.sin(this.yaw)) / length * speed; next.z += (-x * Math.sin(this.yaw) + z * Math.cos(this.yaw)) / length * speed;
    if (this.phase === "office") {
      next.x = THREE.MathUtils.clamp(next.x, -5.5, 5.5); next.z = THREE.MathUtils.clamp(next.z, -5.5, 5.5);
      if ((x || z) && this.physics.blockedAt(next.x, next.z)) { next.x = this.player.x; next.z = this.player.z; }
    } else {
      next.x = THREE.MathUtils.clamp(next.x, -55, 55); next.z = THREE.MathUtils.clamp(next.z, -65, -7);
      this.board?.constrainWalk(next, this.player);
    }
    // The outdoor eye height preserves the reference's broad landscape view.
    next.y = this.phase === "landscape" ? terrainHeight(next.x, next.z) + LANDSCAPE_EYE_HEIGHT : 2.85;
    this.player.copy(next); this.camera.position.copy(next);
  }

  /** The walking pose stays in player/yaw/pitch during the overhead visit. */
  private updateLayoutCamera(dt: number) {
    if (this.boardOpen && this.board) {
      this.board.update(this.board.blend, dt, this.reducedMotion);
      this.board.cameraPosition(this.cameraGoal);
      this.cameraOrientation.identity();
    } else if (this.jobLayout === "overhead") {
      const plan = this.overhead;
      const scroll = THREE.MathUtils.clamp(this.host.parentElement!.scrollTop, 0, plan.maxScroll);
      const cameraScroll = this.reducedMotion ? 0 : scroll;
      // The rows catch up like a short scrub tween. The camera follows native
      // scroll directly, so neither reversing nor hitting an edge rocks the scene.
      let rows = this.overheadScroll < 0 || this.reducedMotion ? scroll :
        THREE.MathUtils.damp(this.overheadScroll, scroll, 11, dt);
      if (Math.abs(rows - scroll) < .15) rows = scroll;
      if (rows !== this.overheadScroll || cameraScroll !== this.meadowScroll) {
        positionOverheadJobs(plan, rows, cameraScroll, this.cameraGoal, terrainHeight);
        this.overheadScroll = rows; this.meadowScroll = cameraScroll;
      }
      this.cameraOrientation.copy(OVERHEAD_ROTATION);
    } else {
      this.cameraGoal.copy(this.player);
      this.cameraGoal.x += this.parallax.x * .1;
      this.cameraGoal.y += this.parallax.y * .035;
      this.cameraOrientation.setFromEuler(this.layoutEuler.set(this.pitch + this.parallax.y * .045, this.yaw - this.parallax.x * .065, 0, "YXZ"));
    }
    const travel = this.viewTravel;
    this.viewBlend = travel && !this.reducedMotion ? THREE.MathUtils.smootherstep(this.time - travel.start, 0, 1.05) : 1;
    if (travel) {
      if (travel.boardPath) travel.boardPath.getPointAt(this.viewBlend, this.camera.position);
      else this.camera.position.lerpVectors(travel.position, this.cameraGoal, this.viewBlend);
      if (this.viewBlend > 0 && this.viewBlend < 1) {
        // The lower browsing camera can travel across a ridge after a walk.
        // Interpolate the clearance over the grass for the whole flight.
        const { x, z } = this.camera.position;
        const endClearance = this.cameraGoal.y - terrainHeight(this.cameraGoal.x, this.cameraGoal.z);
        this.camera.position.y = terrainHeight(x, z) + THREE.MathUtils.lerp(travel.clearance, endClearance, this.viewBlend);
      }
      this.camera.quaternion.slerpQuaternions(travel.rotation, this.cameraOrientation, this.viewBlend);
    } else {
      this.camera.position.copy(this.cameraGoal);
      this.camera.quaternion.copy(this.cameraOrientation);
    }
  }

  private updateJobs(dt: number) {
    const { clientWidth: width, clientHeight: height } = this.host;
    this.stars.forEach((star, i) => {
      const wobble = this.jobLayout === "free" ? 1 : .2;
      star.mesh.rotation.set(0, this.reducedMotion ? 0 : Math.sin(this.time * 0.7 + i) * .45 * wobble,
        this.reducedMotion ? 0 : Math.sin(this.time * .45 + i) * .09 * wobble);
      if (this.jobLayout === "grid") star.mesh.quaternion.premultiply(this.camera.quaternion);
      if (this.jobLayout === "overhead") star.mesh.quaternion.premultiply(FLAT_STAR_ROTATION);
      if (this.viewTravel) {
        star.mesh.quaternion.slerp(this.viewTravel.stars[i].rotation, 1 - this.viewBlend);
      }
      this.updateStarMotion(star, i, dt);
      this.updateStarAppearance(star, dt);
    });
    if (this.phase === "landscape" && this.jobLayout !== "overhead" && !this.viewTravel) {
      this.pigeon.resolveStarContacts(this.stars.filter(star => star.included && star.reveal > .2).map(star => ({
        mesh: star.mesh, velocity: star.velocity, held: this.starDrag?.star === star,
      })), this.camera, dt);
    }
    this.stars.forEach((star, i) => {
      star.glow.position.copy(star.mesh.position);
      if (this.jobLayout === "overhead") star.glow.position.y -= .1;
      else star.glow.position.z -= .1;
      if (this.phase !== "landscape") return;
      if (!star.label) {
        star.label = this.host.querySelector<HTMLButtonElement>(`[data-job-index="${i}"]`);
        if (star.label) star.label.style.backgroundColor = resolveJobStarColor(star.job.starColor);
      }
      if (star.label) {
        this.aim.set(0, -star.mesh.scale.x * .5833, 0);
        if (this.jobLayout !== "free" || this.viewTravel) this.aim.applyQuaternion(this.camera.quaternion);
        this.aim.add(star.mesh.position).project(this.camera);
        // Overhead labels pass through the same viewport edge as their stars.
        const inView = this.jobLayout === "overhead" ? Math.abs(this.aim.y) < 1 + 112 / height :
          Math.abs(this.aim.x) < .95 && Math.abs(this.aim.y) < .9;
        const visible = star.included && star.reveal > .2 && this.aim.z < 1 && inView;
        if (star.label.hidden === visible) star.label.hidden = !visible;
        if (visible) {
          const progress = this.reducedMotion ? 1 : THREE.MathUtils.clamp((this.time - this.landscapeArrival - .12 - i * .07) / .5, 0, 1);
          const eased = 1 - Math.pow(1 - progress, 3);
          const pop = 1 + 2.2 * Math.pow(progress - 1, 3) + 1.2 * Math.pow(progress - 1, 2);
          star.label.style.opacity = String(eased);
          star.label.disabled = progress < .2;
          star.label.style.transform = `translate3d(${(this.aim.x + 1) * 0.5 * width}px,${(1 - this.aim.y) * 0.5 * height + (1 - eased) * 12}px,0) translate(-50%,0) scale(${.82 + .18 * pop})`;
        }
      }
    });
  }

  private animate = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.animate);
    if (document.hidden) { this.lastTime = 0; return; }
    const rawDt = this.lastTime ? (now - this.lastTime) / 1000 : 1 / 60, dt = Math.min(rawDt, 0.05); this.lastTime = now;
    if (this.paused || !this.active) return;
    this.updateRoomResolution(rawDt);
    this.renderer.info.reset();
    if (this.entryPaint && matrixOfficeWaiting()) {
      // The first submitted city frame can still be pending in the driver.
      // Start the dolly on its own animation frame once that work completes.
      if (!this.entryPaint.firstFrameReady()) return;
      showMatrixOffice();
    }
    const pullback = this.entryPaint ? officePullbackProgress(now) : 1;
    if (this.landscapeWarmupPending && pullback >= 1) {
      this.landscapeWarmupPending = false;
      this.whenIdle(() => {
        void this.warmLandscapePrograms().catch(() => { /* The normal draw can retry a warm-up. */ });
      });
    }
    if (this.entryPaint && pullback >= 1) {
      const paint = officePaintProgress(now);
      if (paint < 1) {
        // The camera is at its final pose and input is still covered. Keep
        // this exact colour/depth pair while the glyph wave reveals the room.
        this.renderer.autoClear = true;
        this.entryPaint.draw(this.renderer, this.scene, this.deskModel.entryCamera(1, this.camera), paint, this.deskModel, true);
        return;
      }
      this.entryPaint.dispose(); this.entryPaint = undefined; cancelMatrixOffice();
    }
    this.time += dt; this.frame++;
    if(this.returningTools.size) this.updateToolReturns();
    if (process.env.NODE_ENV === "development") {
      this.fpsSamples.push(rawDt * 1000);
      if (this.fpsSamples.length > 180) this.fpsSamples.shift();
    }
    this.updateAutoDestruction();
    this.updateToolDrop(dt);
    if (this.active && this.phase !== "escaping" && this.jobLayout !== "overhead" && !this.boardOpen && !this.viewTravel &&
        !this.autoDemolition && !this.starDrag && !this.pigeon.isCorpseDragging) this.updateMovement(dt);
    if (this.phase === "escaping" && this.escapePath) {
      const t = Math.min(1, (this.time - this.escapeStart) / (this.reducedMotion ? 1.2 : this.escapeToBoard ? 3.05 : 2.65)); const eased = t * t * (3 - 2 * t);
      this.escapePath.getPointAt(eased, this.camera.position);
      if (this.escapeToBoard && this.board) {
        this.camera.lookAt(this.board.center);
        this.camera.quaternion.slerp(this.cameraOrientation.identity(), THREE.MathUtils.smootherstep(t, .24, .88));
      } else this.camera.lookAt(0, terrainHeight(0, LANDSCAPE_STAR_Z) + 2.8, LANDSCAPE_STAR_Z);
      this.camera.quaternion.slerp(this.escapeQuaternion, 1 - THREE.MathUtils.smoothstep(t, 0, .45));
      // Leave intact roof pieces in place; the breach is physically open.
      this.held.position.y = -0.4 - eased;
      this.camera.fov = THREE.MathUtils.lerp(this.compact ? 78 : 62, 60, eased); this.camera.updateProjectionMatrix();
      if (t === 1) {
        this.impactAudio.quiet();
        this.phase = "landscape"; this.landscapeArrival = this.time; this.physics.clearWallDebris();
        this.resumeSceneMedia();
        this.boardOpen = !!this.escapeToBoard; this.escapePath = null; this.held.visible = false;
        this.yaw = this.camera.rotation.y; this.pitch = this.camera.rotation.x;
        this.player.copy(this.camera.position); this.parallax.set(0, 0); this.emit();
      }
    } else if (this.boardOpen || this.jobLayout === "overhead" || this.viewTravel) {
      this.updateLayoutCamera(dt);
    } else {
      if (this.autoDemolition) this.camera.position.copy(this.player);
      if (!this.starDrag && !this.pigeon.isCorpseDragging) {
        const followsMouse = !this.autoDemolition && !this.compact && !this.reducedMotion && !this.dragging && !document.pointerLockElement;
        // Finish the escape pose before gradually following the latest pointer.
        // The office offset must never be reapplied when the travel ends.
        const lookWeight = this.phase === "landscape" ? THREE.MathUtils.smoothstep(this.time - this.landscapeArrival, 0, .65) : 1;
        this.parallax.x = THREE.MathUtils.damp(this.parallax.x, followsMouse ? this.pointer.x * lookWeight : 0, 5, dt);
        this.parallax.y = THREE.MathUtils.damp(this.parallax.y, followsMouse ? this.pointer.y * lookWeight : 0, 5, dt);
        this.camera.position.x += this.parallax.x * .1;
        this.camera.position.y += this.parallax.y * .035;
        this.camera.rotation.set(this.pitch + this.parallax.y * .045, this.yaw - this.parallax.x * .065, 0);
      }
    }
    let vegetationRay: THREE.Ray | null = null, previousVegetationRay: THREE.Ray | null = null;
    if (this.vegetationPointerActive && this.phase === "landscape" && !this.starDrag && !this.pigeon.isCorpseDragging) {
      this.camera.updateMatrixWorld(); this.vegetationRay.setFromCamera(this.vegetationPointer, this.camera);
      vegetationRay = this.vegetationRay.ray;
      if (this.hasVegetationSample) {
        // Compare pointer positions through the same camera. Its parallax must
        // not turn a tiny hand movement into a large sweep across the meadow.
        this.previousVegetationRay.setFromCamera(this.previousVegetationPointer, this.camera);
        previousVegetationRay = this.previousVegetationRay.ray;
      }
      this.previousVegetationPointer.copy(this.vegetationPointer); this.hasVegetationSample = true;
    } else this.hasVegetationSample = false;
    if (this.shooting && this.weapon !== "star" && !isMeleeTool(this.weapon) && this.phase === "office") this.shoot();
    if (this.officeGrab?.moved) {
      const grip = this.officeGrab;
      grip.distance = THREE.MathUtils.damp(grip.distance, grip.carryDistance, 12, dt);
      this.targetRay(); this.physics.moveGrab(this.ray.ray.at(grip.distance, this.grabTarget));
    }
    this.phoneMemes.update(dt, this.camera, this.physics, this.checkEscape);
    this.physics.step(dt);
    if (this.phase === "office" && this.radioPlaying) {
      this.equipment.updateRadioWaves(!this.radioSound.muted && this.radioSound.volume > 0, this.radioSound.currentTime);
    }
    if (this.phase === "office") this.computer?.update(dt, this.camera, this.reducedMotion, this.pointerInside ? this.pointer : null);
    const gripDropNdc = getGripDropNdc(this.weapon, this.compact, this.drawerMode);
    if (isMeleeTool(this.weapon) && this.phase === "office" && !this.autoDemolition) {
      this.targetRay();
      this.hammer.update(this.ray, this.camera, dt, this.time, !this.pickup.active && this.shooting, gripDropNdc);
    } else if (this.weapon && this.phase === "office" && !this.autoDemolition) {
      this.recoil = THREE.MathUtils.damp(this.recoil, 0, 18, dt);
      const bob = this.reducedMotion ? 0 : Math.sin(this.time * 1.6) * .003;
      // Retract the viewmodel as its barrel nears a real surface. The world
      // collider list includes fallen pieces, but excludes the held display.
      this.camera.updateMatrixWorld();
      this.gunClearanceRay.setFromCamera(this.pointer, this.camera);
      this.gunClearanceRay.far = 1.4;
      const obstruction = this.physics.closestHit(this.gunClearanceRay, 1.4, true);
      let clearance = obstruction?.distance ?? 1.4;
      // The lower edge of the gun can meet the desk before its centre ray.
      this.gunClearancePoint.set(this.pointer.x, this.pointer.y - .16 - gripDropNdc);
      this.gunClearanceRay.setFromCamera(this.gunClearancePoint, this.camera);
      const below = this.physics.closestHit(this.gunClearanceRay, 1.4, true);
      clearance = Math.min(clearance, below?.distance ?? 1.4);
      const retract = 1 - THREE.MathUtils.smoothstep(clearance, .35, 1.2);
      this.gunRetraction = THREE.MathUtils.damp(this.gunRetraction, retract, 14, dt);
      this.held.position.set(0, -.14 + bob - this.gunRetraction * .12, -.72 + this.recoil * .08 + this.gunRetraction * .38);
      if (this.weapon === "phone") {
        this.held.position.set(this.compact ? .078 : .19, -.16 + bob - this.gunRetraction * .06,
          -.86 + this.gunRetraction * .34 + this.recoil * .025);
      }
      if (this.weapon === "plane") this.held.position.set(this.compact ? .04 : .13, -.19 + bob, -1.07 + this.gunRetraction * .12 + this.recoil * .02);
      if (this.weapon === "pizza") this.held.position.set(this.compact ? .07 : .15, -.17 + bob, -.91 + this.gunRetraction * .23 + this.recoil * .025);
      if (this.weapon === "star") this.held.position.set(this.compact ? .095 : .25, -.22 + bob, -.97 + this.gunRetraction * .16);
      if (this.weapon === "latte") this.held.position.set(this.compact ? .09 : .20, -.155 + bob, -.90 + this.gunRetraction * .28 + this.recoil * .027);
      const halfViewHeightAtGrip = -this.held.position.z / this.weaponCamera.projectionMatrix.elements[5];
      this.held.position.y -= gripDropNdc * halfViewHeightAtGrip;
      // A separate viewmodel keeps the pistol in first person; its barrel
      // converges on the same screen position used by the world-space shot.
      this.weaponCamera.updateMatrixWorld();
      this.weaponRay.setFromCamera(this.pointer, this.weaponCamera);
      this.weaponRay.ray.at(4, this.weaponAim);
      this.weaponRotation.setFromUnitVectors(new THREE.Vector3(0, 0, -1), this.weaponAim.sub(this.held.position).normalize());
      this.held.quaternion.slerp(this.weaponRotation, 1 - Math.exp(-dt * 32));
      this.held.rotateX(this.recoil * .04);
    }
    if (this.pickup.active) {
      this.pickup.update(this.time, this.heldToolWorldPose(this.pickupDestination));
      this.held.visible = !this.pickup.active && !isMeleeTool(this.weapon) && this.weapon !== null;
      this.hammer.root.visible = !this.pickup.active && isMeleeTool(this.weapon);
    }
    if (this.weapon === "star" && this.shooting && !this.pickup.active && this.phase === "office" && !this.autoDemolition) {
      const beam = this.starBeam ??= new StarBeam(this.scene, this.resources, resolveJobStarColor("yellow"));
      this.starTip.set(0, .19, 0).applyMatrix4(this.heldToolWorldPose(this.pickupDestination));
      this.targetRay();
      const fractured = beam.update(this.time, this.starTip, this.ray, this.camera, this.physics, this.reducedMotion);
      this.impactAudio.starBeam(true, beam.contact, beam.contacting);
      if (fractured) this.checkEscape();
    } else if (this.starBeam?.active) this.stopFiring();
    if (this.phase === "office") {
      this.equipment.updatePrinter(dt, !this.autoDemolition);
      if (this.ceilingFlights.size) this.updateCeilingDrops(dt);
      this.pizza?.update(dt, this.checkEscape);
      this.planeBlast?.update(dt, this.weapon === "plane" ? this.heldToolWorldPose(this.pickupDestination) : null, this.camera, this.reducedMotion);
      const cup = this.latteTool;
      if (this.weapon === "latte" || cup.root.visible) {
        const held = this.weapon === "latte";
        if (held && !this.pickup.copyPose(this.lattePose)) this.heldToolWorldPose(this.lattePose);
        if (!held) { cup.root.updateWorldMatrix(true,false); this.lattePose.copy(cup.root.matrixWorld); }
        const asleep = !held && !this.latteEffects.cupFlying && !this.returningTools.has(cup) && cup.body!.sleepState === 2;
        this.latte.update(dt,this.lattePose,asleep,this.latteEffects.pour);
      }
      this.latteEffects.update(dt,this.physics,this.checkEscape);
    }
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const effect = this.effects[i]; effect.life -= dt;
      effect.velocity.y -= dt * 5;
      effect.mesh.position.addScaledVector(effect.velocity, dt);
      if (effect.life <= 0) this.effects.splice(i, 1);
    }
    this.syncEffects();
    // A fresh opening must show the exterior in the same frame that removes the plaster.
    const insideRoom = Math.max(Math.abs(this.camera.position.x), Math.abs(this.camera.position.z)) < 5;
    const exteriorVisible = this.phase === "landscape" || this.phase === "escaping" || this.physics.exteriorOpen;
    const meadowVisible = exteriorVisible && !(this.boardOpen && !this.viewTravel && this.board?.fillsLens);
    this.environment.landscape.update(this.time, meadowVisible,
      vegetationRay, dt, this.vegetationPointerRevision, previousVegetationRay, insideRoom);
    const propsMoving = this.physics.shadowsMoving;
    this.environment.updateCeiling();
    const filesMoving = this.environment.office.files.update(dt, this.camera);
    this.environment.office.updateDecorations(propsMoving || filesMoving);
    this.lighting.update(this.camera.position.z, this.physics.broken, propsMoving || this.hammer.shadowMoving || this.pickup.active || this.time - this.equipStart < .4);
    const boardDepth = this.board && this.boardOpen && !this.viewTravel ? this.camera.position.z - this.board.center.z : undefined;
    this.pigeon.update(this.time, dt, this.camera, this.phase === "landscape", this.reducedMotion, boardDepth);
    this.board?.setBirdInFront(this.pigeon.crossingBoard);
    this.camera.updateMatrixWorld(true);
    this.impactAudio.flush(this.camera);
    if (this.board) {
      this.board.root.visible = exteriorVisible;
      if (exteriorVisible) {
        const end = this.boardOpen ? 1 : 0;
        const blend = this.viewTravel ? THREE.MathUtils.lerp(this.viewTravel.boardBlend, end, this.viewBlend) : end;
        this.board.blend = blend;
        if (this.boardOpen && !this.viewTravel) this.board.paintReader(this.camera.position.x - this.board.center.x, this.board.center.y - this.camera.position.y);
      }
    } else {
      this.starGroup.visible = exteriorVisible;
      if (exteriorVisible) this.updateJobs(dt);
    }
    if (this.viewTravel && this.viewBlend >= 1) this.viewTravel = null;
    // The star and bird keep moving even when the mouse is still.
    if (this.phase === "landscape") this.updateCursor();
    if (++this.framesSinceHud >= 6) { this.framesSinceHud = 0; this.emit(); }
    const settledRoom = this.compact && this.phase === "office" && !exteriorVisible && !this.entryPaint
      && !this.weapon && !this.autoDemolition && !this.dragging && !this.officeGrab && !this.keys.size
      && !this.pendingDrops.size && !this.returningTools.size && !propsMoving && !this.physics.broken
      && !this.computer?.broken && !this.effects.length && !this.phoneMemes.mesh.count && !this.latteEffects.cupFlying;
    if (settledRoom) {
      const reelFrame = this.computer?.reelFrame ?? -1;
      // Always present a new reel frame. The small speaker rings and printer
      // feed need at most 30 Hz between frames; late static textures get 5 Hz.
      const refreshAfter = this.equipment.ambientMotion ? 1000 / 30 - 1 : 200;
      if (reelFrame === this.lastReelFrame && this.lastIdleView.equals(this.camera.matrixWorld) && now - this.lastIdlePaint < refreshAfter) return;
      this.lastIdleView.copy(this.camera.matrixWorld);
      this.lastReelFrame = reelFrame;
      this.lastIdlePaint = now;
    } else this.lastIdlePaint = -Infinity;
    this.renderer.autoClear = true;
    if (this.entryPaint) {
      this.entryPaint.draw(this.renderer, this.scene, this.deskModel.entryCamera(pullback, this.camera), 0, this.deskModel);
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    if (this.held.visible && this.phase === "office") {
      this.renderer.autoClear = false; this.renderer.clearDepth();
      this.renderer.render(this.weaponScene, this.weaponCamera);
    }
  };

  private snapshot = () => {
    this.camera.updateMatrixWorld();
    const project = (v: THREE.Vector3) => { const p = v.clone().project(this.camera); return { x: (p.x + 1) * this.host.clientWidth / 2, y: (1 - p.y) * this.host.clientHeight / 2, visible: p.z < 1 }; };
    const sortedFrames = [...this.fpsSamples].sort((a, b) => a - b);
    const pigeon = this.pigeon.snapshot();
    const computer = this.computer ? { broken: this.computer.broken, visible: this.environment.computerMount.visible, position: this.environment.computerMount.position.toArray(), velocity: this.computer.body.velocity.toArray(), sleepState: this.computer.body.sleepState } : null;
    const prints = this.physics.hangingObjects.map(({ object, pinned }) => ({ name: object.name, pinned,
      position: object.getWorldPosition(new THREE.Vector3()).toArray(), ...project(object.getWorldPosition(new THREE.Vector3())) }));
    const props = this.physics.props.filter(p => p.enabled).map(p => ({ name: p.object.name, position: p.object.position.toArray(), ...project(p.object.position) }));
    const latte = { iceLeft: this.latte.iceLeft, straw: this.latte.hasStraw, spent: this.latte.spent, lastShot: this.latteEffects.lastShot, cupFlying: this.latteEffects.cupFlying,
      fill: this.latte.fill, spilled: this.latte.spilled, up: new THREE.Vector3(0, 1, 0).applyQuaternion(this.latteTool.root.quaternion).y,
      shots: this.latteEffects.shots, hits: this.latteEffects.hits, ...this.latteEffects.counts };
    const board = this.board ? { center: project(this.board.center), visible: this.board.root.visible,
      blend: this.board.blend, pan: this.board.pan.toArray() } : null;
    return { board, beam: this.starBeam && { active: this.starBeam.active, pulses: this.starBeam.pulses, impulses: this.starBeam.thrown, contact: this.starBeam.contact.toArray() }, pizza: this.pizza && { available: this.pizza.available, spent: this.pizza.spent, pepperoniLeft: this.pizza.pepperoniLeft }, equipment: this.equipment.snapshot(project), radioPlaying: this.radioPlaying, latte, returning: [...this.returningTools.keys()].map(t => t.id), prints, props, grabbing: !!this.officeGrab, memes: { shots: this.phoneMemes.launched, hits: this.phoneMemes.hits, active: this.phoneMemes.mesh.count }, jobFilter: this.jobFilter, jobLayout: this.jobLayout, jobsGrid: this.jobLayout === "grid", gridSlots: this.gridSlots, crumble: this.physics.crumbleSnapshot(), pickup: { active: this.pickup.active, progress: this.pickup.progress, position: this.pickup.object?.position.toArray(), heldVisible: this.held.visible }, computer, pigeon: { ...pigeon, screen: project(new THREE.Vector3().fromArray(pigeon.position)) }, exteriorOpen: this.physics.exteriorOpen, shadowsMoving: this.physics.shadowsMoving, vegetation: this.environment.landscape.influenceSnapshot(), vegetationRevision: this.vegetationPointerRevision, fractures: this.physics.fractureSnapshot(), phase: this.phase, weapon: this.weapon, aim: this.pointer.toArray(), gunRotation: this.held.quaternion.toArray(), hammer: { shadowMoving: this.hammer.shadowMoving, visible: this.hammer.root.visible, position: this.hammer.root.position.toArray(), impact: this.hammer.lastImpact }, broken: this.physics.broken, debris: this.physics.debris.length, wallDebris: this.physics.debris.filter(piece => piece.wall).length, effects: this.effects.length, effectDrawCalls: Number(this.flashInstances.visible) + Number(this.dustInstances.visible), bodies: this.physics.world.bodies.length, drawCalls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles, frameMs: this.fpsSamples.reduce((a, b) => a + b, 0) / this.fpsSamples.length, frameP95Ms: sortedFrames[Math.floor(sortedFrames.length * 0.95)], camera: this.camera.position.toArray(), cameraRotation: this.camera.quaternion.toArray(), tools: this.tools.map(t => ({ id: t.id, objectVisible: t.root.visible, position: t.root.position.toArray(), home: t.home.toArray(), velocity: t.body?.velocity.toArray(), sleepState: t.body?.sleepState, ...project(t.hit.getWorldPosition(new THREE.Vector3())) })), walls: this.physics.panels.filter(p => !p.broken).map(p => ({ front: p.front, ...project(p.mesh.position) })), stars: this.stars.map(s => ({ ...project(s.mesh.position), key: s.job.key, included: s.included, layoutIndex: s.layoutIndex, scale: s.mesh.scale.x, hover: s.hover, color: s.mesh.material.color.toArray(), glowOpacity: s.glow.material.opacity, position: s.mesh.position.toArray(), home: s.home.toArray(), velocity: s.velocity.toArray(), recovering: s.recovering, dragging: this.starDrag?.star === s })) };
  };

  private disposeObject(object: THREE.Object3D) {
    object.traverse(child => { if (child instanceof THREE.Mesh) { child.geometry.dispose(); for (const material of Array.isArray(child.material) ? child.material : [child.material]) { Object.values(material).forEach(v => { if (v instanceof THREE.Texture) v.dispose(); }); material.dispose(); } } });
  }

  dispose() {
    if (this.disposed) return;
    this.stopFiring();
    this.impactAudio.dispose();
    this.computer?.disposeMedia();
    this.pauseRadio();
    this.finishOfficeGrab(); this.finishStarDrag(false); this.finishCorpseDrag(false);
    this.pickup.cancel();
    this.disposed = true; cancelAnimationFrame(this.raf); this.cleanup.forEach(fn => fn()); this.resizeObserver.disconnect();
    if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
    this.renderer.domElement.remove();
    // Three polls shader programs during async compilation. Keep their GPU
    // resources alive until that poll ends, including a fast route change/HMR.
    const release = () => { this.entryPaint?.dispose(); this.physics.dispose(); new Set(this.resources).forEach(resource => resource.dispose()); this.renderer.dispose(); };
    if (this.shaderWarmups.size) void Promise.allSettled([...this.shaderWarmups]).then(release);
    else release();
    delete (this.host as HTMLElement & { breakoutSnapshot?: () => unknown }).breakoutSnapshot;
  }
}
