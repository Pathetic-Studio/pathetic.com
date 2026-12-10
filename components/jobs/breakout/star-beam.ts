import * as THREE from "three";
import { Vec3, type Body } from "cannon-es";
import type { OfficeDestruction } from "./destruction";
import type { Resource } from "./weapons";
import { ELECTRIC_STAR } from "./weapon-options";

const LINKS = 5;
const SEGMENTS = 22;
const CONTACT_ARCS = 5;
const STRANDS = 2 + LINKS + CONTACT_ARCS;
const PHYSICS_PERIOD = 0.12;
const CONTACT_BURST_SECONDS = .16;

function jitter(n: number) {
  const x = Math.sin(n * 5.713 + 0.81) * 16384.613;
  return 2 * (x - Math.floor(x)) - 1;
}

/** One reusable mesh draws the discharge, branching arcs and the sparks at its contact. */
export class StarBeam {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  pulses = 0;
  thrown = 0;
  private geometry = new THREE.BufferGeometry();
  private positions = new Float32Array(STRANDS * (SEGMENTS + 1) * 2 * 3);
  private links: Body[] = [];
  private direct?: THREE.Intersection;
  private target = new THREE.Vector3();
  private end = new THREE.Vector3();
  private forward = new THREE.Vector3();
  private right = new THREE.Vector3();
  private up = new THREE.Vector3();
  private delta = new THREE.Vector3();
  private eye = new THREE.Vector3();
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private tangent = new THREE.Vector3();
  private side = new THREE.Vector3();
  private normal = new THREE.Vector3();
  private centre = new THREE.Vector3();
  private surfaceNormal = new THREE.Vector3();
  private burstPoint = new THREE.Vector3();
  private burstNormal = new THREE.Vector3();
  private burstStart = -Infinity;
  private impulse = new Vec3();
  private lever = new Vec3();
  private cast = new THREE.Raycaster();
  private previousAim = new THREE.Vector3();
  private nextTrace = 0;
  private nextPulse = 0;
  private nextFracture = 0;
  private lastSurface?: THREE.Object3D;
  private vertices = 0;

