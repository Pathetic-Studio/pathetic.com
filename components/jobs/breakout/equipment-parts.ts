import * as THREE from "three";
import type { Body } from "cannon-es";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

export type XYZ = [number, number, number];
export type AtlasRect = readonly [number, number, number, number];
export type PartShape = "hollow";
export type Piece = {
  name: string;
  geometry: THREE.BufferGeometry;
  center: THREE.Vector3;
  half: THREE.Vector3;
  mass: number;
  volumes?: THREE.Box3[];
  children?: Piece[];
  body?: Body;
};
/** Bake the details into one draw per intact object. Loose parts enter the physics world on impact. */
export class PartBuilder {
  private surfaces: THREE.BufferGeometry[] = [];
  constructor(private readonly printed = false) {}
  add(geometry: THREE.BufferGeometry, color: number, at: XYZ, rotation: XYZ = [0, 0, 0], label?: AtlasRect) {
    geometry.rotateX(rotation[0]);
    geometry.rotateY(rotation[1]);
    geometry.rotateZ(rotation[2]);
    geometry.translate(...at);
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    if (flat !== geometry) geometry.dispose();
    if (this.printed) {
      const [x, y, w, h] = label ?? [772, 260, 248, 248];
      const uv = flat.getAttribute("uv");
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, (x + THREE.MathUtils.clamp(uv.getX(i), 0, 1) * w) / 1024,
          1 - (y + (1 - THREE.MathUtils.clamp(uv.getY(i), 0, 1)) * h) / 512);
      }
      if (label) flat.userData.decal = true;
    } else flat.deleteAttribute("uv");
    const tint = new THREE.Color(color),
      colors = new Float32Array(flat.getAttribute("position").count * 3);
    for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i);
    flat.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    this.surfaces.push(flat);
  }
  box(size: XYZ, at: XYZ, color: number, radius = 0, rotation: XYZ = [0, 0, 0]) {
    const geometry = radius
      ? new RoundedBoxGeometry(...size, 1, radius)
      : new THREE.BoxGeometry(...size);
    this.add(geometry, color, at, rotation);
  }
  disc(radius: number, depth: number, at: XYZ, color: number, rotation: XYZ = [0, 0, 0]) {
    this.add(new THREE.CylinderGeometry(radius, radius, depth, 20), color, at, rotation);
  }
  decal(label: AtlasRect, width: number, height: number, at: XYZ, rotation: XYZ = [0, 0, 0]) {
    this.add(new THREE.PlaneGeometry(width, height), 0xffffff, at, rotation, label);
  }
  plate(outline: number[][], depth: number, z: number, color: number) {
    const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
    this.add(new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }), color, [0, 0, z], [0, 0, 0]);
  }
  finish(name: string, mass: number, shape?: PartShape): Piece {
    const geometry = mergeGeometries(this.surfaces)!;
    const piece = makePiece(name, geometry, mass);
    if (shape === "hollow") {
      piece.volumes = this.surfaces.filter(surface => !surface.userData.decal).map(surface => {
        surface.computeBoundingBox();
        return surface.boundingBox!;
      });
    }
    for (const surface of this.surfaces) surface.dispose();
    return piece;
  }
}
export function makePiece(name: string, geometry: THREE.BufferGeometry, mass: number): Piece {
  geometry.computeBoundingBox();
  const center = geometry.boundingBox!.getCenter(new THREE.Vector3());
  const half = geometry.boundingBox!.getSize(new THREE.Vector3()).multiplyScalar(.5)
    .max(new THREE.Vector3(.01, .007, .01));
  return { name, mass, geometry, center, half };
}
export function assembly(name: string, children: Piece[]): Piece {
  const geometry = mergeGeometries(children.map(p => p.geometry))!;
  const piece = makePiece(name, geometry, children.reduce((mass, p) => mass + p.mass, 0));
  piece.children = children;
  // Keep empty space inside an assembly. A solid cabinet collider would eject
  // every drawer and circuit inside it on the first simulation step.
  piece.volumes = children.flatMap(p => p.volumes ?? [
    new THREE.Box3().setFromCenterAndSize(p.center, p.half.clone().multiplyScalar(2)),
  ]);
  return piece;
}
export function part(name: string, mass: number, draw: (p: PartBuilder) => void, shape?: PartShape) {
  const p = new PartBuilder();
  draw(p);
  return p.finish(name, mass, shape);
}
export const front: XYZ = [Math.PI / 2, 0, 0];
