import * as THREE from "three";
import * as CANNON from "cannon-es";
import type { OfficeDestruction } from "./destruction";
import type { Resource } from "./weapons";

/** An open cup of crooked sticks and grass, baked into one vertex-coloured draw. */
function makeWovenNest() {
  const vertices: number[] = [], colors: number[] = [];
  const wood = [0x614530, 0x8f6d46, 0xba9665, 0xa1835b, 0x493a2a];
  const normal = new THREE.Vector3(), across = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  let seed = 84223;
  const random = () => { seed = (Math.imul(1664525, seed) + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 76; i++) {
    const angle = i * 2.39996, layer = random(), core = i < 17;
    const radius = core ? .055 + .09 * layer : .17 + .13 * layer;
    const length = core ? .15 + .035 * random() : .17 + .11 * random();
    const thickness = core ? .0055 : .004 + random() * .007;
    const tint = new THREE.Color(wood[i % wood.length]);
    const rings: THREE.Vector3[][] = [];
    for (let j = 0; j <= 4; j++) {
      const t = j / 2 - 1;
      const bend = radius - .05 * t * t + (random() - .5) * .015;
      const position = new THREE.Vector3(
        Math.cos(angle) * bend - Math.sin(angle) * length * t,
        (core ? -.037 : -.023 + .068 * layer) + .026 * t * t + (random() - .5) * .025,
        (Math.sin(angle) * bend + Math.cos(angle) * length * t) * .85,
      );
      normal.set(Math.cos(angle), 0, Math.sin(angle));
      const r = thickness * (1.13 - j * .17);
      rings.push(Array.from({ length: 4 }, (_, k) => {
        const arc = k * Math.PI / 2;
        across.copy(normal).multiplyScalar(r * Math.cos(arc)).addScaledVector(up, r * Math.sin(arc));
        return position.clone().add(across);
      }));
    }
    for (let j = 1; j < rings.length; j++) for (let k = 0; k < 4; k++) {
      const next = (k + 1) % 4;
      for (const vertex of [rings[j-1][k],rings[j-1][next],rings[j][k], rings[j][k],rings[j-1][next],rings[j][next]]) {
        vertices.push(vertex.x, vertex.y, vertex.z); colors.push(tint.r, tint.g, tint.b);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export function prepareCeilingNest(physics: OfficeDestruction, fixture: CANNON.Body, resources: Resource[]) {
  const sticks = makeWovenNest(), straw = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .97 });
  const mesh = new THREE.Mesh(sticks, straw);
  mesh.name = "Pigeon nest"; mesh.castShadow = mesh.receiveShadow = true;
  const ellipsoid = new THREE.SphereGeometry(1, 16, 12);
  const p = ellipsoid.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), width = .068 * (1 - .13 * y);
    p.setXYZ(i, p.getX(i) * width, y * .091, p.getZ(i) * width);
  }
  ellipsoid.computeVertexNormals();
  const ivory = new THREE.MeshStandardMaterial({ color: 0xf6f0de, roughness: .66 });
  resources.push(sticks, straw, ellipsoid, ivory);
  // The nest starts just above the front lip. A shallow compound bowl lets the
  // eggs slide over its rim as the bundle tips, with only three moving bodies.
  const center = new THREE.Vector3(-.14, .12, .42);
  const bowl = [
    new THREE.Box3(new THREE.Vector3(-.21,-.042,-.17), new THREE.Vector3(.21,-.015,.17)),
    new THREE.Box3(new THREE.Vector3(-.25,-.021,-.155), new THREE.Vector3(-.20,.034,.155)),
    new THREE.Box3(new THREE.Vector3(.20,-.021,-.155), new THREE.Vector3(.25,.034,.155)),
    new THREE.Box3(new THREE.Vector3(-.18,-.021,-.20), new THREE.Vector3(.18,.034,-.15)),
  ];
  const nest = physics.preparePropShard(mesh, center, bowl, .16, undefined, "paper");
  const contents = [nest];
  for (const sign of [-1, 1]) {
    const egg = new THREE.Mesh(ellipsoid, ivory); egg.name = sign < 0 ? "Pigeon egg 1" : "Pigeon egg 2";
    egg.castShadow = egg.receiveShadow = true;
    const local = center.clone().add(new THREE.Vector3(sign * .09, .081, sign * .044));
    contents.push(physics.preparePropShard(egg, local, new CANNON.Sphere(.068), .038, undefined, "paper"));
  }
  const down = new THREE.Vector3(0, -1, 0);
  const seat = new THREE.Vector3(fixture.position.x, fixture.position.y, fixture.position.z).add(center);
  return () => {
    physics.shatterProp(fixture, contents, seat, down, .06, { keepSource: true });
    nest.body.velocity.set(-.22, -.6, 1.18); nest.body.angularVelocity.set(3.2, .2, -.9);
    contents[1].body.velocity.set(-.6, -.2, 1.32); contents[1].body.angularVelocity.set(1.8, -.4, .7);
    contents[2].body.velocity.set(.45, -.15, 1.08); contents[2].body.angularVelocity.set(-.7, .2, -1.4);
  };
}
