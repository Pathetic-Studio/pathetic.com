import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { applyBuildingGlyphUVs } from "@/components/blocks/talent-matrix/building-glyph-uvs";
import { cropBuildingAtFloor } from "@/components/blocks/talent-matrix/crop-building-at-floor";
import { matrixTexture, tileCityPlane } from "@/components/blocks/talent-matrix/city-surfaces";
import type { MatrixCityView } from "@/lib/matrix-office-passage";
import type { Resource } from "./weapons";

const SCALE = .005;
const plate = new THREE.Vector3(.73, .035, .82);
const ease = (x: number) => THREE.MathUtils.smootherstep(x, 0, 1);

function miniatureAtlas() {
  const image = document.createElement("canvas");
  image.width = 64; image.height = 96;
  const g = image.getContext("2d")!;
  g.fillStyle = "#031009"; g.fillRect(0, 0, 64, 96);
  g.font = "bold 7px monospace";
  const letters = "01PATHETIC";
  for (let y = 0; y < 12; y++) for (let x = 0; x < 10; x++) {
    const index = (x * 37 + y * 13 + x * y) % 19;
    g.fillStyle = index < 4 ? "#6fe68e" : "#1c683a";
    g.fillText(letters[index % letters.length], x * 6.4, y * 8 + 7);
  }
  return image;
}

/** The tabletop and the homepage use the same GLB, floor cut and facade UVs. */
export class MatrixDeskModel {
  readonly root = new THREE.Group();
  readonly half = plate.clone().multiplyScalar(.5);
  private loading?: Promise<boolean>;
  get ready() {
    return this.loading ??= this.load(this.view).then(() => this.loaded).catch(() => {
      this.root.visible = false;
      return false;
    });
  }
  readonly camera = new THREE.PerspectiveCamera();
  private city = new THREE.Group();
  private start = new THREE.Vector3(0, 7, 66);
  private startRotation = new THREE.Quaternion();
  private distanceRatio = 1;
  private sourceFrame: MatrixCityView["frame"] = { left: 0, top: 0, width: 1, height: 1 };
  private startFov = 60;
  readonly stage = new THREE.Scene();
  private roomDepth = { value: null as THREE.DepthTexture | null };
  private frameSize = { value: new THREE.Vector2() };
  private scenery: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  private entered = false;
  private loaded = false;
  private closed = false;

  constructor(tableY: number, private resources: Resource[], private view?: MatrixCityView) {
    this.stage.matrixAutoUpdate = false;
    this.root.name = "Talent Matrix scale model";
    this.root.position.set(-1.60, tableY + this.half.y + .001, -1.61);
    this.city.scale.setScalar(SCALE);
    this.city.position.set(0, this.half.y + .001, 42 * SCALE);
    this.root.add(this.city);
    const board = new THREE.BoxGeometry(plate.x, plate.y, plate.z);
    const laminate = new THREE.MeshStandardMaterial({ color: 0x18302a, roughness: .50, metalness: .25 });
    this.resources.push(board, laminate);
    const base = new THREE.Mesh(board, laminate);
    base.castShadow = base.receiveShadow = true;
    this.root.add(base);
    if (view) {
      this.start.fromArray(view.position);
      this.startRotation.fromArray(view.orientation);
      this.startFov = view.fov;
      this.sourceFrame = view.frame;
    }
  }

