import * as THREE from "three";
import type { Resource } from "./weapons";
import type { OfficeDestruction } from "./destruction";

// Legally Global's four creases, centred over a thin collider with the nose
// pointing down the same -Z axis as the held tools.
const scale = 0.46;
export function paperPlane(scene: THREE.Scene, physics: OfficeDestruction, resources: Resource[]) {
  const points = [
    [0, 0.025, 0.7],
    [-0.58, 0, -0.39],
    [-0.065, -0.045, -0.3],
    [0, -0.12, -0.43],
    [0.065, -0.045, -0.3],
    [0.58, 0, -0.39],
  ];
  const faces = [0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      faces.flatMap((i) => {
        const [x, y, z] = points[i];
        return [x * scale, (y + 0.0475) * scale, (0.135 - z) * scale];
      }),
      3,
    ),
  );
  geometry.setAttribute(
    "color",
    new THREE.Float32BufferAttribute(
      faces.flatMap((i) =>
        new THREE.Color([0xfff4df, 0xfff7e4, 0xefb8c6, 0xb36d94, 0xf5c8c9, 0xfff9ed][i]).toArray(),
      ),
      3,
    ),
  );
  geometry.computeVertexNormals();
  const paper = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.73, side: THREE.DoubleSide });
  const art = new THREE.Group(),
    model = new THREE.Mesh(geometry, paper);
  model.castShadow = model.receiveShadow = true;
  art.add(model);
  const held = art.clone(true);
  held.rotation.set(0.26, 0, -0.12);
  const root = new THREE.Group(),
    proxy = new THREE.BoxGeometry(0.38, 0.1, 0.38);
  const transparent = new THREE.MeshBasicMaterial({ visible: false });
  const hit = new THREE.Mesh(proxy, transparent);
  hit.userData.pickupProxy = true;
  root.name = "Legally Global paper plane";
  root.add(art, hit);
  root.traverse((child) => {
    child.userData.weapon = "plane";
  });
  scene.add(root);
  resources.push(geometry, paper, proxy, transparent);
  const body = physics.addProp(root, new THREE.Vector3(0.267, 0.034, 0.26), 0.09, undefined, "paper");
  return { root, hit, held, body };
}

// Keep the entire impact in one instanced draw. Two channels of repeating
// noise give the flames and smoke independent curls with no sprite sheets.
function flowMap() {
  const pixels = new Uint8Array(64 * 64 * 2);
  let state = 311;
  for (let i = 0; i < pixels.length; i++) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    pixels[i] = state >>> 24;
  }
  const map = new THREE.DataTexture(pixels, 64, 64, THREE.RGFormat);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = map.needsUpdate = true;
  return map;
}

