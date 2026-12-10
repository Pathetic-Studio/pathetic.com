import * as THREE from "three";
import type { Body } from "cannon-es";
import type { OfficeDestruction } from "./destruction";
import type { PizzaContact } from "./office-impact-audio";
import type { Resource } from "./weapons";

const toppings = [
  [-.106, .088], [.009, .116], [.115, .073], [-.046, -.005], [.051, -.042], [-.006, -.137],
];
const half = new THREE.Vector3(.204, .023, .234);
const pepperoniGravity = 1.1, sliceGravity = 3;

type Vertex = { x: number; y: number; z: number; u: number; v: number; light: number };
type Tile = 'cheese' | 'meat' | 'bread' | 'bottom';

function pizzaGeometry(resources: Resource[]) {
  const positions: number[] = [], uv: number[] = [], colors: number[] = [], indices: number[] = [];
  const tiles = { cheese: [0, .5], meat: [.5, .5], bread: [0, 0], bottom: [.5, 0] };
  const patch = (nx: number, ny: number, tile: Tile, reverse: boolean, vertex: (u: number, v: number) => Vertex) => {
    const start = positions.length / 3, [tx, ty] = tiles[tile];
    for (let iy = 0; iy <= ny; iy++) for (let ix = 0; ix <= nx; ix++) {
      const p = vertex(ix / nx, iy / ny);
      positions.push(p.x, p.y, p.z);
      uv.push(tx + .006 + .488 * THREE.MathUtils.clamp(p.u, 0, 1), ty + .006 + .488 * THREE.MathUtils.clamp(p.v, 0, 1));
      colors.push(p.light,p.light,p.light);
      if (ix === nx || iy === ny) continue;
      const a = start + iy * (nx + 1) + ix, b = a + 1, c = a + nx + 1, d = c + 1;
      if (reverse) indices.push(a,c,b, b,c,d);
      else indices.push(a,b,c, b,d,c);
    }
  };
  const finish = () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions,3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv,2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors,3));
    g.setIndex(indices); g.computeVertexNormals(); g.computeBoundingSphere(); resources.push(g);
    return g;
  };
  return { patch, finish };
}

function cheeseHeight(x: number, z: number) {
  // A little droop at the point and small pockets of melted cheese catch the room light.
  return .007 - .012 * Math.exp(-((z + .24) ** 2) / .004)
    + .0018 * Math.sin(x * 91 + z * 28) * Math.cos(z * 67 - x * 22)
    + .0012 * Math.cos(x * 31 - z * 48);
}

function baseVertex(across: number, length: number): Vertex {
  const s = across * 2 - 1;
  const width = .0014 + .1955 * length ** .9;
  const x = -.008 * (1 - length) + width * s + .0016 * Math.sin(length * 24 + 1) * length;
  const z = -.242 + .428 * length - .046 * s * s * length * length + .0017 * Math.sin(across * 19 + .4) * length;
  return {x,y:cheeseHeight(x,z),z,u:.50 + x * 2.44,v:.53 - z * 2.15,light:1};
}

function pizzaBase(resources: Resource[]) {
  const geo = pizzaGeometry(resources);
  geo.patch(17, 23, 'cheese', true, baseVertex);
  geo.patch(12, 15, 'bottom', false, (u,v) => {
    const p=baseVertex(u,v); p.y -= .0145 + .004*v; return p;
  });
  for (const side of [0,1]) {
    geo.patch(23, 2, 'bread', side === 1, (u,v) => {
      const p = baseVertex(side,u);
      p.y -= (.0145+.004*u)*(1-v); p.u=u; p.v=.17+v*.077;
      p.light = v > .98 ? .67 : .93;
      return p;
    });
  }
  // A puffed, uneven heel: thicker at the centre and pinched at each cut end.
  geo.patch(34, 12, 'bread', false, (u,v) => {
    const p=baseVertex(u,1), a=v*Math.PI*2;
    const taper = .18 + .82 * Math.min(1, Math.sin(u*Math.PI)*9);
    const swell = taper * (1 + .17*Math.sin(u*29+.5) + .095*Math.sin(u*53+2));
    p.z += .019 * swell * Math.cos(a);
    p.y = .009 + .023 * swell * Math.sin(a) + .003 * Math.sin(u*19);
    p.u=u; p.v=.34 + .26*Math.sin(a) + .10*Math.cos(a);
    p.light=.84 + .16*Math.max(0,Math.sin(a));
    return p;
  });
  return geo.finish();
}

