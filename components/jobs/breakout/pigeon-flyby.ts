import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { ConvexHull } from "three/examples/jsm/math/ConvexHull.js";
import { shapePigeon, pigeonLight } from "./pigeon-plumage";
import { LandscapeContactSolver, type LandscapeContactBody } from "./landscape-contact";
import type { Resource } from "./weapons";

type DeadPigeon = {
  pose: THREE.Object3D; shadow: THREE.Object3D;
  normal: THREE.Vector3;
  velocity: number; impacts: number; impactStart: number; impactSpeed: number;
  groundedAt: number; settled: boolean; contactHeight: number; contactBottom: number; shadowOpacity: number;
  motion: THREE.Vector3; angular: THREE.Vector3; sleepTime: number;
};
type PickFrame = { time: number; left: number; top: number; right: number; bottom: number; width: number; height: number; distance: number; padding: number };
type CorpseDrag = {
  id: number; body: DeadPigeon; plane: THREE.Plane; localGrip: THREE.Vector3;
  target: THREE.Vector3; previous: THREE.Vector3; velocity: THREE.Vector3; acceleration: THREE.Vector3;
  sampleTime: number; moveTime: number;
};

/** One live mixer; every dead bird shares a baked pose, material and two batches. */
export class PigeonFlyby {
  private root = new THREE.Group();
  private staging = new THREE.Scene();
  private mixer: THREE.AnimationMixer | null = null;
  private flap: THREE.AnimationAction | null = null;
  private glide: THREE.AnimationAction | null = null;
  private loaded = false;
  private prepared = false;
  private warming = false;
  private disposed = false;
  private active = false;
  private nextPass = Infinity;
  private flightStart = -1;
  private duration = 7;
  private flightArc = .7;
  private nearBoard = false;
  private loadStarted = false;
  private boardCameraAtLaunch = new THREE.Vector3();
  private flights = 0;
  private error: string | null = null;
  private currentTime = 0;
  private from = new THREE.Vector3();
  private to = new THREE.Vector3();
  private up = new THREE.Vector3();
  private forward = new THREE.Vector3();
  private right = new THREE.Vector3();
  private direction = new THREE.Vector3();
  private target = new THREE.Vector3();
  private pickBounds = new THREE.Box3();
  private pickRay = new THREE.Ray();
  private pickInverse = new THREE.Matrix4();
  private pickPoint = new THREE.Vector3();
  private pickFrames: PickFrame[] = [];
  private pointerQuery: MediaQueryList | null;
  private deadBounds = new THREE.Box3();
  private deadSize = new THREE.Vector3();
  private supportPoint = new THREE.Vector3();
  private rotatedSamples: THREE.Vector3[] = [];
  private massCenter = new THREE.Vector3();
  private gripMesh: THREE.Mesh | null = null;
  private gripHits: THREE.Intersection[] = [];
  private basis = new THREE.Matrix4();
  private deadGeometry: THREE.BufferGeometry | null = null;
  private deadMaterial: THREE.Material | THREE.Material[] | null = null;
  private bodyBatch: THREE.InstancedMesh | null = null;
  private shadowBatch: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial> | null = null;
  private shadowMaterial: THREE.ShaderMaterial;
  private batchCapacity = 0;
  private batchDirty = false;
  private corpses: DeadPigeon[] = [];
  private corpseDrag: CorpseDrag | null = null;
  private corpseCenter = new THREE.Vector3();
  private dragPoint = new THREE.Vector3();
  private dragDelta = new THREE.Vector3();
  private centerWorld = new THREE.Vector3();
  private gripWorld = new THREE.Vector3();
  private lever = new THREE.Vector3();
  private acceleration = new THREE.Vector3();
  private angularStep = new THREE.Quaternion();
  private inverseRotation = new THREE.Quaternion();
  private localLever = new THREE.Vector3();
  private anchorStart = new THREE.Vector3();
  private shadowBounds = new THREE.Box3();
  private shadowSize = new THREE.Vector3();
  private contacts = new LandscapeContactSolver();
  private deadContactParts: THREE.Vector3[][] = [];
  private starContactParts = new WeakMap<THREE.BufferGeometry, THREE.Vector3[][]>();