const vertex = `
attribute vec4 spark; // life, seed, layer, roll
varying vec3 vSpark;
varying vec2 vUv;
void main() {
  vSpark=spark.xyz;
  vUv=uv*2.-1.;
  float c=cos(spark.w), s=sin(spark.w);
  vec4 p=modelViewMatrix*instanceMatrix*vec4(0.,0.,0.,1.);
  vec2 extent=vec2(instanceMatrix[0][0],instanceMatrix[1][1]);
  p.xy+=mat2(c,s,-s,c)*(position.xy*extent);
  // Keep the bloom just in front of the struck plane at grazing angles.
  // Offset in view depth without moving the projected edges of the quad.
  float bias=extent.y*(spark.z<.5 ? .34 : .14);
  p.xyz*=max(.25,1.-bias/max(.01,-p.z));
  gl_Position=projectionMatrix*p;
}`;
const fragment = `
uniform sampler2D flow;
varying vec3 vSpark;
varying vec2 vUv;
vec2 turbulence(vec2 q){
  vec2 uv=(q+.5)/64.;
  vec2 curl=texture2D(flow,uv).rg-.5;
  vec2 detail=texture2D(flow,uv*2.18+curl*.028).rg-.5;
  vec2 fine=texture2D(flow,uv*4.46+detail*.031).rg-.5;
  return curl+.56*detail+.27*fine;
}
void main() {
  float t=vSpark.x,seed=vSpark.y,kind=vSpark.z;
  vec2 p=vUv;
  float r2=dot(p,p);
  vec3 pink=vec3(1.,.008,.26), pearl=vec3(1.,.94,.99);
  vec3 color;
  float alpha;
  if(kind>4.5){
    // The white crystal and pink bloom are continuous even when a distant
    // tip covers only a fraction of a pixel. No spinning, hard-edged cards.
    vec2 d=abs(p)*vec2(1.2,1.);
    float along=max(d.x,d.y);
    float arm=max(0.,1.-along);
    float edge=.425*arm*arm-min(d.x,d.y);
    float aa=clamp(.44*length(fwidth(p)),.012,.38);
    float glint=smoothstep(-aa,aa,edge)*(1.-smoothstep(.62,1.,along));
    float pulse=.5+.5*sin(seed+11.*t);
    float glow=exp(-6.*r2);
    float core=max(glint,exp(-32.*r2));
    color=mix(vec3(.97,.001,.175),pearl,core*(.8+.2*pulse));
    alpha=(core+(1.-core)*.76*glow)*(.54+.46*pulse)*(1.-smoothstep(.52,1.,t));
  } else if(kind>3.5){
    // Fast, tapered cinders precede the slower glints.
    float streak=abs(p.x)*(.88+.48*p.y);
    color=mix(pearl,pink,smoothstep(.0,.66,streak+t*.48));
    alpha=exp(-6.*streak*streak)*(1.-smoothstep(.13,1.,abs(p.y)))*(1.-t*t);
  } else if(kind<.5 || kind>2.5){
    // A broad pink spill on the surface, then a short white-hot ignition.
    bool core=kind>2.5;
    float e=exp(-(core?3.7:2.9)*r2);
    color=mix(pink,pearl,core?smoothstep(.14,.88,e):.13*e);
    alpha=e*(1.-smoothstep(.6,1.,r2))*(core?1.:.37)*(1.-smoothstep(.09,1.,t));
  } else if(kind<1.5){
    vec2 q=p*2.1+vec2(seed,seed*.4-1.35*t);
    vec2 billow=turbulence(q);
    float edge=length(p+billow*.22)+.15*billow.y;
    float density=(1.-smoothstep(.28,.96,edge))*(1.-smoothstep(.57,.99,r2));
    float light=clamp(.53+.42*p.y-.26*p.x+.47*billow.x+.13*billow.y,0.,1.);
    color=mix(vec3(.18,.005,.067),vec3(.98,.038,.28),smoothstep(.07,.62,light));
    color=mix(color,vec3(1.,.61,.82),smoothstep(.39,.96,light));
    color+=vec3(.28,.13,.16)*(1.-smoothstep(.14,.5,t));
    alpha=density*.81*smoothstep(0.,.16,t)*(1.-smoothstep(.32,1.,t));
  } else {
    // The flash blooms into a few fast lobes. Thinner, longer-lived
    // tongues curl upwards through the gaps as the centre burns out.
    float y=p.y*.5+.5;
    vec2 q=p*vec2(2.35,2.9)+vec2(seed,seed*.6-4.7*t);
    vec2 curl=turbulence(q);
    float bend=(.18+.61*y)*curl.x+.24*y*sin(7.*y-8.*t+seed);
    float x=p.x+bend;
    float edge;
    if(kind>2.1){
      float width=(1.-y*y)*smoothstep(-.14,.25,y);
      edge=abs(x)+1.-width*(.92-.30*t)+.18*curl.x;
    } else {
      edge=length(vec2(x*(1.+.52*p.y),p.y+.08));
    }
    float heat=1.-edge+(.37+.46*y)*curl.y-.25*t;
    float light=heat-.24*p.y+.23*curl.x;
    color=mix(vec3(.70,.001,.09),vec3(1.,.005,.23),smoothstep(.0,.25,light));
    color=mix(color,vec3(1.,.19,.55),smoothstep(.21,.5,light));
    color=mix(color,pearl,smoothstep(.40,.72,light-.13*t));
    alpha=smoothstep(-.1,.15,heat)*(1.-smoothstep(.49,1.,r2))*(1.-smoothstep(.37,.97,t));
  }
  gl_FragColor=vec4(color,alpha);
  #include <colorspace_fragment>
}`;