function pepperoni(index: number, resources: Resource[]) {
  const geo=pizzaGeometry(resources);
  const seed=index*.97+.4, maxRadius=.036+(index%3)*.0019;
  const shape=(angle:number,r:number) => {
    const a=angle*Math.PI*2, ca=Math.cos(a), sa=Math.sin(a);
    const width = maxRadius * (1 + .04*Math.sin(3*a+seed)+.023*Math.cos(7*a-seed));
    const lip = .002+.0045*(.6+.4*Math.sin(3*a+seed))+.0022*Math.sin(5*a-seed);
    return {x:ca*width*r,y:lip*r**3+.00065*r*Math.sin(4*a+seed),z:sa*width*r*.94,
      u:.50 + ca*r*.34+.09*Math.sin(seed),v:.50 + sa*r*.34+.09*Math.cos(seed),light:1};
  };
  // The rim curls and browns unevenly; the marbling carries round to the underside in flight.
  geo.patch(26, 6, 'meat', false, (a,r) => {
    const p=shape(a,r); p.light = 1.09 - .37*r**5; return p;
  });
  geo.patch(26, 2, 'meat', true, (a,r) => {
    const p=shape(a,r);p.y-=.0033;p.light=.74;return p;
  });
  geo.patch(26, 1, 'meat', false, (a,v) => {
    const p=shape(a,1); p.y-=v*.0033;p.light=.58;return p;
  });
  return geo.finish();
}

type Flight = { mesh: THREE.Object3D; velocity: THREE.Vector3; remaining: number; slice: boolean };

export class PrinterPizza {
  readonly root = new THREE.Group();
  readonly held: THREE.Group;
  readonly hit: THREE.Mesh;
  readonly body: Body;
  available = false;
  spent = false;
  private cheese = new THREE.Group();
  private disks: THREE.Mesh[] = [];
  private rounds: Flight[] = [];
  private remaining = toppings.length;
  get pepperoniLeft() { return this.remaining; }
  private inFlight = 0;
  private rotation = new THREE.Matrix4();
  private ray = new THREE.Raycaster();
  private direction = new THREE.Vector3();
  private travel = new THREE.Vector3();

  constructor(scene: THREE.Scene, private physics: OfficeDestruction, resources: Resource[],
    private onContact?: (kind: PizzaContact, point: THREE.Vector3) => void) {
    const atlas = typeof document === "undefined" ? null : new THREE.TextureLoader().load("/images/jobs-breakout/pizza-materials.webp");
    if (atlas) {
      atlas.colorSpace = THREE.SRGBColorSpace; atlas.anisotropy = 4; resources.push(atlas);
    }
    const material = new THREE.MeshStandardMaterial({ map: atlas, vertexColors: true, roughness: .66 });
    const salami = new THREE.MeshStandardMaterial({ map: atlas, vertexColors: true, roughness: .43 });
    const base = new THREE.Mesh(pizzaBase(resources), material);
    base.name = "Baked cheese slice"; base.castShadow = base.receiveShadow = true;
    this.cheese.add(base);
    for (const [i, [x,z]] of toppings.entries()) {
      const disk = new THREE.Mesh(pepperoni(i,resources), salami);
      disk.name = "Pepperoni " + (i + 1);
      disk.castShadow = disk.receiveShadow = true;
      disk.position.set(x,cheeseHeight(x,z)+.0031,z); disk.rotation.y = i*.91;
      this.cheese.add(disk); this.disks.push(disk);
      const shot = disk.clone(); shot.visible = false; scene.add(shot);
      this.rounds.push({ mesh: shot, velocity: new THREE.Vector3(), remaining: 0, slice: false });
    }
    const flyingSlice = base.clone(); flyingSlice.visible = false; scene.add(flyingSlice);
    this.rounds.push({ mesh: flyingSlice, velocity: new THREE.Vector3(), remaining: 0, slice: true });
    this.held = this.cheese.clone(true); this.held.rotation.set(.65,-.12,-.12);
    this.root.name = "Printer pizza"; this.root.add(this.cheese); scene.add(this.root);
    const proxyMaterial = new THREE.MeshBasicMaterial({ visible: false });
    // The triangular proxy follows the crust instead of capturing the empty corners of a box.
    this.hit = new THREE.Mesh(base.geometry, proxyMaterial); this.hit.scale.set(1.03, 1.1, 1.03);
    this.hit.userData.pickupProxy = true; this.root.add(this.hit); resources.push(material,salami,proxyMaterial);
    this.body = physics.addProp(this.root, half, .20, undefined, "pizza");
    this.reset();
  }