  constructor(scene: THREE.Scene, resources: Resource[], color: string) {
    const edge: number[] = [],
      indices: number[] = [];
    for (let strand = 0; strand < STRANDS; strand++)
      for (let i = 0; i <= SEGMENTS; i++) {
        edge.push(-1, 1);
        if (i === SEGMENTS) continue;
        const j = (strand * (SEGMENTS + 1) + i) * 2;
        indices.push(j, j + 1, j + 2, j + 1, j + 3, j + 2);
      }
    this.geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage),
    );
    this.geometry.setAttribute("edge", new THREE.Float32BufferAttribute(edge, 1));
    this.geometry.setIndex(indices);
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      toneMapped: false,
      uniforms: { ink: { value: new THREE.Color(color) } },
      vertexShader: `attribute float edge; varying float across;
        void main(){across=edge; gl_Position=projectionMatrix * modelViewMatrix * vec4(position,1.);}`,
      fragmentShader: `uniform vec3 ink; varying float across;
        void main(){
          float d=abs(across); float core=1.-smoothstep(.06,.19,d);
          float glow=pow(1.-d,2.6);
          gl_FragColor=vec4(mix(ink,vec3(.98,1.,.77),core*.72),clamp(core*.94+glow*.85,0.,1.));
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.name = "Electric star beam";
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.raycast = () => {};
    scene.add(this.mesh);
    resources.push(this.geometry, material);
  }

  get active() {
    return this.mesh.visible;
  }
  get contact() {
    return this.end;
  }
  get contacting() {
    return this.active && (!!this.direct || this.links.length > 0 || this.end.y <= 0.017);
  }

  stop() {
    this.mesh.visible = false;
    this.links.length = 0;
    this.direct = undefined;
    this.lastSurface = undefined;
    this.burstStart = -Infinity;
  }

  reset() {
    this.stop();
    this.pulses = 0;
    this.thrown = 0;
  }

  private trace(origin: THREE.Vector3, aim: THREE.Raycaster, physics: OfficeDestruction) {
    const picked = physics.closestHit(aim, ELECTRIC_STAR.reach, true);
    if (picked) this.target.copy(picked.point);
    else aim.ray.at(ELECTRIC_STAR.reach, this.target);
    this.forward.subVectors(this.target, origin);
    const length = this.forward.length();
    this.cast.set(origin, this.forward.multiplyScalar(1 / Math.max(0.001, length)));
    // The visible segment starts on the held star. Its own sightline can be
    // blocked even if the pointer can see past a prop from the camera.
    const actual = physics.closestHit(this.cast, length + 0.018, true);
    this.direct = actual ?? picked;
    if (this.direct) this.end.copy(this.direct.point);
    else this.end.copy(this.target);
    const floorDistance = this.forward.y < -0.001 ? (0.016 - origin.y) / this.forward.y : Infinity;
    if (floorDistance >= 0 && floorDistance < origin.distanceTo(this.end)) {
      this.cast.ray.at(floorDistance, this.end);
      this.direct = undefined;
    }
    this.previousAim.copy(aim.ray.direction);
  }

  private jolt(body: Body, origin: THREE.Vector3, length: number, time: number, direct: boolean) {
    if (this.links.length === LINKS || !body.world || body.mass <= 0 || this.links.includes(body)) return;
    this.delta.set(body.position.x, body.position.y, body.position.z).sub(origin);
    const along = this.delta.dot(this.forward);
    if (!direct && (along < 0 || along > length)) return;
    this.delta.addScaledVector(this.forward, -along);
    const reach = 0.28 + Math.min(0.44, body.boundingRadius * 0.66);
    const distance = this.delta.length();
    if (!direct && distance >= reach) return;
    const strength = direct ? 6.5 : 3.6 * (1 - distance / reach);
    if (strength < 0.15) return;
    if (distance > 0.001) this.delta.multiplyScalar(1 / distance);
    const kick = strength / Math.sqrt(Math.max(1, body.mass * 0.30));
    const impulse = this.impulse,
      lever = this.lever;
    impulse.set(
      (this.forward.x + 0.65 * this.delta.x) * kick * body.mass,
      (0.95 + this.forward.y * 0.36 + Math.max(0, this.delta.y) * 0.25) * kick * body.mass,
      (this.forward.z + 0.65 * this.delta.z) * kick * body.mass,
    );
    const radius = Math.min(0.16, body.boundingRadius) * 0.7;
    lever.set(Math.sin(body.id + time * 4) * radius, 0.37 * radius, Math.cos(body.id + time * 4) * radius);
    body.wakeUp();
    body.applyImpulse(impulse, lever);
    const speed = body.velocity.length(),
      spin = body.angularVelocity.length();
    if (speed > 8) body.velocity.scale(8 / speed, body.velocity);
    if (spin > 11) body.angularVelocity.scale(11 / spin, body.angularVelocity);
    this.links.push(body);
    this.thrown++;
  }

  private pulse(origin: THREE.Vector3, time: number, physics: OfficeDestruction) {
    this.pulses++;
    this.links.length = 0;
    const hit = this.direct;
    if (hit && (hit.object !== this.lastSurface || time >= this.nextFracture)) {
      physics.electrifySurface(hit.object, hit.point, this.forward);
      this.nextFracture = time + ELECTRIC_STAR.cooldown;
    }
    this.lastSurface = hit?.object;
    const length = origin.distanceTo(this.end);
    const direct = hit && physics.movingBody(hit.object);
    if (direct) this.jolt(direct, origin, length, time, true);
    for (const prop of physics.props) if (prop.enabled) this.jolt(prop.body, origin, length, time, false);
    for (const piece of physics.debris) this.jolt(piece.body, origin, length, time, false);
  }

  private strand(a: THREE.Vector3, b: THREE.Vector3, width: number, bend: number, time: number, seed: number) {
    this.tangent.subVectors(b, a);
    this.side.crossVectors(this.tangent, this.delta.subVectors(this.eye, a)).normalize();
    if (this.side.lengthSq() < 0.01) this.side.copy(this.right);
    this.normal.crossVectors(this.side, this.tangent).normalize();
    const phase = Math.floor(time),
      mix = THREE.MathUtils.smoothstep(time - phase, 0, 1);
    for (let i = 0; i <= SEGMENTS; i++) {
      const t = i / SEGMENTS,
        wiggle = Math.sin(Math.PI * t) * bend;
      const n = seed * 41 + i * 1.83 + phase * 17;
      this.centre
        .lerpVectors(a, b, t)
        .addScaledVector(this.side, wiggle * THREE.MathUtils.lerp(jitter(n), jitter(n + 17), mix))
        .addScaledVector(this.normal, wiggle * THREE.MathUtils.lerp(jitter(n + 5), jitter(n + 22), mix));
      const w = width * (0.66 + 0.34 * Math.sin(Math.PI * t));
      const { x, y, z } = this.centre,
        s = this.side;
      this.positions[this.vertices++] = x - s.x * w;
      this.positions[this.vertices++] = y - s.y * w;
      this.positions[this.vertices++] = z - s.z * w;
      this.positions[this.vertices++] = x + s.x * w;
      this.positions[this.vertices++] = y + s.y * w;
      this.positions[this.vertices++] = z + s.z * w;
    }
  }

  update(
    time: number,
    origin: THREE.Vector3,
    aim: THREE.Raycaster,
    camera: THREE.Camera,
    physics: OfficeDestruction,
    reduced: boolean,
  ) {
    if (!this.active) {
      this.mesh.visible = true;
      this.nextTrace = this.nextPulse = this.nextFracture = time;
    }
    if (time >= this.nextTrace || this.previousAim.dot(aim.ray.direction) < 0.999) {
      this.trace(origin, aim, physics);
      this.nextTrace = time + 1 / 30;
    }
    this.forward.subVectors(this.end, origin).normalize();
    const broken = physics.broken;
    if (time >= this.nextPulse) {
      this.pulse(origin, time, physics);
      this.nextPulse = time + PHYSICS_PERIOD;
    }
    const fractured = physics.broken !== broken;
    if (fractured && this.direct?.face) {
      this.burstStart = time;
      this.burstPoint.copy(this.direct.point);
      this.burstNormal.copy(this.direct.face.normal).transformDirection(this.direct.object.matrixWorld);
    }
    camera.getWorldPosition(this.eye);
    this.right.setFromMatrixColumn(camera.matrixWorld, 0);
    this.vertices = 0;
    const phase = time * (reduced ? 2.5 : 13),
      bend = Math.min(0.115, origin.distanceTo(this.end) * 0.021) * (reduced ? 0.45 : 1);
    this.strand(origin, this.end, 0.082, bend, phase, 1);
    this.strand(origin, this.end, 0.038, bend * 1.9, phase + 0.37, 2);
    for (const body of this.links) {
      if (!body.world) continue;
      this.b.set(body.position.x, body.position.y, body.position.z);
      const distance = this.delta.subVectors(this.b, origin).dot(this.forward);
      this.a
        .copy(origin)
        .addScaledVector(this.forward, Math.max(0.02, Math.min(distance - 0.4, origin.distanceTo(this.end))));
      if (this.a.distanceToSquared(this.b) < 2.8)
        this.strand(this.a, this.b, 0.024, 0.053, phase, (body.id % 31) + 3);
    }
    // Leave a brief discharge on the broken edge even after the next ray
    // travels through the opening. It uses the same five contact ribbons.
    const burstAge = (time - this.burstStart) / CONTACT_BURST_SECONDS;
    const bursting = burstAge < 1;
    if (bursting || this.direct || this.end.y <= 0.017) {
      const hit = this.direct;
      if (bursting) this.surfaceNormal.copy(this.burstNormal);
      else if (hit?.face) this.surfaceNormal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
      else this.surfaceNormal.set(0, 1, 0);
      this.right.crossVectors(this.surfaceNormal, this.forward);
      if (this.right.lengthSq() < 0.001)
        this.right.setFromMatrixColumn(camera.matrixWorld, 0).projectOnPlane(this.surfaceNormal);
      this.right.normalize();
      this.up.crossVectors(this.surfaceNormal, this.right).normalize();
      this.a.copy(bursting ? this.burstPoint : this.end).addScaledVector(this.surfaceNormal, 0.008);
      for (let i = 0; i < CONTACT_ARCS; i++) {
        const angle = i * 2 * Math.PI / CONTACT_ARCS + .42 * Math.sin(i * 3 + phase * .52);
        const reach = (.29 + .10 * Math.sin(i * 5 + phase * .71)) * (bursting ? 1.18 + .65 * burstAge : 1);
        this.b
          .copy(this.a)
          .addScaledVector(this.right, Math.cos(angle) * reach)
          .addScaledVector(this.up, Math.sin(angle) * reach)
          .addScaledVector(this.surfaceNormal, 0.048);
        const width = bursting ? .042 * (1 - burstAge) : .029;
        this.strand(this.a, this.b, width, 0.045, phase, i + 19);
      }
    }
    this.geometry.getAttribute("position").needsUpdate = true;
    this.geometry.setDrawRange(0, (this.vertices / (6 * (SEGMENTS + 1))) * SEGMENTS * 6);
    return fractured;
  }
}