const shotCount = 4,
  perShot = 40;
const layer = { spill: 0, smoke: 1, flame: 2, tongue: 2.25, ignition: 3, ember: 4, glint: 5 } as const;

const wing = 0.445 * scale;
export class PlaneBlast {
  private shots = Array.from({ length: shotCount }, () => ({
    age: 2,
    point: new THREE.Vector3(),
    impact: false,
    seed: 0,
    scale: 1,
    normal: new THREE.Vector3(),
    right: new THREE.Vector3(),
    up: new THREE.Vector3(),
  }));
  private next = 0;
  private data = new THREE.InstancedBufferAttribute(new Float32Array(shotCount * perShot * 4), 4);
  private particles: THREE.InstancedMesh;
  private matrix = new THREE.Matrix4();
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private beams: THREE.Mesh[] = [];
  private across = new THREE.Vector3();
  private normal = new THREE.Vector3();
  private flash = 0;

  constructor(scene: THREE.Scene, resources: Resource[]) {
    const quad = new THREE.PlaneGeometry(1, 1);
    quad.setAttribute("spark", this.data.setUsage(THREE.DynamicDrawUsage));
    const flow = flowMap();
    const shader = new THREE.ShaderMaterial({
      uniforms: { flow: { value: flow } },
      vertexShader: vertex,
      fragmentShader: fragment,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    const batch = (this.particles = new THREE.InstancedMesh(quad, shader, shotCount * perShot));
    batch.frustumCulled = false;
    batch.visible = false;
    batch.name = "Pink smoke and embers";
    batch.renderOrder = 5;
    batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const ribbon = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      uniforms: { strength: { value: 1 } },
      vertexShader: `varying vec2 v; void main(){
        v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
      fragmentShader: `varying vec2 v; uniform float strength; void main(){
        float d=min(1.,abs(v.x*2.-1.));
        float core=1.-smoothstep(.025,.105,d);
        gl_FragColor=vec4(mix(vec3(1.,.004,.29),vec3(1.,.88,.97),core),strength*min(1.,core+1.25*pow(1.-d,3.2)));
        #include <colorspace_fragment>
      }`,
    });
    for (let i = 0; i < 2; i++) {
      const beam = new THREE.Mesh(quad, ribbon);
      beam.renderOrder = 6;
      beam.visible = false;
      beam.frustumCulled = false;
      this.beams.push(beam);
      scene.add(beam);
    }
    scene.add(batch);
    resources.push(quad, shader, batch, flow, ribbon);
  }

  fire(destination: THREE.Vector3, impact: boolean, surfaceNormal?: THREE.Vector3) {
    const shot = this.shots[this.next++ % this.shots.length];
    shot.point.copy(destination);
    shot.seed = (this.next * 2.39996) % (2 * Math.PI);
    if (surfaceNormal) shot.normal.copy(surfaceNormal);
    else shot.normal.set(0, 0, 0);
    shot.age = 0;
    shot.impact = impact;
    this.flash = 0.2;
  }

  update(dt: number, pose: THREE.Matrix4 | null, camera: THREE.Camera, reduced: boolean) {
    const batch = this.particles;
    if (!batch.visible && !this.flash) return;
    const target = this.shots[(this.next - 1) % shotCount].point;
    if (this.flash) {
      this.flash = pose ? Math.max(0, this.flash - dt) : 0;
      for (let i = 0; i < 2; i++) {
        const beam = this.beams[i];
        beam.visible = this.flash > 0;
        if (!this.flash || !pose) continue;
        const tip = this.a.set(i ? wing : -wing, 0.029, (0.135 + 0.2) * scale).applyMatrix4(pose);
        const ray = this.b.subVectors(target, tip);
        beam.position.lerpVectors(tip, target, 0.5);
        beam.scale.set(0.17, ray.length(), 1);
        // Build a camera-facing ribbon with its long axis exactly on the
        // laser ray. lookAt alone skews the endpoint at grazing angles.
        ray.normalize();
        this.across.subVectors(camera.position, tip).cross(ray).normalize();
        this.normal.crossVectors(this.across, ray);
        beam.quaternion.setFromRotationMatrix(this.matrix.makeBasis(this.across, ray, this.normal));
        (beam.material as THREE.ShaderMaterial).uniforms.strength.value = Math.min(1, this.flash * 10);
      }
    }
    batch.count = 0;
    // Draw older smoke first, including after the shot pool wraps around.
    for (let j = 0; j < shotCount; j++) {
      const shot = this.shots[(this.next + j) % shotCount];
      if (shot.age >= 1.6 || !shot.impact) continue;
      if (shot.age === 0) {
        const facing = this.a.subVectors(camera.position, shot.point);
        // Limit the apparent size of close desk hits. Bias the burst off the
        // struck surface so it also clears side walls and the ceiling.
        shot.scale = Math.min(1, facing.length() * 0.15) * (reduced ? 0.72 : 1);
        facing.normalize();
        if (shot.normal.dot(facing) < 0) shot.normal.negate();
        shot.normal.addScaledVector(facing, 0.45).normalize();
        shot.right.crossVectors(camera.up, facing).normalize();
        shot.up.crossVectors(facing, shot.right);
      }
      shot.age += dt;
      const age = shot.age,
        seed = shot.seed;
      // The same pool serves the ordinary and reduced motion versions.
      const put = (
        kind: number,
        t: number,
        phase: number,
        x: number,
        y: number,
        z: number,
        w: number,
        h: number,
        roll = 0,
      ) => {
        const k = shot.scale;
        const p = this.a
          .copy(shot.point)
          .addScaledVector(shot.normal, z * k)
          .addScaledVector(shot.right, x * k)
          .addScaledVector(shot.up, y * k);
        this.matrix.makeScale(w * k, h * k, 1).setPosition(p);
        this.data.setXYZW(batch.count, t, phase, kind, roll);
        batch.setMatrixAt(batch.count++, this.matrix);
      };
      if (age < 0.48) {
        const size = 1.5 + 1.65 * Math.min(age * 6, 1);
        put(layer.spill, age / 0.48, 0, 0, 0, 0.1, size, size);
      }
      // A ceiling strike vents down into the room before the smoke rises.
      const vent = Math.max(0, -shot.normal.y) * (1 - Math.exp(-age * 10));
      const lobes = reduced ? 3 : 7;
      for (let i = 0; i < lobes; i++) {
        const angle = seed + i * 2.39996;
        const f = ((i * 7) % 11) / 11;
        const t = age / (1.16 + f * 0.46);
        if (t >= 1) continue;
        const radius = (0.33 + 0.42 * f) * (1 - Math.exp(-6 * t));
        const drift = 0.23 * t + 0.11 * Math.sin(angle + t * 3);
        const size = 0.39 + (1.42 + 0.48 * f) * Math.sqrt(t);
        put(
          layer.smoke,
          t,
          angle,
          Math.cos(angle) * radius + drift,
          Math.sin(angle) * radius * 0.77 + t * (0.79 + f * 0.78) - 0.55 * vent,
          0.16 + 0.34 * f * t + 0.32 * vent,
          size,
          size * 0.93,
          (0.5 - f) * 1.15 * t,
        );
      }
      const burstCount = reduced ? 2 : 4;
      for (let i = 0; i < lobes; i++) {
        const angle = seed + 0.91 + i * 2.39996,
          f = 0.5 + 0.5 * Math.sin(angle * 1.7 + seed);
        const tongue = i >= burstCount;
        const t = age / (tongue ? 0.45 + 0.31 * f : 0.33 + 0.21 * f);
        if (t >= 1) continue;
        const expansion = 1 - (1 - t) ** 4;
        if (tongue) {
          const side = reduced ? 0 : i - burstCount - 1;
          const spread = side * (0.21 + 0.19 * f) + 0.16 * Math.sin(angle + t * 5);
          const height = (0.41 + (0.67 + 0.98 * f) * expansion) * (1 - 0.39 * t);
          put(
            layer.tongue,
            t,
            angle,
            spread * expansion,
            height * 0.31 + 0.72 * t * t - 0.23 - 0.5 * vent,
            0.23 + 0.32 * expansion,
            (0.46 + 0.54 * expansion) * (1 - 0.47 * t),
            height,
            -spread * (1 - t) * 1.5 + 0.24 * Math.sin(8 * t + angle),
          );
        } else {
          const dx = Math.cos(angle),
            dy = Math.sin(angle);
          const radius = expansion * (0.23 + f * 0.36);
          const size = (0.38 + 0.55 * expansion + 0.24 * f) * (1 - 0.23 * t);
          put(
            layer.flame,
            t,
            angle,
            dx * radius,
            dy * radius * 0.82 + t * t * 0.32 - 0.27 * vent,
            0.18 + f * 0.32 * expansion,
            size,
            size * (1.13 + 0.24 * f),
            -dx * (1 - t) * 1.42,
          );
        }
      }
      if (age < 0.4) {
        const t = age / 0.4,
          size = 0.44 + 1.17 * (1 - (1 - t) ** 3);
        put(layer.ignition, t, seed, 0, 0.09 * t - 0.25 * vent, 0.29, size, size);
      }
      for (let i = 0; i < (reduced ? 2 : 7); i++) {
        const f = ((i * 5) % 7) / 7,
          t = age / (0.19 + 0.22 * f);
        if (t >= 1) continue;
        const angle = seed + (i * Math.PI * 2) / (reduced ? 2 : 7) + 0.24 * Math.sin(i * 7.8);
        const radius = (0.92 + 0.96 * f) * (1 - (1 - t) ** 2);
        put(
          layer.ember,
          t,
          angle,
          Math.cos(angle) * radius,
          Math.sin(angle) * radius - 0.24 * t * t,
          0.11 + 0.57 * t,
          0.045 + 0.037 * f,
          (0.26 + 0.38 * f) * (1 - 0.62 * t),
          angle - Math.PI * 0.5,
        );
      }
      for (let i = 0; i < (reduced ? 4 : 17); i++) {
        const f = ((i * 5 + 3) % 17) / 17;
        const t = age / (0.58 + 0.64 * f);
        if (t >= 1) continue;
        const angle = seed + 1.9 + i * 2.39996 + 0.23 * Math.sin(i * 7.6);
        const phase = seed + i * 4.38;
        const radius = (0.72 + (1.28 * ((i * 3 + 11) % 17)) / 17) * (1 - (1 - t) ** 3);
        const size = (i % 4 === 0 ? 0.151 : 0.068 + 0.05 * f) * (0.92 + 0.08 * Math.sin(11 * t + phase));
        put(
          layer.glint,
          t,
          phase,
          Math.cos(angle) * radius,
          Math.sin(angle) * radius + 0.74 * t - 1.62 * t * t,
          0.22 + (1 + f) * t * 0.56,
          size,
          size,
          (f - 0.5) * (0.36 + 0.55 * t),
        );
      }
    }
    batch.visible = batch.count > 0;
    if (batch.visible) this.data.needsUpdate = batch.instanceMatrix.needsUpdate = true;
  }

  reset() {
    this.flash = 0;
    this.next = 0;
    this.particles.count = 0;
    this.particles.visible = false;
    for (const beam of this.beams) beam.visible = false;
    for (const shot of this.shots) shot.age = 2;
  }
}
