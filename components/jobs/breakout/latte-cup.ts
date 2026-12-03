import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Resource } from "./weapons";

export const CUP = { top: 0.153, bottom: 0.109, half: 0.181 };
export type LatteShot = "ice" | "straw" | "cup";
export const STRAW_HALF_LENGTH = 0.209;
export const ICE_COUNT = 5,
  ICE_SIZE = 0.066;
const TOP = CUP.top - 0.008,
  BASE = CUP.bottom - 0.006,
  H = CUP.half - 0.008;
const UP = new THREE.Vector3(0, 1, 0),
  SEGMENTS = 32,
  INITIAL_FILL = 0.78;
const radiusCubed = TOP ** 3 - BASE ** 3;
const samples = Array.from({ length: 32 }, (_, i) => {
  const r = Math.sqrt((i + 0.5) / 32),
    a = i * 2.39996323;
  return [r * Math.cos(a), r * Math.sin(a)];
});

export function iceGeometry() {
  return new RoundedBoxGeometry(1, 0.83, 0.93, 1, 0.14);
}
export function iceMaterial() {
  return new THREE.MeshPhongMaterial({
    color: 0xbdd5cc,
    specular: 0xffffff,
    shininess: 95,
    transparent: true,
    opacity: 0.79,
    depthWrite: false,
  });
}

/** A volume-conserving free surface inside a tapered cup. Only a moving cup updates its contents. */
export class LatteCup {
  readonly art = new THREE.Group();
  readonly straw: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  spent = false;
  fill = INITIAL_FILL;
  spilled = 0;
  private plane = new THREE.Vector4(0, 1, 0, 0);
  private slopes = new Float32Array(samples.length);
  private normals = new THREE.Vector3(0, 1, 0);
  private lastNormal = new THREE.Vector3();
  private current = new THREE.Vector3();
  private previous = new THREE.Vector3();
  private velocity = new THREE.Vector3();
  private lastVelocity = new THREE.Vector3();
  private lean = new THREE.Vector2();
  private spring = new THREE.Vector2();
  private rotation = new THREE.Quaternion();
  private inverse = new THREE.Quaternion();
  private emitter = new THREE.Vector3();
  private outward = new THREE.Vector3();
  private warm = false;
  private settled = false;
  private lastFill = -1;
  private low: THREE.Vector3[] = [];
  private high: THREE.Vector3[] = [];
  private section = Array.from({ length: SEGMENTS + 4 }, () => ({ point: new THREE.Vector3(), angle: 0 }));
  private contour: typeof this.section = [];
  private centre = new THREE.Vector3();
  private tangent = new THREE.Vector3();
  private bitangent = new THREE.Vector3();
  private scratch = new THREE.Vector3();
  private cap = new THREE.BufferGeometry();
  private capPositions = new THREE.BufferAttribute(new Float32Array((SEGMENTS + 5) * 3), 3);
  private capNormals = new THREE.BufferAttribute(new Float32Array((SEGMENTS + 5) * 3), 3);
  private ice = new THREE.InstancedBufferGeometry();
  private iceOffsets = new THREE.InstancedBufferAttribute(new Float32Array(ICE_COUNT * 3), 3);

