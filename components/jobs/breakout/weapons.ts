import * as THREE from "three";
import { badgeOcclusion, gripBadge } from "./grip-badge";

export { getGripDropNdc, MEME_PHONE, ICED_LATTE, WEAPONS, type WeaponId } from "./weapon-options";
export type MeleeTool = "hammer" | "bat";
export type Resource = { dispose(): void };

/** All models use -Z as their firing direction, including the portfolio gun. */
export function createWeapon(id: "pistol" | MeleeTool, resources: Resource[], template?: THREE.Group) {
  const group = new THREE.Group();
  group.name = id;
  if (id === "bat") {
    const profile = (name: string, points: number[][], colors: (y: number) => number) => {
      const geometry = new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), 24);
      const vertices = geometry.getAttribute("position"), color = new THREE.Color(), tint = new Float32Array(vertices.count * 3);
      for (let i = 0; i < vertices.count; i++) {
        const y = vertices.getY(i), angle = Math.atan2(vertices.getZ(i), vertices.getX(i));
        color.setHex(colors(y)).multiplyScalar(.95 + .05 * Math.sin(5 * angle + y * 2));
        color.toArray(tint, i * 3);
      }
      geometry.setAttribute("color", new THREE.BufferAttribute(tint, 3));
      const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .41 });
      const mesh = new THREE.Mesh(geometry, material); mesh.name = name; mesh.castShadow = mesh.receiveShadow = true;
      resources.push(geometry, material); group.add(mesh);
    };
    profile("Maple bat handle", [[0,-.10],[.043,-.10],[.052,-.087],[.053,-.069],[.045,-.058],[.027,-.048],[.025,.03],[.025,.16],[.027,.24],[.028,.26]],
      y => y < -.048 || y > .23 ? 0xd4a16b : 0x39332b);
    profile("Maple bat barrel", [[.028,.26],[.032,.34],[.041,.45],[.056,.58],[.063,.65],[.063,.658],[.063,.674],[.064,.68],[.066,.805],[.062,.856],[.052,.876],[.031,.887],[0,.888]],
      y => y > .655 && y < .678 ? 0x34312b : 0xe3ba86);
    return group;
  }
  if (template) {
    const model = template.clone(true);
    // The portfolio pistol points -X; the baked hammer already points +Y,
    // with its round face at y=.77 toward -X and its curved claw toward +X.
    if (id === "pistol") model.rotation.y = -Math.PI / 2;
    model.traverse(object => { if (object instanceof THREE.Mesh) { object.castShadow = true; if (id === "hammer") object.receiveShadow = true; } });
    group.add(model); return group;
  }
  const mat = (color: number, metalness = 0.15, roughness = 0.5) => {
    const m = new THREE.MeshStandardMaterial({ color, metalness, roughness }); resources.push(m); return m;
  };
  const steel = mat(0x454b50, 0.8, 0.28), dark = mat(0x161a1c), chrome = mat(0xbec7cc, 0.9, 0.22);
  const add = (geo: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
    resources.push(geo); const mesh = new THREE.Mesh(geo, material); mesh.position.set(x, y, z); mesh.castShadow = true; group.add(mesh); return mesh;
  };
  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => add(new THREE.BoxGeometry(w, h, d), m, x, y, z);
  if (id === "pistol") {
    box(0.12, 0.12, 0.5, steel, 0, 0.09, -0.08);
    box(0.11, 0.28, 0.13, dark, 0, -0.08, 0.07).rotation.x = -0.2;
    box(0.02, 0.03, 0.04, chrome, 0, 0.16, -0.27);
  } else if (id === "hammer") {
    const profile = [[0, -.105], [.035, -.102], [.043, -.083], [.041, -.04], [.034, .18],
      [.047, .32], [.05, .386], [.03, .394], [0, .396]].map(([r, y]) => new THREE.Vector2(r, y));
    const handle = add(new THREE.LatheGeometry(profile, 14), mat(0x173751, .02, .79), 0, 0, 0);
    handle.name = "Rubber handle";
    add(new THREE.CylinderGeometry(.033, .03, .39, 12), chrome, 0, .565, 0).name = "Handle shaft";
    handle.scale.z = .77;
    box(.12, .089, .071, steel, 0, .77, 0);
    const bell = [[0, -.148], [.038, -.148], [.041, -.141], [.038, -.115],
      [.027, -.093], [.026, -.071], [.034, -.052], [0, -.05]].map(([r, x]) => new THREE.Vector2(r, x));
    add(new THREE.LatheGeometry(bell, 20), chrome, 0, .77, 0).rotation.z = -Math.PI / 2;
    const claw = new THREE.Shape();
    claw.moveTo(.029, .815); claw.bezierCurveTo(.13, .83, .223, .754, .272, .663);
    claw.bezierCurveTo(.202, .719, .134, .766, .031, .738); claw.closePath();
    const tine = new THREE.ExtrudeGeometry(claw, { depth: .022, bevelThickness: .003, bevelSize: .003, bevelSegments: 1, curveSegments: 6 });
    const prong = add(tine, steel, 0, 0, .008);
    const other = prong.clone(); other.position.z = -.03; group.add(other);
  }
  return group;
}