  constructor(private scene: THREE.Scene, private renderer: THREE.WebGLRenderer, private resources: Resource[], private groundHeight: (x: number, z: number) => number = () => 0,
    private compileScene: (scene: THREE.Scene, camera: THREE.Camera, target?: THREE.Scene) => Promise<unknown> = (scene, camera, target) => renderer.compileAsync(scene, camera, target),
    private sound?: (cue: "flyby" | "impact", position: THREE.Vector3) => void) {
    this.pointerQuery = renderer.domElement?.ownerDocument?.defaultView?.matchMedia?.("(pointer: coarse)") ?? null;
    this.root.name = "Pigeon fly-by"; this.root.visible = false; this.staging.add(this.root);
    resources.push({ dispose: () => {
      this.disposed = true; this.reset(); this.mixer?.stopAllAction();
      if (this.mixer) this.mixer.uncacheRoot(this.mixer.getRoot());
      this.root.removeFromParent(); this.bodyBatch?.removeFromParent(); this.shadowBatch?.removeFromParent();
    } });
    this.shadowMaterial = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      vertexShader: "attribute float instanceOpacity;varying vec2 vUv;varying float vOpacity;void main(){vUv=uv;vOpacity=instanceOpacity;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}",
      fragmentShader: "varying vec2 vUv;varying float vOpacity;void main(){vec2 p=(vUv-.5)*2.;float r=length(p);float a=exp(-dot(p,p)*3.2)*(1.-smoothstep(.65,1.,r))*vOpacity;gl_FragColor=vec4(.035,.045,.025,a);}",
    });
    resources.push({ dispose: () => { this.bodyBatch?.dispose(); this.shadowBatch?.dispose(); this.shadowBatch?.geometry.dispose(); } }, this.shadowMaterial);
  }

  private load() {
    if (this.loadStarted || this.disposed) return;
    this.loadStarted = true;
    const resources = this.resources;
    void new GLTFLoader().loadAsync("/models/jobs-breakout/pigeon.glb?v=dead-persistent-2").then(gltf => {
      const owned = new Set<Resource>();
      gltf.scene.traverse(object => {
        if (!(object instanceof THREE.Mesh)) return;
        if (object instanceof THREE.SkinnedMesh) shapePigeon(object.geometry);
        owned.add(object.geometry); object.castShadow = false; object.receiveShadow = false;
        if (object instanceof THREE.SkinnedMesh) { owned.add(object.skeleton); object.frustumCulled = false; }
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
          owned.add(material);
          if (material instanceof THREE.MeshStandardMaterial) {
            material.roughness = .73; material.metalness = 0; material.envMapIntensity = .2;
            material.onBeforeCompile = pigeonLight;
            material.customProgramCacheKey = () => "pigeon-daylight-v2";
          }
          for (const value of Object.values(material)) if (value instanceof THREE.Texture) {
            owned.add(value); if (!this.disposed) this.renderer.initTexture(value);
          }
        }
      });
      if (this.disposed) { owned.forEach(resource => resource.dispose()); return; }
      resources.push(...owned);
      this.mixer = new THREE.AnimationMixer(gltf.scene);
      const flap = gltf.animations.find(clip => /flapping/i.test(clip.name));
      const glide = gltf.animations.find(clip => /gliding/i.test(clip.name));
      const dead = gltf.animations.find(clip => clip.name === "Dead");
      if (!flap || !glide) throw new Error("Pigeon flight clips missing");
      this.flap = this.mixer.clipAction(flap).setEffectiveWeight(0).play();
      this.glide = this.mixer.clipAction(glide).setEffectiveWeight(1).play();
      this.mixer.setTime(.3); gltf.scene.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(gltf.scene), center = bounds.getCenter(new THREE.Vector3());
      const width = bounds.getSize(new THREE.Vector3()).x;
      const art = new THREE.Group(), scale = 1.65 / Math.max(width, .01);
      art.scale.setScalar(scale); art.position.copy(center).multiplyScalar(-scale);
      art.add(gltf.scene); this.root.add(art);
      this.pickBounds.makeEmpty();
      // Sample flight poses once for forgiving picking, without live skin raycasts.
      for (const [action, clip] of [[this.flap, flap], [this.glide, glide]] as const) {
        this.flap.setEffectiveWeight(action === this.flap ? 1 : 0);
        this.glide.setEffectiveWeight(action === this.glide ? 1 : 0);
        for (const fraction of [0, .25, .5, .75]) {
          this.mixer.setTime(clip.duration * fraction); this.root.updateMatrixWorld(true);
          gltf.scene.traverse(object => { if (object instanceof THREE.SkinnedMesh) object.computeBoundingBox(); });
          this.pickBounds.union(new THREE.Box3().setFromObject(art));
        }
      }
      this.pickBounds.expandByScalar(.16);
      if (dead) {
        // Bake skin + corrective morph once, keeping the authored upright pose.
        // UVs/material stay shared; dead birds need no skeletons or mixers.
        this.flap.setEffectiveWeight(0); this.glide.setEffectiveWeight(0);
        const action = this.mixer.clipAction(dead).setEffectiveWeight(1).play();
        this.mixer.setTime(0); this.root.updateMatrixWorld(true);
        let source: THREE.Mesh | undefined;
        this.root.traverse(object => { if (object instanceof THREE.Mesh && !source) source = object; });
        if (!source) throw new Error("Pigeon dead mesh missing");
        const geometry = source.geometry.clone();
        const position = new THREE.Float32BufferAttribute(source.geometry.getAttribute("position").count * 3, 3);
        const point = new THREE.Vector3();
        const sourceNormal = source.geometry.getAttribute("normal");
        const normal = sourceNormal ? new THREE.Float32BufferAttribute(position.count * 3, 3) : null;
        const morphNormals = source.geometry.morphAttributes.normal ?? [], influences = source.morphTargetInfluences ?? [];
        const normalBase = source.geometry.morphTargetsRelative ? 1 : 1 - influences.reduce((sum, weight) => sum + weight, 0);
        const objectNormal = new THREE.Matrix3().getNormalMatrix(source.matrixWorld);
        const direction = new THREE.Vector3(), morph = new THREE.Vector3();
        const skinMatrix = new THREE.Matrix4(), skinNormal = new THREE.Matrix3();
        const skinIndex = source.geometry.getAttribute("skinIndex"), skinWeight = source.geometry.getAttribute("skinWeight");
        if (source instanceof THREE.SkinnedMesh) source.skeleton.update();
        const points: THREE.Vector3[] = [];
        for (let i = 0; i < position.count; i++) {
          source.getVertexPosition(i, point).applyMatrix4(source.matrixWorld);
          position.setXYZ(i, point.x, point.y, point.z); points.push(point.clone());
          if (normal && sourceNormal) {
            // Match Three's morph/skin normal shader, retaining authored smooth
            // normals across UV seams rather than recalculating split faces.
            direction.fromBufferAttribute(sourceNormal, i);
            if (morphNormals.length) {
              direction.multiplyScalar(normalBase);
              morphNormals.forEach((attribute, index) => {
                if (influences[index]) direction.addScaledVector(morph.fromBufferAttribute(attribute, i), influences[index]);
              });
            }
            if (source instanceof THREE.SkinnedMesh) {
              skinMatrix.elements.fill(0);
              for (let joint = 0; joint < 4; joint++) {
                const weight = skinWeight.getComponent(i, joint), offset = skinIndex.getComponent(i, joint) * 16;
                if (weight) for (let element = 0; element < 16; element++) skinMatrix.elements[element] += weight * source.skeleton.boneMatrices![offset + element];
              }
              skinMatrix.premultiply(source.bindMatrixInverse).multiply(source.bindMatrix);
              direction.applyMatrix3(skinNormal.setFromMatrix4(skinMatrix));
            }
            direction.applyMatrix3(objectNormal).normalize(); normal.setXYZ(i, direction.x, direction.y, direction.z);
          }
        }
        geometry.setAttribute("position", position); geometry.morphAttributes = {};
        geometry.deleteAttribute("skinIndex"); geometry.deleteAttribute("skinWeight"); geometry.deleteAttribute("tangent");
        if (normal) geometry.setAttribute("normal", normal); else geometry.computeVertexNormals();
        geometry.computeBoundingBox(); geometry.computeBoundingSphere();
        this.deadGeometry = geometry; this.deadMaterial = source.material; resources.push(geometry);
        this.deadBounds.setFromPoints(points); this.deadBounds.getSize(this.deadSize);
        this.deadBounds.getCenter(this.massCenter);
        this.gripMesh = new THREE.Mesh(geometry, source.material); this.gripMesh.matrixAutoUpdate = false;
        action.stop();
        const hull = new ConvexHull().setFromPoints(points), support = new Set<THREE.Vector3>();
        // The long tail makes a bounding-box centre a poor centre of mass.
        // Integrate the convex volume once so off-centre grips hang naturally.
        const reference = this.massCenter.clone(), weighted = new THREE.Vector3();
        const ab = new THREE.Vector3(), ac = new THREE.Vector3(), ad = new THREE.Vector3();
        let volume = 0;
        for (const face of hull.faces) {
          let edge = face.edge;
          do { support.add(edge.head().point); edge = edge.next; } while (edge !== face.edge);
          const a = face.edge.head().point, b = face.edge.next.head().point, c = face.edge.prev.head().point;
          const weight = Math.abs(ab.copy(a).sub(reference).dot(ac.copy(b).sub(reference).cross(ad.copy(c).sub(reference)))) / 6;
          weighted.addScaledVector(ab.copy(reference).add(a).add(b).add(c), weight * .25); volume += weight;
        }
        if (volume > 1e-9) this.massCenter.copy(weighted).multiplyScalar(1 / volume);
        // Separate cross-sections keep the space under the beak and above the
        // narrow tail free. Collision and ground contact use the folded mesh.
        const axis = this.deadSize.z >= this.deadSize.x ? "z" : "x";
        const slices = Array.from({ length: 5 }, () => [] as THREE.Vector3[]);
        for (const point of points) {
          const section = (point[axis] - this.deadBounds.min[axis]) / this.deadSize[axis] * slices.length;
          const i = Math.min(slices.length - 1, Math.floor(section));
          slices[i].push(point);
          if (i > 0 && section - i < .12) slices[i - 1].push(point);
        }
        this.deadContactParts = slices.filter(slice => slice.length >= 4).map(slice => {
          const extrema = new Set<THREE.Vector3>();
          for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
            if (!x && !y && !z) continue;
            let best = slice[0], max = -Infinity;
            for (const p of slice) { const d = p.x * x + p.y * y + p.z * z; if (d > max) { best = p; max = d; } }
            extrema.add(best);
          }
          return [...extrema];
        });
        this.rotatedSamples = [...support];
        this.ensureCapacity(8);
      }
      this.flap.setEffectiveWeight(0); this.glide.setEffectiveWeight(1); this.mixer.setTime(.3);
      this.loaded = true;
    }).catch(error => { if (!this.disposed) this.error = String(error); });
  }

  private ensureCapacity(required: number) {
    if (required <= this.batchCapacity || !this.deadGeometry || !this.deadMaterial) return;
    const capacity = Math.max(8, this.batchCapacity * 2, required);
    const destination = this.prepared ? this.scene : this.staging;
    this.bodyBatch?.removeFromParent(); this.bodyBatch?.dispose();
    this.shadowBatch?.removeFromParent(); this.shadowBatch?.dispose(); this.shadowBatch?.geometry.dispose();
    this.bodyBatch = new THREE.InstancedMesh(this.deadGeometry, this.deadMaterial, capacity);
    this.bodyBatch.name = "Dead pigeons"; this.bodyBatch.frustumCulled = false;
    this.bodyBatch.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.bodyBatch.count = 0; this.bodyBatch.visible = false;
    const shadowGeometry = new THREE.PlaneGeometry(1, 1);
    shadowGeometry.setAttribute("instanceOpacity", new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage));
    this.shadowBatch = new THREE.InstancedMesh(shadowGeometry, this.shadowMaterial, capacity);
    this.shadowBatch.name = "Dead pigeon contact shadows"; this.shadowBatch.frustumCulled = false;
    this.shadowBatch.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.shadowBatch.count = 0; this.shadowBatch.visible = false;
    destination.add(this.bodyBatch, this.shadowBatch);
    this.batchCapacity = capacity; this.batchDirty = true;
  }

  private syncCorpses() {
    if (!this.bodyBatch || !this.shadowBatch || !this.batchDirty) return;
    const opacity = this.shadowBatch.geometry.getAttribute("instanceOpacity") as THREE.InstancedBufferAttribute;
    let shadowCount = 0;
    for (const [index, body] of this.corpses.entries()) {
      body.pose.updateMatrix(); this.bodyBatch.setMatrixAt(index, body.pose.matrix);
      body.shadow.updateMatrix(); this.shadowBatch.setMatrixAt(shadowCount, body.shadow.matrix);
      opacity.setX(shadowCount++, body.shadowOpacity);
    }
    this.bodyBatch.count = this.corpses.length; this.bodyBatch.visible = this.corpses.length > 0;
    this.shadowBatch.count = shadowCount; this.shadowBatch.visible = shadowCount > 0;
    this.bodyBatch.instanceMatrix.needsUpdate = true;
    this.shadowBatch.instanceMatrix.needsUpdate = true; opacity.needsUpdate = true; this.batchDirty = false;
  }

  private launch(time: number, camera: THREE.PerspectiveCamera, boardDepth?: number) {
    this.pickFrames.length = 0;
    this.flightStart = time; this.flights++;
    const close = boardDepth !== undefined;
    this.boardCameraAtLaunch.copy(camera.position);
    this.duration = close ? 4.8 : 6.8 + Math.random() * 1.8;
    const distance = close ? boardDepth * .74 : 17 + Math.random() * 6;
    const side = this.flights % 2 ? 1 : -1;
    const halfHeight = Math.tan(THREE.MathUtils.degToRad(camera.fov * .5)) * distance;
    const halfWidth = halfHeight * camera.aspect;
    const scale = close ? Math.min(.45, Math.min(halfHeight, halfWidth) * .28) : 1;
    this.root.scale.setScalar(scale);
    const extent = halfWidth + (close ? scale * 1.1 : 3);
    this.flightArc = close ? halfHeight * .065 : .7;
    this.forward.set(0, 0, -1).applyQuaternion(camera.quaternion);
    this.right.set(1, 0, 0).applyQuaternion(camera.quaternion);
    this.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    this.target.copy(camera.position).addScaledVector(this.forward, distance).addScaledVector(this.up, halfHeight * (close ? .55 : .4 + Math.random() * .2));
    this.from.copy(this.target).addScaledVector(this.right, extent * side);
    this.to.copy(this.target).addScaledVector(this.right, -extent * side).addScaledVector(this.up, close ? halfHeight * .1 : .6);
    this.mixer?.setTime(Math.random() * .3); this.root.visible = true;
    this.sound?.("flyby", this.from);
  }

  private scheduleNextPass(time: number) {
    this.nextPass = time + 24 + Math.random() * 14;
  }

  /** Cache the pixels about to be rendered, including a brief moving-target grace. */
  private preparePickFrame(camera: THREE.PerspectiveCamera) {
    const canvas = this.renderer.domElement, width = canvas?.clientWidth ?? 0, height = canvas?.clientHeight ?? 0;
    if (width <= 0 || height <= 0) { this.pickFrames.length = 0; return; }
    camera.updateMatrixWorld(); this.root.updateWorldMatrix(true, false);
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (let corner = 0; corner < 8; corner++) {
      this.pickPoint.set(corner & 1 ? this.pickBounds.max.x : this.pickBounds.min.x,
        corner & 2 ? this.pickBounds.max.y : this.pickBounds.min.y, corner & 4 ? this.pickBounds.max.z : this.pickBounds.min.z)
        .applyMatrix4(this.root.matrixWorld).project(camera);
      if (!Number.isFinite(this.pickPoint.x + this.pickPoint.y + this.pickPoint.z) || this.pickPoint.z < -1 || this.pickPoint.z > 1) {
        this.pickFrames.length = 0; return;
      }
      const x = (this.pickPoint.x + 1) * width * .5, y = (1 - this.pickPoint.y) * height * .5;
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
    const padding = this.pointerQuery?.matches ? 18 : 12;
    // A behind-camera, off-screen or malformed projection cannot capture sky.
    if (right < 0 || bottom < 0 || left > width || top > height || right - left > width * .5 || bottom - top > height * .5) {
      this.pickFrames.length = 0; return;
    }
    if (this.pickFrames[0]?.width !== width || this.pickFrames[0]?.height !== height) this.pickFrames.length = 0;
    while (this.pickFrames.length && this.pickFrames[0].time < this.currentTime - .1) this.pickFrames.shift();
    this.pickFrames.push({ time: this.currentTime, left, top, right, bottom, width, height, padding, distance: camera.position.distanceTo(this.root.position) });
  }

  /** Live-bird picking is separate from the draggable bodies on the grass. */
  hitTest(raycaster: THREE.Raycaster) {
    if (this.disposed || !this.deadGeometry || !this.prepared || !this.root.visible || this.flightStart < 0) return false;
    this.root.updateWorldMatrix(true, false); this.pickInverse.copy(this.root.matrixWorld).invert();
    this.pickRay.copy(raycaster.ray).applyMatrix4(this.pickInverse);
    if (this.pickRay.intersectBox(this.pickBounds, this.pickPoint)) {
      this.pickPoint.applyMatrix4(this.root.matrixWorld);
      const distance = this.pickPoint.distanceTo(raycaster.ray.origin);
      if (distance >= raycaster.near && distance <= raycaster.far) return true;
    }
    if (!(raycaster.camera instanceof THREE.PerspectiveCamera)) return false;
    // Use the same screen coordinates as setFromCamera. Retain 100ms of seen
    // positions so a small bird cannot slip out from under a human click.
    raycaster.ray.at(1, this.pickPoint).project(raycaster.camera);
    if (!Number.isFinite(this.pickPoint.x + this.pickPoint.y) || Math.abs(this.pickPoint.x) > 1 || Math.abs(this.pickPoint.y) > 1) return false;
    for (let i = this.pickFrames.length - 1; i >= 0; i--) {
      const frame = this.pickFrames[i];
      if (frame.time < this.currentTime - .1 || frame.distance < raycaster.near || frame.distance > raycaster.far) continue;
      const x = (this.pickPoint.x + 1) * frame.width * .5, y = (1 - this.pickPoint.y) * frame.height * .5;
      const dx = Math.max(frame.left - x, 0, x - frame.right), dy = Math.max(frame.top - y, 0, y - frame.bottom);
      if (dx * dx + dy * dy <= frame.padding * frame.padding) return true;
    }
    return false;
  }

  private corpseIntersection(body: DeadPigeon, raycaster: THREE.Raycaster) {
    body.pose.updateMatrix(); this.pickInverse.copy(body.pose.matrix).invert();
    this.pickRay.copy(raycaster.ray).applyMatrix4(this.pickInverse);
    if (!this.gripMesh || !this.pickRay.intersectBox(this.deadBounds, this.pickPoint)) return Infinity;
    // Static mesh only: narrow picking runs after the cheap bounds test. The
    // grab point is on the actual bird, never on an empty corner of its box.
    this.gripMesh.matrixWorld.copy(body.pose.matrix); this.gripHits.length = 0;
    this.gripMesh.raycast(raycaster, this.gripHits);
    let nearest = Infinity;
    for (const hit of this.gripHits) if (hit.distance < nearest) { nearest = hit.distance; this.pickPoint.copy(hit.point); }
    return nearest;
  }

  /** Stable one-based id; bounds shortlist then the actual baked mesh surface. */
  hitCorpse(raycaster: THREE.Raycaster): number | null {
    if (this.disposed || !this.active || !this.prepared || !this.deadGeometry) return null;
    let nearest = Infinity, id: number | null = null;
    for (const [index, body] of this.corpses.entries()) {
      const distance = this.corpseIntersection(body, raycaster);
      if (distance < nearest) { nearest = distance; id = index + 1; }
    }
    return id;
  }

  get isCorpseDragging() { return this.corpseDrag !== null; }

  beginCorpseDrag(id: number, raycaster: THREE.Raycaster, camera: THREE.Camera) {
    if (this.disposed || !this.active || !this.prepared || this.corpseDrag) return false;
    const body = this.corpses[id - 1];
    if (!body || !Number.isFinite(this.corpseIntersection(body, raycaster))) return false;
    const now = performance.now();
    camera.getWorldDirection(this.direction);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(this.direction, this.pickPoint);
    this.corpseDrag = { id, body, plane, localGrip: this.pickPoint.clone().applyMatrix4(this.pickInverse),
      target: this.pickPoint.clone(), previous: this.pickPoint.clone(), velocity: new THREE.Vector3(), acceleration: new THREE.Vector3(), sampleTime: now, moveTime: -Infinity };
    body.settled = false; body.sleepTime = 0; body.motion.set(0, 0, 0); body.velocity = 0;
    return true;
  }

  moveCorpseDrag(raycaster: THREE.Raycaster) {
    const drag = this.corpseDrag;
    if (!drag || !raycaster.ray.intersectPlane(drag.plane, this.dragPoint)) return;
    if (!Number.isFinite(this.dragPoint.x + this.dragPoint.y + this.dragPoint.z)) return;
    const now = performance.now(), elapsed = (now - drag.sampleTime) / 1000;
    // Ignore sub-millisecond event bursts when estimating throw speed, while
    // still following their target. Long pauses cannot produce a stale throw.
    if (elapsed >= .002) {
      this.dragDelta.copy(this.dragPoint).sub(drag.previous).multiplyScalar(1 / elapsed).clampLength(0, 24);
      if (elapsed > .15) { drag.velocity.set(0, 0, 0); drag.acceleration.set(0, 0, 0); }
      else {
        this.acceleration.copy(drag.velocity);
        drag.velocity.lerp(this.dragDelta, 1 - Math.exp(-elapsed * 24));
        drag.acceleration.copy(drag.velocity).sub(this.acceleration).multiplyScalar(1 / elapsed).clampLength(0, 65);
      }
      drag.previous.copy(this.dragPoint); drag.sampleTime = now;
    }
    if (this.dragPoint.distanceToSquared(drag.target) > .000001) drag.moveTime = now;
    drag.target.copy(this.dragPoint);
  }

  endCorpseDrag(throwIt = true) {
    const drag = this.corpseDrag;
    if (!drag) return;
    this.corpseDrag = null;
    const body = drag.body;
    body.motion.copy(throwIt && performance.now() - drag.moveTime < 120 ? drag.velocity : this.dragDelta.set(0, 0, 0)).clampLength(0, 22);
    if (throwIt) {
      // The centre also has the tangential velocity of a swinging object,
      // even when the pointer pauses briefly before letting go.
      this.lever.copy(this.massCenter).sub(drag.localGrip).multiply(body.pose.scale).applyQuaternion(body.pose.quaternion);
      body.motion.add(this.dragDelta.crossVectors(body.angular, this.lever)).clampLength(0, 22);
    } else body.angular.set(0, 0, 0);
    body.velocity = body.motion.y; body.groundedAt = -1; body.settled = false; body.sleepTime = 0;
  }

  /** Fold the wings at the live pose and carry flight momentum into the fall. */
  triggerFall() {
    if (this.disposed || !this.deadGeometry || !this.root.visible || this.flightStart < 0) return false;
    const pose = new THREE.Object3D();
    pose.position.copy(this.root.position); pose.quaternion.copy(this.root.quaternion); pose.scale.copy(this.root.scale);
    const phase = (this.currentTime - this.flightStart) / this.duration;
    const motion = this.to.clone().sub(this.from).addScaledVector(this.up, Math.cos(phase * Math.PI) * Math.PI * this.flightArc).divideScalar(this.duration);
    const angular = new THREE.Vector3(.65, .16, this.flights % 2 ? 1.7 : -1.7).applyQuaternion(pose.quaternion);
    const body: DeadPigeon = { pose, shadow: new THREE.Object3D(), normal: new THREE.Vector3(0, 1, 0),
      velocity: motion.y, impacts: 0, impactStart: -1, impactSpeed: 0, groundedAt: -1, settled: false,
      contactHeight: 0, contactBottom: 0, shadowOpacity: 0, motion, angular, sleepTime: 0 };
    this.corpses.push(body);
    this.terrainFrame(body); this.groundContact(body); this.updateShadow(body, this.currentTime);
    this.ensureCapacity(this.corpses.length); this.batchDirty = true; this.syncCorpses();
    this.root.visible = false; this.flightStart = -1;
    this.pickFrames.length = 0;
    this.scheduleNextPass(this.currentTime);
    this.sound?.("impact", pose.position);
    return true;
  }

  reset() {
    this.root.visible = false; this.active = false; this.flightStart = -1; this.nextPass = Infinity;
    this.pickFrames.length = 0;
    this.corpseDrag = null;
    this.corpses.length = 0;
    if (this.bodyBatch) { this.bodyBatch.count = 0; this.bodyBatch.visible = false; }
    if (this.shadowBatch) { this.shadowBatch.count = 0; this.shadowBatch.visible = false; }
    this.batchDirty = false;
    this.resetContacts();
  }

  resetContacts() { this.contacts.reset(); }

  private starParts(geometry: THREE.BufferGeometry) {
    const cached = this.starContactParts.get(geometry); if (cached) return cached;
    const shapes = (geometry as THREE.ExtrudeGeometry).parameters?.shapes;
    const shape = Array.isArray(shapes) ? shapes[0] : shapes;
    if (!shape) return [];
    const outline = shape.extractPoints(2).shape;
    if (outline[0].equals(outline[outline.length - 1])) outline.pop();
    geometry.computeBoundingBox();
    const low = geometry.boundingBox?.min.z ?? -.095, high = geometry.boundingBox?.max.z ?? .095;
    const parts = THREE.ShapeUtils.triangulateShape(outline, []).map(triangle => triangle.flatMap(index => {
      const point = outline[index];
      return [new THREE.Vector3(point.x, point.y, low), new THREE.Vector3(point.x, point.y, high)];
    }));
    this.starContactParts.set(geometry, parts); return parts;
  }

  /** Call after star motion, before labels/glows. Contacts retain each body's depth and scale. */
  resolveStarContacts(stars: { mesh: THREE.Mesh; velocity: THREE.Vector3; held: boolean }[], camera: THREE.PerspectiveCamera, dt: number) {
    if (this.disposed || !this.active) return;
    const bodies: LandscapeContactBody[] = stars.map(star => ({ key: star.mesh, object: star.mesh, velocity: star.velocity,
      parts: this.starParts(star.mesh.geometry), held: star.held, active: star.held || star.velocity.lengthSq() > .16, inverseMass: 1 }));
    for (const body of this.corpses) {
      bodies.push({ key: body, object: body.pose, velocity: body.motion, parts: this.deadContactParts,
        held: this.corpseDrag?.body === body, active: !body.settled, inverseMass: .25,
        translate: delta => {
          body.pose.position.add(delta);
          const correction = this.groundContact(body);
          if (correction > 0) { body.pose.position.y += correction; body.contactBottom += correction; }
        } });
    }
    const changed = this.contacts.solve(bodies, camera, dt);
    for (const body of this.corpses) if (changed.has(body)) {
      body.settled = false; body.sleepTime = 0; body.velocity = body.motion.y;
      this.terrainFrame(body); this.updateShadow(body, this.currentTime); this.batchDirty = true;
    }
    this.syncCorpses();
  }

  private groundContact(body: DeadPigeon) {
    body.pose.updateMatrix();
    let correction = -Infinity;
    const origin = body.pose.position;
    const height = this.groundHeight(origin.x, origin.z), reach = (this.deadGeometry!.boundingSphere!.radius + this.massCenter.length()) * body.pose.scale.x;
    if (origin.y - height > reach * 1.7 + .12) {
      body.contactBottom = origin.y - reach; body.contactHeight = height; return height - body.contactBottom;
    }
    for (const point of this.rotatedSamples) {
      this.pickPoint.copy(point).applyMatrix4(body.pose.matrix);
      const ground = this.groundHeight(this.pickPoint.x, this.pickPoint.z), required = ground + .025 - this.pickPoint.y;
      if (required > correction) { correction = required; this.supportPoint.copy(this.pickPoint); body.contactHeight = ground; body.contactBottom = this.pickPoint.y; }
    }
    return correction;
  }

  private terrainFrame(body: DeadPigeon) {
    const { x, z } = body.pose.position, offset = .3;
    body.normal.set(this.groundHeight(x - offset, z) - this.groundHeight(x + offset, z), offset * 2,
      this.groundHeight(x, z - offset) - this.groundHeight(x, z + offset)).normalize();
    this.forward.set(0, 0, 1).projectOnPlane(body.normal).normalize();
    this.right.crossVectors(body.normal, this.forward).normalize();
  }

  private updateShadow(body: DeadPigeon, time: number) {
    const pose = body.pose;
    pose.updateMatrix();
    body.shadow.position.set(pose.position.x, this.groundHeight(pose.position.x, pose.position.z) + .035, pose.position.z);
    body.shadow.quaternion.setFromRotationMatrix(this.basis.makeBasis(this.right, this.direction.copy(this.forward).negate(), body.normal));
    const height = Math.max(0, body.contactBottom - body.contactHeight);
    this.shadowBounds.copy(this.deadBounds).applyMatrix4(pose.matrix).getSize(this.shadowSize);
    body.shadow.scale.set(Math.max(.1, this.shadowSize.x * 1.8 + height * .2), Math.max(.1, this.shadowSize.z * 1.65 + height * .2), 1);
    const impact = body.impactStart < 0 ? 0 : Math.exp(-Math.max(0, time - body.impactStart) * 7) * .13;
    body.shadowOpacity = .3 / (1 + height * .4) + impact;
    pose.updateMatrix();
  }

  private integrateRotation(body: DeadPigeon, step: number) {
    const speed = body.angular.length();
    if (speed < .00001 || step <= 0) return;
    this.direction.copy(body.angular).multiplyScalar(1 / speed);
    body.pose.quaternion.premultiply(this.angularStep.setFromAxisAngle(this.direction, speed * step)).normalize();
  }

  private updatePhysicalCorpse(body: DeadPigeon, time: number, dt: number) {
    const drag = this.corpseDrag?.body === body ? this.corpseDrag : null;
    const delta = Math.max(0, Math.min(dt, .05)), steps = Math.max(1, Math.ceil(delta * 120 - .02)), step = delta / steps;
    body.pose.updateMatrix();
    if (drag) this.anchorStart.copy(drag.localGrip).applyMatrix4(body.pose.matrix);
    for (let i = 0; i < steps; i++) {
      this.centerWorld.copy(this.massCenter).multiply(body.pose.scale).applyQuaternion(body.pose.quaternion).add(body.pose.position);
      if (drag) {
        // Gravity acts about the selected surface point. Pointer acceleration
        // adds a little drag lag, so the weight hangs and swings from the grip.
        this.lever.copy(this.massCenter).sub(drag.localGrip).multiply(body.pose.scale).applyQuaternion(body.pose.quaternion);
        this.acceleration.set(0, -34, 0).addScaledVector(drag.acceleration, -.65);
        this.dragDelta.crossVectors(this.lever, this.acceleration).applyQuaternion(this.inverseRotation.copy(body.pose.quaternion).invert());
        this.localLever.copy(this.massCenter).sub(drag.localGrip).multiply(body.pose.scale);
        const scaleSquared = body.pose.scale.x ** 2, { x: sx, y: sy, z: sz } = this.deadSize;
        const { x: rx, y: ry, z: rz } = this.localLever;
        // An elongated body turns more easily around its long axis. Include
        // the grip's parallel-axis inertia rather than treating it as a ball.
        this.dragDelta.set(this.dragDelta.x / Math.max(.1, (sy * sy + sz * sz) * scaleSquared / 20 + ry * ry + rz * rz),
          this.dragDelta.y / Math.max(.1, (sx * sx + sz * sz) * scaleSquared / 20 + rx * rx + rz * rz),
          this.dragDelta.z / Math.max(.1, (sx * sx + sy * sy) * scaleSquared / 20 + rx * rx + ry * ry)).applyQuaternion(body.pose.quaternion);
        body.angular.addScaledVector(this.dragDelta, step).multiplyScalar(Math.exp(-1.2 * step)).clampLength(0, 7);
        this.integrateRotation(body, step);
        this.gripWorld.lerpVectors(this.anchorStart, drag.target, (i + 1) / steps);
        this.lever.copy(drag.localGrip).multiply(body.pose.scale).applyQuaternion(body.pose.quaternion);
        body.pose.position.copy(this.gripWorld).sub(this.lever);
        if (step > 0) {
          this.dragDelta.copy(this.massCenter).multiply(body.pose.scale).applyQuaternion(body.pose.quaternion).add(body.pose.position);
          body.motion.copy(this.dragDelta).sub(this.centerWorld).multiplyScalar(1 / step).clampLength(0, 30);
        }
        drag.acceleration.multiplyScalar(Math.exp(-10 * step));
      } else {
        body.motion.y -= 19 * step;
        body.motion.x *= Math.exp(-.18 * step); body.motion.z *= Math.exp(-.18 * step);
        this.centerWorld.addScaledVector(body.motion, step);
        body.angular.multiplyScalar(Math.exp(-.2 * step)); this.integrateRotation(body, step);
        this.lever.copy(this.massCenter).multiply(body.pose.scale).applyQuaternion(body.pose.quaternion);
        body.pose.position.copy(this.centerWorld).sub(this.lever);
      }
      this.terrainFrame(body);
      const correction = this.groundContact(body), wasGrounded = body.groundedAt >= 0;
      if (correction >= 0) {
        body.pose.position.y += correction; body.contactBottom += correction;
        if (!wasGrounded && body.motion.y < -1) {
          body.impacts++; body.impactStart = time; body.impactSpeed = -body.motion.y;
        }
        body.groundedAt = wasGrounded ? body.groundedAt : time;
        if (!drag) {
          // A projecting wing, breast or tail takes the load first. The
          // contact impulse turns the body around its weight, then dissipates.
          this.lever.copy(this.supportPoint).sub(this.centerWorld);
          const impact = wasGrounded ? 0 : Math.min(3.6, Math.max(0, -body.motion.dot(body.normal)));
          const torque = Math.min(9, 2.4 / Math.max(.04, this.deadSize.lengthSq()));
          body.angular.addScaledVector(this.dragDelta.crossVectors(this.lever, body.normal), impact * torque).clampLength(0, 5);
        }
        body.motion.y = Math.max(0, body.motion.y);
        body.angular.multiplyScalar(Math.exp(-(drag ? 2.2 : 12) * step));
        if (!drag) {
          const speed = Math.hypot(body.motion.x, body.motion.z), friction = Math.max(0, speed - 12 * step);
          if (speed > 0) { body.motion.x *= friction / speed; body.motion.z *= friction / speed; }
        }
      } else if (correction < -.045 || body.motion.y > .15) body.groundedAt = -1;
    }
    body.velocity = body.motion.y;
    if (!drag && body.groundedAt >= 0 && body.motion.lengthSq() < .015 && body.angular.lengthSq() < .006) body.sleepTime += delta;
    else body.sleepTime = 0;
    if (body.sleepTime > .5) {
      body.motion.set(0, 0, 0); body.angular.set(0, 0, 0); body.velocity = 0;
      const correction = this.groundContact(body); body.pose.position.y += correction; body.contactBottom += correction;
      body.settled = true;
    }
    this.updateShadow(body, time);
  }

  get crossingBoard() {
    return this.nearBoard && (this.root.visible || this.corpses.some(body => body.groundedAt < 0));
  }

  update(time: number, dt: number, camera: THREE.PerspectiveCamera, outside: boolean, reducedMotion: boolean, boardDepth?: number) {
    this.currentTime = time;
    if (!outside) { if (this.active || this.corpses.length) this.reset(); return; }
    if (reducedMotion) {
      this.root.visible = false; this.active = false; this.flightStart = -1;
      this.pickFrames.length = 0; this.endCorpseDrag(false);
      // Keep landed bodies. If the preference changes during a fall, place
      // that body on the grass immediately rather than freezing it in the air.
      for (const body of this.corpses) if (!body.settled) {
        body.groundedAt = time; body.velocity = 0;
        body.motion.set(0, 0, 0); body.angular.set(0, 0, 0); this.terrainFrame(body);
        // Put the body close enough to resolve its actual contact vertices.
        body.pose.position.y = this.groundHeight(body.pose.position.x, body.pose.position.z);
        const correction = this.groundContact(body); body.pose.position.y += correction; body.contactBottom += correction;
        body.settled = true; this.updateShadow(body, time + 1); this.batchDirty = true;
      }
      this.syncCorpses(); return;
    }
    this.load();
    if (!this.active || this.nearBoard !== (boardDepth !== undefined)) {
      if (!this.active) this.nextPass = time + (boardDepth !== undefined ? 4.5 : 6);
      else if (this.flightStart >= 0) this.scheduleNextPass(time);
      this.active = true; this.nearBoard = boardDepth !== undefined;
      this.root.visible = false; this.flightStart = -1; this.pickFrames.length = 0;
    }
    if (!this.loaded || this.disposed) return;
    if (!this.prepared) {
      if (!this.warming) {
        this.warming = true;
        void this.compileScene(this.staging, camera, this.scene).then(() => {
          if (!this.disposed) {
            this.scene.add(this.root);
            if (this.bodyBatch && this.shadowBatch) this.scene.add(this.bodyBatch, this.shadowBatch);
            this.prepared = true;
          }
        }).catch(error => { this.error = String(error); });
      }
      return;
    }
    for (const body of this.corpses) if (!body.settled) { this.updatePhysicalCorpse(body, time, dt); this.batchDirty = true; }
    this.syncCorpses();
    if (this.flightStart < 0 && time >= this.nextPass) this.launch(time, camera, boardDepth);
    if (this.flightStart < 0) return;
    const progress = (time - this.flightStart) / this.duration;
    if (progress >= 1) { this.root.visible = false; this.flightStart = -1; this.pickFrames.length = 0; this.scheduleNextPass(time); return; }
    this.root.position.lerpVectors(this.from, this.to, progress).addScaledVector(this.up, Math.sin(progress * Math.PI) * this.flightArc);
    if (this.nearBoard && (this.pointerQuery?.matches || this.renderer.domElement.clientWidth < 800)) {
      this.root.position.add(camera.position).sub(this.boardCameraAtLaunch);
    }
    this.direction.copy(this.to).sub(this.from).addScaledVector(this.up, Math.cos(progress * Math.PI) * Math.PI * this.flightArc);
    this.root.lookAt(this.target.copy(this.root.position).add(this.direction));
    this.root.rotateZ(Math.sin(progress * Math.PI * 2) * .09);
    const glide = THREE.MathUtils.smoothstep(progress, .23, .36) * (1 - THREE.MathUtils.smoothstep(progress, .62, .77));
    this.flap?.setEffectiveWeight(1 - glide); this.glide?.setEffectiveWeight(glide); this.mixer?.update(dt);
    this.preparePickFrame(camera);
  }

  snapshot() {
    const corpses = this.corpses.map((body, index) => ({ id: index + 1, pose: "dead", position: body.pose.position.toArray(), scale: body.pose.scale.x,
      state: this.corpseDrag?.body === body ? "dragging" : body.groundedAt >= 0 ? "grounded" : "falling",
      dragging: this.corpseDrag?.body === body, velocity: body.motion.toArray(),
      angularVelocity: body.angular.toArray(),
      localGrip: this.corpseDrag?.body === body ? this.corpseDrag.localGrip.toArray() : null,
      gripWorld: this.corpseDrag?.body === body ? this.gripWorld.copy(this.corpseDrag.localGrip).applyMatrix4(body.pose.matrix).toArray() : null,
      gripTarget: this.corpseDrag?.body === body ? this.corpseDrag.target.toArray() : null,
      pickCenter: this.deadBounds.getCenter(this.corpseCenter).applyMatrix4(body.pose.matrix).toArray(),
      grounded: body.groundedAt >= 0, settled: body.settled, impacts: body.impacts, impactSpeed: body.impactSpeed, verticalVelocity: body.velocity,
      rotation: body.pose.quaternion.toArray(), contactHeight: body.contactHeight, contactBottom: body.contactBottom }));
    const last = corpses[corpses.length - 1];
    const state = this.disposed ? "disposed" : !this.loaded ? "loading" : !this.prepared ? "warming" : this.root.visible ? "flying" : last?.state ?? "waiting";
    return { loaded: this.loaded, prepared: this.prepared, visible: this.root.visible || corpses.length > 0, liveVisible: this.root.visible, state, flights: this.flights,
      position: this.root.visible || !last ? this.root.position.toArray() : last.position, livePosition: this.root.position.toArray(), scale: this.root.visible ? this.root.scale.x : last?.scale ?? 1,
      animationTime: this.mixer?.time ?? 0, deadPose: !!this.deadGeometry, corpseCount: corpses.length, corpses,
      grounded: last?.grounded ?? false, impacts: last?.impacts ?? 0, contactHeight: last?.contactHeight ?? 0, contactBottom: last?.contactBottom ?? 0,
      pickScreen: this.root.visible ? this.pickFrames[this.pickFrames.length - 1] ?? null : null,
      contacts: this.contacts.snapshot(),
      corpseDrawCalls: Number(!!this.bodyBatch?.visible) + Number(!!this.shadowBatch?.visible), error: this.error };
  }
}