  constructor(resources: Resource[]) {
    this.art.name = "Iced latte in a clear takeaway cup";
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, name: string) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = name;
      this.art.add(mesh);
      resources.push(geometry, material);
      return mesh;
    };
    const profile = [
      [0.001, -0.18],
      [0.103, -0.18],
      [0.111, -0.175],
      [0.112, -0.164],
      [0.109, -0.16],
      [0.112, -0.145],
      [0.115, -0.142],
      [0.115, -0.138],
      [0.113, -0.135],
      [0.116, -0.117],
      [0.118, -0.114],
      [0.118, -0.11],
      [0.117, -0.108],
      [0.143, 0.117],
      [0.146, 0.122],
      [0.145, 0.127],
      [0.149, 0.158],
      [0.15, 0.164],
      [0.156, 0.168],
      [0.158, 0.175],
      [0.155, 0.18],
      [0.148, 0.18],
      [0.146, 0.174],
      [0.144, 0.168],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    // A snap-on flat PET lid: overhanging skirt, moulded lip, recessed top and a real straw opening.
    const lidProfile = [
      [0.151, 0.159],
      [0.162, 0.161],
      [0.165, 0.165],
      [0.166, 0.177],
      [0.164, 0.18],
      [0.161, 0.18],
      [0.162, 0.185],
      [0.159, 0.193],
      [0.151, 0.196],
      [0.148, 0.205],
      [0.143, 0.209],
      [0.132, 0.209],
      [0.128, 0.203],
      [0.122, 0.195],
      [0.039, 0.195],
      [0.033, 0.198],
      [0.025, 0.199],
      [0.021, 0.195],
      [0.021, 0.19],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    const plastic = new THREE.MeshPhongMaterial({
      color: 0xe5eef0,
      specular: 0xffffff,
      shininess: 115,
      transparent: true,
      depthWrite: false,
    });
    plastic.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying float cupHeight;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\ncupHeight = position.y;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float cupHeight;")
        .replace(
          "#include <opaque_fragment>",
          `
        float lips = smoothstep(.158, .184, cupHeight) + .45 * (1.0 - smoothstep(-.178,-.15,cupHeight));
        vec3 reflected = reflect(-normalize(vViewPosition), normal);
        float panel = smoothstep(.82,.98,dot(reflected,normalize(vec3(-.62,.35,.70))));
        outgoingLight = mix(outgoingLight, vec3(.98,.99,1.), .48 * panel);
        diffuseColor.a = .055 + .23*lips + .22*panel + .48*pow(1.0-abs(dot(normal,normalize(vViewPosition))),2.6);
        #include <opaque_fragment>`,
        );
    };
    const wall = new THREE.LatheGeometry(profile, SEGMENTS),
      lid = new THREE.LatheGeometry(lidProfile, SEGMENTS);
    const shell = add(mergeGeometries([wall, lid]), plastic, "Moulded PET cup and snap lid");
    wall.dispose();
    lid.dispose();
    shell.renderOrder = 3;
    shell.castShadow = true;

    const coffee = new THREE.MeshPhongMaterial({ color: 0xffffff, shininess: 26, specular: 0x433326 });
    coffee.onBeforeCompile = (shader) => {
      shader.uniforms.coffeePlane = { value: this.plane };
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 coffeePoint;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\ncoffeePoint = position;");
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          "#include <common>\nvarying vec3 coffeePoint; uniform vec4 coffeePlane;",
        )
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
          float depth = coffeePlane.w - dot(coffeePoint, coffeePlane.xyz);
          if (depth < -.0002) discard;
          float h = (coffeePoint.y + .173) / .346;
          float a = atan(coffeePoint.z, coffeePoint.x);
          float curl = .095*sin(3.0*a + h*6.0 + sin(a-h*12.0)) + .045*sin(a*7.0-h*14.0);
          float espresso = smoothstep(.10,.88,h+curl);
          vec3 col = mix(vec3(.72,.48,.28),vec3(.22,.091,.042),espresso);
          col += vec3(.069,.045,.020)*sin((h+curl)*21.0)*sin(3.14159*clamp(h,0.0,1.0));
          float ribbons = sin((h+curl)*32.0 + 1.35*sin(4.0*a-9.0*h)+.45*sin(9.0*a));
          col += vec3(.053,.033,.017)*smoothstep(.65,1.0,ribbons)*sin(3.14159*clamp(h,0.0,1.0));
          col = mix(col,vec3(.41,.19,.074), .64*(1.0-smoothstep(.0004,.0035,depth)));
          diffuseColor.rgb *= col;`,
        );
    };
    add(new THREE.CylinderGeometry(TOP, BASE, H * 2, SEGMENTS), coffee, "Milk and espresso");
    this.cap.setAttribute("position", this.capPositions.setUsage(THREE.DynamicDrawUsage));
    this.cap.setAttribute("normal", this.capNormals.setUsage(THREE.DynamicDrawUsage));
    const indices: number[] = [];
    for (let i = 0; i < SEGMENTS + 2; i++) indices.push(0, i + 1, i + 2);
    this.cap.setIndex(indices);
    this.cap.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0.25);
    add(this.cap, coffee, "Free coffee surface");
    for (let i = 0; i < SEGMENTS; i++) {
      const a = (i * Math.PI * 2) / SEGMENTS,
        x = Math.sin(a),
        z = Math.cos(a);
      this.low.push(new THREE.Vector3(x * BASE, -H, z * BASE));
      this.high.push(new THREE.Vector3(x * TOP, H, z * TOP));
    }

    const ice = this.ice,
      baseIce = iceGeometry();
    ice.index = baseIce.index;
    for (const [key, attr] of Object.entries(baseIce.attributes)) ice.setAttribute(key, attr);
    ice.instanceCount = ICE_COUNT;
    ice.setAttribute("cubeOffset", this.iceOffsets.setUsage(THREE.DynamicDrawUsage));
    const poses = new Float32Array(ICE_COUNT * 4);
    for (let i = 0; i < ICE_COUNT; i++)
      new THREE.Quaternion()
        .setFromEuler(new THREE.Euler(i * 0.41, i * 1.46, 0.16 - i * 0.19))
        .toArray(poses, i * 4);
    ice.setAttribute("cubeQuat", new THREE.InstancedBufferAttribute(poses, 4));
    ice.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0.3);
    ice.boundingBox = new THREE.Box3(new THREE.Vector3(-TOP, -H, -TOP), new THREE.Vector3(TOP, H, TOP));
    const frosted = iceMaterial();
    frosted.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
        attribute vec3 cubeOffset; attribute vec4 cubeQuat;
        vec3 iceRotate(vec3 v){ return v + 2.0*cross(cubeQuat.xyz,cross(cubeQuat.xyz,v)+cubeQuat.w*v); }`,
        )
        .replace(
          "#include <beginnormal_vertex>",
          "#include <beginnormal_vertex>\nobjectNormal=iceRotate(objectNormal);",
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>\ntransformed=iceRotate(transformed*${ICE_SIZE})+cubeOffset;`,
        );
    };
    const cubes = add(ice, frosted, "Floating ice");
    cubes.renderOrder = 2;
    cubes.raycast = () => {};

    const strawProfile = [
      [0.0105, -STRAW_HALF_LENGTH],
      [0.0105, STRAW_HALF_LENGTH],
      [0.0074, STRAW_HALF_LENGTH],
      [0.0074, -STRAW_HALF_LENGTH],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    const tube = new THREE.LatheGeometry(strawProfile, 12);
    const mint = new THREE.MeshStandardMaterial({ color: 0x38765f, roughness: 0.3 });
    this.straw = new THREE.Mesh(tube, mint);
    this.straw.name = "Hollow green straw";
    this.straw.rotation.z = -0.16;
    this.straw.position.set(-0.006, 0.143, 0);
    this.straw.updateMatrix();
    this.art.add(this.straw);
    resources.push(tube, mint);
    this.reset();
  }

  get iceLeft() {
    return this.ice.instanceCount;
  }
  get hasStraw() {
    return this.straw.material.visible;
  }

  /** Remove the actual visible piece and hand its world transform to the flight animation. */
  takeShot(cupPose: THREE.Matrix4, launchPose: THREE.Matrix4): LatteShot | null {
    if (this.spent) return null;
    if (this.iceLeft) {
      const i = this.iceLeft - 1;
      const position = new THREE.Vector3().fromBufferAttribute(this.iceOffsets, i);
      const orientation = new THREE.Quaternion().fromBufferAttribute(this.ice.getAttribute("cubeQuat"), i);
      launchPose
        .compose(position, orientation, new THREE.Vector3(ICE_SIZE, ICE_SIZE, ICE_SIZE))
        .premultiply(cupPose);
      this.ice.instanceCount = i;
      this.drawLiquid();
      return "ice";
    }
    if (this.hasStraw) {
      launchPose.multiplyMatrices(cupPose, this.straw.matrix);
      this.straw.material.visible = false;
      return "straw";
    }
    launchPose.copy(cupPose);
    this.spent = true;
    return "cup";
  }

  emptyOnImpact() {
    const remaining = this.fill;
    this.fill = 0;
    this.spilled += remaining;
    this.drawLiquid();
    return remaining;
  }

  /** Integrate tapered vertical columns over the disk, including a sideways or inverted cup. */
  private volumeBelow(level: number) {
    let sum = 0;
    for (const slope of this.slopes) {
      const lo = -H * this.normals.y + BASE * slope,
        hi = H * this.normals.y + TOP * slope;
      if (level >= Math.max(lo, hi)) {
        sum++;
        continue;
      }
      if (level <= Math.min(lo, hi)) continue;
      const r = BASE + ((TOP - BASE) * (level - lo)) / (hi - lo);
      const portion = (r * r * r - BASE ** 3) / radiusCubed;
      sum += hi >= lo ? portion : 1 - portion;
    }
    return sum / this.slopes.length;
  }

  private freeSurface() {
    const n = this.normals;
    for (let i = 0; i < samples.length; i++) this.slopes[i] = samples[i][0] * n.x + samples[i][1] * n.z;
    return this.volumeBelow(H * n.y - TOP * Math.hypot(n.x, n.z));
  }

  private drawLiquid() {
    const n = this.normals;
    const occupied = this.fill + Math.min(this.fill * 0.25, this.iceLeft * 0.009);
    let lo = -0.24,
      hi = 0.24;
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) * 0.5;
      if (this.volumeBelow(mid) < occupied) lo = mid;
      else hi = mid;
    }
    const level = this.fill > 0.001 ? (lo + hi) * 0.5 : -0.27;
    this.plane.set(n.x, n.y, n.z, level);
    const contour = this.contour;
    contour.length = 0;
    const cut = (a: THREE.Vector3, b: THREE.Vector3) => {
      const d = n.dot(a) - level,
        e = n.dot(b) - level;
      const insideA = d <= 0,
        insideB = e <= 0;
      if (insideA === insideB) return;
      const vertex = this.section[contour.length];
      vertex.point.lerpVectors(a, b, d / (d - e));
      contour.push(vertex);
    };
    for (let i = 0; i < SEGMENTS; i++) {
      const j = (i + 1) % SEGMENTS;
      cut(this.low[i], this.high[i]);
      cut(this.low[i], this.low[j]);
      cut(this.high[i], this.high[j]);
    }
    this.centre.set(0, 0, 0);
    if (contour.length) {
      for (const v of contour) this.centre.add(v.point);
      this.centre.divideScalar(contour.length);
      this.tangent.set(1, 0, 0);
      if (Math.abs(n.x) > 0.9) this.tangent.set(0, 0, 1);
      this.tangent.cross(n).normalize();
      this.bitangent.crossVectors(n, this.tangent);
      for (const v of contour) {
        this.scratch.subVectors(v.point, this.centre);
        v.angle = Math.atan2(this.scratch.dot(this.bitangent), this.scratch.dot(this.tangent));
      }
      contour.sort((a, b) => a.angle - b.angle);
      for (let i = 0; i <= contour.length + 1; i++) {
        const v = i === 0 ? this.centre : contour[(i - 1) % contour.length].point;
        this.capPositions.setXYZ(i, v.x, v.y, v.z);
        this.capNormals.setXYZ(i, n.x, n.y, n.z);
      }
    }
    this.cap.setDrawRange(0, contour.length * 3);
    this.capPositions.needsUpdate = this.capNormals.needsUpdate = true;
    // Ice rides the wet surface, then settles against the low side as the cup drains.
    for (let i = 0; i < this.iceLeft; i++) {
      const a = i * 2.39996323 + 0.45,
        r = i === 0 ? 0.012 : 0.076;
      const x = r * Math.cos(a),
        z = r * Math.sin(a);
      const horizontal = Math.max(0, 1 - Math.abs(n.y));
      const y =
        n.y > 0.16
          ? THREE.MathUtils.clamp((level - n.x * x - n.z * z) / n.y + 0.008, -H + 0.033, H - 0.021)
          : THREE.MathUtils.clamp(this.centre.y + Math.sin(a) * 0.088, -H + 0.034, H - 0.027);
      this.iceOffsets.setXYZ(
        i,
        x * (1 - horizontal * 0.36) - n.x * 0.052 * horizontal,
        y,
        z * (1 - horizontal * 0.36) - n.z * 0.052 * horizontal,
      );
    }
    this.iceOffsets.needsUpdate = true;
    this.lastNormal.copy(n);
    this.lastFill = this.fill;
  }

  update(
    dt: number,
    pose: THREE.Matrix4,
    asleep: boolean,
    pour: (p: THREE.Vector3, direction: THREE.Vector3, volume: number) => void,
  ) {
    if ((asleep && this.settled) || dt <= 0) return;
    this.rotation.setFromRotationMatrix(this.basis.extractRotation(pose));
    this.current.set(0, 0.12, 0).applyMatrix4(pose);
    this.velocity.subVectors(this.current, this.previous).divideScalar(dt);
    if (!this.warm || this.velocity.lengthSq() > 100) {
      this.velocity.set(0, 0, 0);
      this.lastVelocity.set(0, 0, 0);
    }
    const ax = THREE.MathUtils.clamp(((this.velocity.x - this.lastVelocity.x) / dt) * 0.053, -0.48, 0.48);
    const az = THREE.MathUtils.clamp(((this.velocity.z - this.lastVelocity.z) / dt) * 0.053, -0.48, 0.48);
    this.spring.x += ((ax - this.lean.x) * 78 - this.spring.x * 9) * dt;
    this.spring.y += ((az - this.lean.y) * 78 - this.spring.y * 9) * dt;
    this.lean.addScaledVector(this.spring, dt);
    this.previous.copy(this.current);
    this.lastVelocity.copy(this.velocity);
    this.warm = true;
    this.inverse.copy(this.rotation).invert();
    this.normals.set(this.lean.x, 1, this.lean.y).normalize().applyQuaternion(this.inverse);
    const changed = this.normals.distanceToSquared(this.lastNormal) > 8e-8;
    if (changed) this.capacity = this.freeSurface();
    // The floating cubes displace some coffee right up to the lip.
    const coffeeCapacity = Math.max(this.capacity - this.iceLeft * 0.009, this.capacity / 1.25);
    if (!changed && this.lastFill === this.fill && this.fill <= coffeeCapacity + 0.001) {
      this.settled = asleep && this.spring.lengthSq() + this.lean.lengthSq() < 1e-5;
      return;
    }
    const excess = this.fill - coffeeCapacity;
    if (excess > 0.001) {
      const out = Math.min(excess, dt * (0.09 + excess * 1.85));
      this.fill -= out;
      this.spilled += out;
      this.outward.set(-this.normals.x, 0, -this.normals.z);
      if (this.outward.lengthSq() < 1e-6) this.outward.set(1, 0, 0);
      this.outward.normalize();
      this.emitter.copy(this.outward).multiplyScalar(CUP.top + 0.008);
      this.emitter.y = CUP.half;
      this.emitter.applyMatrix4(pose);
      this.outward.applyQuaternion(this.rotation);
      pour(this.emitter, this.outward, out);
    }
    this.drawLiquid();
    this.settled = false;
  }

  private capacity = 1;
  private basis = new THREE.Matrix4();

  reset() {
    this.ice.instanceCount = ICE_COUNT;
    this.straw.material.visible = true;
    this.spent = false;
    this.fill = INITIAL_FILL;
    this.spilled = 0;
    this.warm = this.settled = false;
    this.lean.set(0, 0);
    this.spring.set(0, 0);
    this.lastVelocity.set(0, 0, 0);
    this.normals.copy(UP);
    this.capacity = this.freeSurface();
    this.drawLiquid();
  }
}