/** Two boxes in the display body's frame keep the space next to the shaft empty. */
export function hammerColliderParts(art: THREE.Object3D) {
  art.updateWorldMatrix(true, true);
  const inverse = art.parent!.matrixWorld.clone().invert(), relative = new THREE.Matrix4();
  const head = new THREE.Box3(), handle = new THREE.Box3(), local = new THREE.Box3();
  art.traverse(mesh => {
    if (!(mesh instanceof THREE.Mesh)) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    local.copy(mesh.geometry.boundingBox!).applyMatrix4(relative.multiplyMatrices(inverse, mesh.matrixWorld));
    (/handle/i.test(mesh.name) ? handle : head).union(local);
  });
  return [head, handle].filter(part => !part.isEmpty());
}

// The baked colour map supplies scratches, stamping and grip checkering. Tint
// the metal and grip independently, keeping one draw and one map for all finishes.
export const pistolFinishes = {
  black: { steel: 0x303339, grip: 0x272629, polish: .43 },
  nickel: { steel: 0xc8cdd5, grip: 0x6f3220, polish: .28 },
  ultraviolet: { steel: 0x8d63dc, grip: 0x201d35, polish: .34 },
} as const;

export function finishPistol(material: THREE.MeshStandardMaterial, finish: keyof typeof pistolFinishes = "black") {
  const { steel, grip, polish } = pistolFinishes[finish];
  material.name = "Brushed " + finish;
  material.roughness = polish;
  material.metalness = .57;
  material.customProgramCacheKey = () => "pistol-brushed";
  material.onBeforeCompile = shader => {
    shader.uniforms.steelColor = { value: new THREE.Color(steel) };
    shader.uniforms.gripColor = { value: new THREE.Color(grip) };
    shader.vertexShader = "varying vec3 vStock;\n" + shader.vertexShader.replace(
      "#include <begin_vertex>", "#include <begin_vertex>\nvStock=position;");
    shader.fragmentShader = "varying vec3 vStock; uniform vec3 steelColor, gripColor;\n" + shader.fragmentShader.replace(
      "#include <map_fragment>", `#include <map_fragment>
      vec3 ink = diffuseColor.rgb;
      float wood = smoothstep(.13,.37, (ink.r - ink.b) / (.013 + ink.r));
      float value = dot(ink, vec3(.28,.60,.12));
      // Replace the painted grip screw under the emblem with uninterrupted stock.
      vec2 badge = vec2((vStock.x-.204)*sign(vStock.z),vStock.y+.108);
      float inset = (1.-smoothstep(.038,.047,length(badge))) * smoothstep(.018,.026,abs(vStock.z));
      wood = mix(wood,1.,inset);
      value = mix(value,.109,inset);
      vec2 grainUV = vMapUv * vec2(290.,1780.);
      float grain = fract(52.982 * fract(dot(floor(grainUV),vec2(.06711,.00584))))-.5;
      grain *= 1.-smoothstep(.65,2.5,length(fwidth(grainUV)));
      vec3 coat = mix(steelColor, gripColor, wood);
      float proof = smoothstep(.26,.65,value);
      diffuseColor.rgb = coat * mix(.2+value*4.4,.24+value*9.,wood) * (1.+grain*.22)
                       + vec3(proof*.30);
      `).replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor + grain*.11, .68, wood);`).replace(
      "#include <metalnessmap_fragment>", `#include <metalnessmap_fragment>
      metalnessFactor *= 1. - wood;`).replace("#include <aomap_fragment>", `
      #ifdef USE_AOMAP
        float contact = texture2D(aoMap, badge/.12+.5).r;
        reflectedLight.directDiffuse *= contact;
        reflectedLight.indirectDiffuse *= contact;
        reflectedLight.indirectSpecular *= contact;
      #endif`);
  };
}

export function fitPortfolioPistol(source: THREE.Group, resources: Resource[]) {
  // Bake the same static/skinned model pose used by the portfolio's FPS mode.
  const content = new THREE.Group(), vertex = new THREE.Vector3();
  source.updateMatrixWorld(true);
  source.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    const geometry = child.geometry.clone(); resources.push(geometry);
    if (child instanceof THREE.SkinnedMesh) {
      child.skeleton.update();
      const position = geometry.getAttribute("position");
      for (let i = 0; i < position.count; i++) {
        vertex.fromBufferAttribute(position, i); child.applyBoneTransform(i, vertex); position.setXYZ(i, vertex.x, vertex.y, vertex.z);
      }
      geometry.deleteAttribute("skinIndex"); geometry.deleteAttribute("skinWeight"); geometry.computeVertexNormals();
    }
    // Bake to the pistol's axes before measuring. Transforming the loose
    // skin bounds by the bone rotation inflated the collider and offset the grip.
    geometry.applyMatrix4(child.matrixWorld);
    geometry.computeBoundingBox(); geometry.computeBoundingSphere();
    if (child.material instanceof THREE.MeshStandardMaterial && child.material.map) {
      if (typeof document !== "undefined") child.material.aoMap = badgeOcclusion(resources);
      finishPistol(child.material);
    }
    const mesh = new THREE.Mesh(geometry, child.material); mesh.castShadow = true; content.add(mesh);
  });
  const bounds = new THREE.Box3().setFromObject(content);
  const size = bounds.getSize(new THREE.Vector3());
  const scale = .58 / Math.max(size.x, size.y, size.z);
  const center = bounds.getCenter(new THREE.Vector3());
  for (const part of content.children) {
    if (part instanceof THREE.Mesh) part.geometry.translate(-center.x, -center.y, -center.z).scale(scale, scale, scale);
  }
  content.add(gripBadge(resources));
  return content;
}