  private async load(view?: MatrixCityView) {
    const { scene } = await new GLTFLoader().loadAsync("/models/pathetic-city.glb");
    const originals = new Set<Resource>();
    const buildings: THREE.BufferGeometry[] = [];
    let facade: THREE.Texture, streets: THREE.Texture;
    if (!this.closed) {
      facade = matrixTexture(view?.facade ?? miniatureAtlas());
      streets = view ? matrixTexture(view.floor) : facade;
      // The same artwork is seen from centimetres away and eventually across
      // the desk. Mipmaps keep the distant windows from sparkling.
      for (const tex of new Set([facade, streets])) {
        tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
        this.resources.push(tex);
      }
      const streetMaterial = new THREE.MeshBasicMaterial({ map: streets, color: 0x82ff92, side: THREE.DoubleSide });
      const pavement = new THREE.PlaneGeometry(plate.x - .008, plate.z - .008);
      pavement.rotateX(-Math.PI / 2);
      const uv = pavement.getAttribute("uv");
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2.6, uv.getY(i) * 2.8);
      const floor = new THREE.Mesh(pavement, streetMaterial); floor.position.y = this.half.y + .0003;
      this.root.add(floor); this.resources.push(pavement, streetMaterial);
    }
    scene.updateMatrixWorld(true);
    scene.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      originals.add(object.geometry);
      for (const mat of Array.isArray(object.material) ? object.material : [object.material]) originals.add(mat);
      if (this.closed) return;
      const isSky = object.name.startsWith("Matrix_Backdrop_");
      if (isSky || object.name.startsWith("Matrix_Floor_")) {
        if (!view) return;
        if (isSky) object.scale.y *= view.quality === "mobile" ? 1.28 : view.quality === "tablet" ? 1.15 : 1;
        else if (view.quality !== "desktop") { object.scale.x *= 3; object.scale.y *= 3; }
        const edgeUV = object.geometry.getAttribute("uv").clone();
        tileCityPlane(object, isSky);
        const geometry = object.geometry.clone().applyMatrix4(object.matrixWorld);
        geometry.setAttribute("edgeUV", edgeUV);
        const map = matrixTexture(isSky ? view.sky : view.floor);
        const material = new THREE.MeshBasicMaterial({ map, color: isSky ? 0x56d872 : 0x82ff92,
          side: THREE.DoubleSide, transparent: true, depthTest: false, depthWrite: false });
        // Blend the receding horizon over the coded room, using its real depth
        // so the original sky never covers a nearer building or leaks room colour.
        material.onBeforeCompile = shader => {
          shader.uniforms.roomDepth = this.roomDepth;
          shader.uniforms.frameSize = this.frameSize;
          shader.vertexShader = "attribute vec2 edgeUV; varying vec2 edgeCoords;\n" +
            shader.vertexShader.replace("#include <uv_vertex>", "#include <uv_vertex>\nedgeCoords = edgeUV;");
          shader.fragmentShader = "varying vec2 edgeCoords; uniform sampler2D roomDepth; uniform vec2 frameSize;\n" +
            shader.fragmentShader.replace("#include <map_fragment>", `
              #include <map_fragment>
              if (gl_FragCoord.z > texture2D(roomDepth, gl_FragCoord.xy / frameSize).r + .000002) discard;
              vec2 edge = min(edgeCoords, 1. - edgeCoords);
              diffuseColor.a *= smoothstep(0., .12, min(edge.x, edge.y));
            `);
        };
        const plane = new THREE.Mesh(geometry, material);
        plane.renderOrder = isSky ? -2 : -1;
        if (!isSky) plane.position.y = .3;
        this.stage.add(plane); this.scenery.push(plane);
        return;
      }
      cropBuildingAtFloor(object, -.077);
      applyBuildingGlyphUVs(object);
      buildings.push(object.geometry.applyMatrix4(object.matrixWorld));
    });
    originals.forEach(item => item.dispose());
    if (this.closed || !buildings.length) return;
    const skyline = mergeGeometries(buildings)!;
    buildings.forEach(geometry => geometry.dispose());
    const faceMaterial = new THREE.MeshBasicMaterial({ map: facade!, side: THREE.DoubleSide });
    const faces = new THREE.Mesh(skyline, faceMaterial);
    faces.castShadow = true;
    const outlines = new THREE.EdgesGeometry(skyline, 28);
    const lines = new THREE.LineBasicMaterial({ color: 0x3ad76a, transparent: true, opacity: .76 });
    this.city.add(faces, new THREE.LineSegments(outlines, lines));
    this.resources.push(skyline, faceMaterial, outlines, lines);
    this.loaded = true;
  }

  private releaseScenery() {
    for (const plane of this.scenery) {
      plane.removeFromParent(); plane.geometry.dispose();
      plane.material.map?.dispose(); plane.material.dispose();
    }
    this.scenery.length = 0; this.roomDepth.value = null;
  }

  drawHorizon(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, depth: THREE.DepthTexture, size: THREE.Vector2) {
    if (!this.scenery.length) return;
    this.roomDepth.value = depth; this.frameSize.value.copy(size);
    this.city.updateWorldMatrix(true, false);
    this.stage.matrix.copy(this.city.matrixWorld); this.stage.matrixWorldNeedsUpdate = true;
    const clear = renderer.autoClear;
    renderer.autoClear = false;
    try { renderer.render(this.stage, camera); } finally { renderer.autoClear = clear; }
  }

  entryCamera(progress: number, player: THREE.PerspectiveCamera) {
    if (!this.loaded || progress >= 1) {
      this.releaseScenery();
      return player;
    }
    if (!this.entered) {
      this.entered = true;
      this.city.localToWorld(this.start);
      this.city.getWorldQuaternion(this.camera.quaternion);
      this.startRotation.premultiply(this.camera.quaternion);
      const desk = this.root.getWorldPosition(this.camera.position);
      this.distanceRatio = player.position.distanceTo(desk) / Math.max(.001, this.start.distanceTo(desk));
    }
    // Equal changes in apparent scale take small steps among the towers and
    // longer steps across the room, all along the same uninterrupted dolly.
    const t = THREE.MathUtils.smoothstep(progress, 0, 1);
    const ratio = this.distanceRatio;
    const travel = Math.abs(ratio - 1) < .001 ? t : (Math.pow(ratio, t) - 1) / (ratio - 1);
    this.camera.position.lerpVectors(this.start, player.position, travel);
    this.camera.quaternion.slerpQuaternions(this.startRotation, player.quaternion, t);
    this.camera.fov = THREE.MathUtils.lerp(this.startFov, player.fov, t);
    this.camera.near = THREE.MathUtils.lerp(.001, player.near, travel);
    this.camera.far = player.far;
    // A partly visible Matrix section has an off-centre vanishing point.
    // Its framing opens to the full room on the same clock as the camera.
    const frame = this.sourceFrame, aspect = player.aspect;
    this.camera.setViewOffset(
      aspect * THREE.MathUtils.lerp(frame.width, 1, t), THREE.MathUtils.lerp(frame.height, 1, t),
      -aspect * frame.left * (1 - t), -frame.top * (1 - t), aspect, 1,
    );
    this.camera.updateMatrixWorld();
    if (this.scenery.length) {
      const opacity = 1 - ease(progress / .19);
      if (!opacity) this.releaseScenery();
      else for (const plane of this.scenery) plane.material.opacity = opacity;
    }
    return this.camera;
  }

  dispose() { this.closed = true; this.releaseScenery(); }
}