  reveal(position: THREE.Vector3, rotation: THREE.Quaternion, velocity: THREE.Vector3) {
    this.available = true;
    this.root.traverse(part => { part.userData.weapon = "pizza"; });
    this.physics.releaseProp(this.body, position, rotation, 1, velocity);
    this.body.angularVelocity.set(-.55,.23,.12);
  }

  launch(pose: THREE.Matrix4, target: THREE.Vector3) {
    if (!this.available || this.spent) return;
    const slice = this.remaining === 0;
    const shot = this.rounds[slice ? toppings.length : --this.remaining];
    if (slice) {
      this.spent = true;
      this.root.traverse(part => { delete part.userData.weapon; });
      shot.mesh.position.setFromMatrixPosition(pose);
    } else {
      const disk = this.disks[this.remaining];
      shot.mesh.position.copy(disk.position).applyMatrix4(pose);
      disk.visible = false;
      this.held.children[this.remaining + 1].visible = false;
    }
    shot.mesh.quaternion.setFromRotationMatrix(this.rotation.extractRotation(pose));
    if (!slice) shot.mesh.quaternion.multiply(this.disks[this.remaining].quaternion);
    this.inFlight++;
    shot.mesh.visible = true;
    shot.velocity.subVectors(target, shot.mesh.position);
    const flightTime = Math.max(.005, shot.velocity.length() / (slice ? 12 : 20));
    // Throw from the visible topping, on an arc that reaches the point under the cursor.
    shot.velocity.divideScalar(flightTime);
    shot.velocity.y += .5 * (slice ? sliceGravity : pepperoniGravity) * flightTime;
    shot.remaining = Math.max(1.15, flightTime + .1);
    return slice ? "slice" : "pepperoni";
  }

  update(dt: number, onHit: () => void) {
    if (!this.inFlight) return;
    for (const shot of this.rounds) {
      if (!shot.mesh.visible) continue;
      const { mesh, velocity, slice } = shot;
      const gravity = slice ? sliceGravity : pepperoniGravity;
      this.travel.copy(velocity).multiplyScalar(dt);
      this.travel.y -= .5 * gravity * dt * dt;
      velocity.y -= gravity * dt;
      this.direction.copy(this.travel).normalize(); this.ray.set(mesh.position, this.direction);
      const distance = this.travel.length();
      const floorDistance = this.direction.y < 0 ? Math.max(0, mesh.position.y / -this.direction.y) : Infinity;
      const hit = this.physics.projectileHit(this.ray, Math.min(floorDistance, distance), slice ? .19 : .039);
      const floor = !hit && floorDistance <= distance;
      shot.remaining -= dt;
      if (!hit && !floor && shot.remaining > 0) {
        mesh.position.add(this.travel);
        mesh.rotateY(dt * (slice ? 8 : 17)); continue;
      }
      mesh.visible = false; this.inFlight--;
      if (floor) this.ray.ray.at(floorDistance, mesh.position);
      if (hit || floor) this.onContact?.(slice ? "slice" : "pepperoni", hit?.point ?? mesh.position);
      if (hit) {
        const power = slice ? 3 : hit.object.userData.panel ? 2 : 1.25;
        this.physics.hit(hit.object, hit.point, this.direction, power, 0, "fractures-only");
      }
      if (slice) {
        if (hit) mesh.position.copy(hit.point).addScaledVector(this.direction, -.21);
        this.physics.releaseProp(this.body, mesh.position, mesh.quaternion, 1, velocity.multiplyScalar(.1));
      }
      if (hit) onHit();
    }
  }

  reset() {
    this.available = this.spent = false; this.remaining = toppings.length; this.inFlight = 0;
    this.physics.setPropEnabled(this.body, false);
    this.disks.forEach((disk,i) => { disk.visible = this.held.children[i+1].visible = true; });
    this.rounds.forEach(shot => { shot.mesh.visible = false; });
  }
}
