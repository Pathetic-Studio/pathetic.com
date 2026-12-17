import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { OfficeDestruction } from "./destruction";
import type { OfficeMaterial } from "./office-impact-audio";
import { applyOfficeFinish } from "./office-finish";
import type { Resource } from "./weapons";

import { addDeskLabels, archives, OfficeArchives, type DeskJob } from "./office-files";

const LEGALLY_GLOBAL_NOTE = 7;
const CALL_SHEET = 8;

/** The original cubicle silhouette rebuilt as light, individually breakable panels. */
export function loadOfficeProps(scene: THREE.Scene, physics: OfficeDestruction, resources: Resource[], compact: boolean, jobs: DeskJob[] = []) {
  const files = new OfficeArchives(scene, resources);
  const images = new THREE.LoadingManager();
  const ready = typeof document === "undefined" ? Promise.resolve() : new Promise<void>(resolve => { images.onLoad = resolve; });
  const desk = new THREE.Group(); desk.name = "Office desk"; scene.add(desk);
  const layout = { tableY: 1.424, monitorZ: -2.12, desk };
  const top = new THREE.MeshStandardMaterial({ color: 0xa4a598, roughness: .86 });
  const panel = new THREE.MeshStandardMaterial({ color: 0xc2beaf, roughness: .88 });
  const frame = new THREE.MeshStandardMaterial({ color: 0x85877e, roughness: .55, metalness: .24 });
  const handleProxy = new THREE.MeshBasicMaterial({ visible: false }); handleProxy.name = "Drawer handle collision proxy";
  applyOfficeFinish(top, "laminate"); applyOfficeFinish(panel, "plaster");
  resources.push(top, panel, frame, handleProxy);
  const box = (size: number[], material: THREE.Material) => {
    const geometry = new THREE.BoxGeometry(size[0], size[1], size[2]); resources.push(geometry);
    const mesh = new THREE.Mesh(geometry, material); mesh.castShadow = mesh.receiveShadow = true; return mesh;
  };
  const detail = (parent: THREE.Mesh, size: number[], position: number[], material = frame) => {
    const mesh = box(size, material); mesh.position.set(position[0], position[1], position[2]);
    if (parent.userData.fracturable) mesh.userData.fracturable = parent.userData.fracturable;
    parent.add(mesh); return mesh;
  };
  const register = (mesh: THREE.Mesh, kind: "wood" | "metal", pieces = 2, sound: OfficeMaterial = kind) => {
    desk.add(mesh); mesh.updateWorldMatrix(true, true);
    // Simple panel geometry stays cheap to split and cannot bridge the open
    // centre of the desk with a convex hull of disconnected furniture parts.
    physics.addFracturableMesh(mesh, { kind, sound, pieces, strength: 2, blocksPlayer: true });
    return mesh;
  };
  const desktop = (name: string, x: number, z: number, width: number, depth: number) => {
    const mesh = box([width, .055, depth], top); mesh.name = name;
    mesh.position.set(x, layout.tableY - .0275, z); return register(mesh, "wood", 3);
  };
  // Back worktop and left return follow the reference desk's L silhouette.
  // There are no visible seams until an individual panel is struck.
  for (let i = 0; i < 3; i++) desktop(`Desktop back ${i + 1}`, -2.08 + (i + .5) * 4.18 / 3, -2.13, 4.18 / 3, 1.12);
  for (let i = 0; i < 3; i++) desktop(`Desktop return ${i + 1}`, -1.46, -1.57 + (i + .5) * 3.035 / 3, 1.24, 3.035 / 3);
  const cornerShape = new THREE.Shape(); cornerShape.moveTo(-.84, -1.57); cornerShape.lineTo(.02, -1.57); cornerShape.lineTo(-.84, -.55); cornerShape.closePath();
  const cornerGeometry = new THREE.ExtrudeGeometry(cornerShape, { depth: .055, bevelEnabled: false, steps: 1 });
  cornerGeometry.rotateX(Math.PI / 2); resources.push(cornerGeometry);
  const corner = new THREE.Mesh(cornerGeometry, top); corner.name = "Desktop angled corner"; corner.position.y = layout.tableY; corner.castShadow = corner.receiveShadow = true; register(corner, "wood", 3);

  const partition = (name: string, x: number, z: number, width: number, rotation: number) => {
    const mesh = box([width, 2.18, .105], panel); mesh.name = name; mesh.position.set(x, 1.12, z); mesh.rotation.y = rotation;
    // Rails are children of their own panel, so they disappear with that
    // panel rather than remaining as a disconnected frame over the breach.
    detail(mesh, [width + .025, .035, .15], [0, 1.09, 0]);
    detail(mesh, [width + .025, .17, .15], [0, -1.005, 0]);
    detail(mesh, [.035, 2.18, .15], [-width / 2, 0, 0]);
    detail(mesh, [.035, 2.18, .15], [width / 2, 0, 0]);
    register(mesh, "metal", 2, "partition");
  };
  for (let i = 0; i < 2; i++) {
    partition(`Cubicle back ${i + 1}`, -1.11 + i * 2.22, -2.78, 2.22, 0);
    partition(`Cubicle left ${i + 1}`, -2.18, -1.68 + i * 2.16, 2.16, Math.PI / 2);
    partition(`Cubicle right ${i + 1}`, 2.18, -1.68 + i * 2.16, 2.16, Math.PI / 2);
  }
  // Thin cabinet sides and separate drawer fronts, never one large solid box.
  const cabinetPart = (name: string, size: number[], position: number[], handle = false) => {
    const mesh = box(size, panel); mesh.name = name; mesh.position.set(position[0], position[1], position[2]);
    let handleRoot: THREE.Mesh | undefined;
    if (handle) {
      // Keep the grip and its two mounts together through fracture. The root
      // is a raycast proxy; its three visible boxes remain in the shared batch.
      handleRoot = box([.285, .065, .05], handleProxy); handleRoot.name = `${name} handle`;
      handleRoot.position.set(0, .01, size[2] / 2 + .0145); handleRoot.castShadow = false;
      detail(handleRoot, [.28, .035, .035], [0, .015, .0075]);
      detail(handleRoot, [.035, .065, .045], [-.125, 0, -.0025]);
      detail(handleRoot, [.035, .065, .045], [.125, 0, -.0025]);
      mesh.add(handleRoot);
    }
    register(mesh, "metal", 2);
    if (handleRoot) physics.addRigidAttachment(handleRoot);
  };
  cabinetPart("Drawer pedestal left", [.045, 1.18, .75], [1.24, .73, -1.91]);
  cabinetPart("Drawer pedestal right", [.045, 1.18, .75], [2.075, .73, -1.91]);
  cabinetPart("Drawer pedestal back", [.88, 1.18, .045], [1.6575, .73, -2.285]);
  cabinetPart("Drawer pedestal bottom", [.88, .045, .75], [1.6575, .14, -1.91]);
  cabinetPart("Drawer pedestal top", [.88, .045, .795], [1.6575, 1.3375, -1.91]);
  cabinetPart("Upper drawer", [.805, .35, .045], [1.6575, 1.135, -1.515], true);
  cabinetPart("Lower drawer", [.805, .735, .045], [1.6575, .585, -1.515], true);
  // The small rear socket is decorative and belongs to its own partition.
  const rear = desk.children.find(child => child.name === "Cubicle back 2") as THREE.Mesh;
  const socket = detail(rear, [.22, .11, .015], [-.87, -.96, .061], panel);
  detail(socket, [.016, .035, .009], [-.045, 0, .012]); detail(socket, [.016, .035, .009], [.045, 0, .012]);
  const part = (name: string) => desk.children.find(child => child.name === name) as THREE.Mesh;
  const point = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const join = (support: string, dependent: string, from: number[], to: number[]) => physics.connectSupports(part(support), part(dependent), point(from[0], from[1], from[2]), point(to[0], to[1], to[2]));
  // Each cubicle has real floor attachment points. Upper fragments only remain
  // fixed while material still connects them to one of these feet.
  for (const mesh of desk.children) if (mesh instanceof THREE.Mesh && mesh.name.startsWith("Cubicle")) {
    const width = mesh.geometry.boundingBox ? mesh.geometry.boundingBox.max.x - mesh.geometry.boundingBox.min.x : 2.16;
    for (const x of [-width * .38, width * .38]) physics.anchorMesh(mesh, mesh.localToWorld(point(x, -1.075, 0)));
  }
  const bottom = part("Drawer pedestal bottom");
  for (const x of [-.31, .31]) for (const z of [-.26, .26]) physics.anchorMesh(bottom, bottom.localToWorld(point(x, -.018, z)));
  // Countertops are supported at their frame brackets, independently of their
  // neighbours. Losing the right pedestal cannot leave drawers hanging from it.
  for (let i = 0; i < 3; i++) {
    const x = -2.08 + (i + .5) * 4.18 / 3;
    join(`Cubicle back ${x < 0 ? 1 : 2}`, `Desktop back ${i + 1}`, [x, 1.39, -2.78], [x, 1.395, -2.68]);
    const z = -1.57 + (i + .5) * 3.035 / 3;
    join(`Cubicle left ${z < -.6 ? 1 : 2}`, `Desktop return ${i + 1}`, [-2.18, 1.39, z], [-2.07, 1.395, z]);
  }
  for (const [name, x, z] of [["left", 1.24, -1.91], ["right", 2.075, -1.91], ["back", 1.6575, -2.285]] as const) {
    join("Drawer pedestal bottom", `Drawer pedestal ${name}`, [x, .14, z], [x, .17, z]);
  }
  for (const [name, y] of [["Upper drawer", 1.135], ["Lower drawer", .585]] as const) {
    join("Drawer pedestal left", name, [1.24, y, -1.55], [1.27, y, -1.515]);
    join("Drawer pedestal right", name, [2.075, y, -1.55], [2.04, y, -1.515]);
  }
  join("Drawer pedestal left", "Desktop back 3", [1.24, 1.3, -1.91], [1.24, 1.395, -1.91]);
  join("Drawer pedestal right", "Desktop back 3", [2.075, 1.3, -1.91], [2.075, 1.395, -1.91]);
  join("Drawer pedestal left", "Drawer pedestal top", [1.24, 1.315, -1.91], [1.24, 1.319, -1.91]);
  join("Drawer pedestal right", "Drawer pedestal top", [2.075, 1.315, -1.91], [2.075, 1.319, -1.91]);
  join("Drawer pedestal back", "Drawer pedestal top", [1.6575, 1.315, -2.285], [1.6575, 1.319, -2.285]);
  join("Desktop back 2", "Desktop angled corner", [-.4, 1.395, -1.58], [-.4, 1.395, -1.565]);
  join("Desktop return 1", "Desktop angled corner", [-.85, 1.395, -1.1], [-.83, 1.395, -1.1]);
  // Rails, handles and socket details all share one metal material and box
  // shape. Keep their original meshes as independent fracture/raycast proxies,
  // but draw the exact same geometry and shadows in one instanced submission.
  type BatchedDetail = { tile?: number; mesh: THREE.Mesh; size: THREE.Vector3; lastMatrix: THREE.Matrix4; slot: number; color?: THREE.Color };
  const decorationProxies: BatchedDetail[] = [], officeProxies: BatchedDetail[] = [], roundProxies: BatchedDetail[] = [];
  desk.traverse(object => {
    if (object instanceof THREE.Mesh && object.geometry instanceof THREE.BoxGeometry && object.material === frame) {
      const { width, height, depth } = object.geometry.parameters;
      object.userData.impactMaterial = "metal";
      decorationProxies.push({ mesh: object, size: new THREE.Vector3(width, height, depth), lastMatrix: new THREE.Matrix4(), slot: -1 });
    }
  });
  const panels: BatchedDetail[] = [], tops: BatchedDetail[] = [], prints: BatchedDetail[] = [];
  desk.traverse(mesh => {
    if (!(mesh instanceof THREE.Mesh) || !(mesh.geometry instanceof THREE.BoxGeometry) || (mesh.material !== top && mesh.material !== panel)) return;
    const { width, height, depth } = mesh.geometry.parameters;
    (mesh.material === top ? tops : panels).push({ mesh, size: new THREE.Vector3(width, height, depth), lastMatrix: new THREE.Matrix4(), slot: -1 });
  });
  const proxyMaterial = new THREE.MeshBasicMaterial({ visible: false }); proxyMaterial.name = "Office detail collision proxy";
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const unitDisc = new THREE.CylinderGeometry(.5, .5, 1, 12); unitDisc.rotateX(Math.PI / 2);
  const objectProxy = new THREE.MeshBasicMaterial({ visible: false }); objectProxy.name = "Office object collision proxy";
  const objectMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .88, metalness: .02, envMapIntensity: .1 });
  resources.push(proxyMaterial, unitBox, unitDisc, objectProxy, objectMaterial);
  for (const { mesh } of decorationProxies) { mesh.material = proxyMaterial; mesh.castShadow = false; }

  const panelProxy = new THREE.MeshBasicMaterial({ visible: false });
  const printGeometry = new THREE.PlaneGeometry(1, 1);
  const printMaterial = new THREE.MeshStandardMaterial({ roughness: .93 });
  loadOfficeMap(printMaterial, "office-print.webp", images, resources, undefined, jobs);
  printMaterial.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 printRect;")
      .replace("#include <uv_vertex>", `#include <uv_vertex>
        vec2 halfTexel = vec2(0.5 / 1024.0);
        vMapUv = printRect.xy + mix(halfTexel, printRect.zw - halfTexel, vMapUv);`);
  };
  resources.push(panelProxy, printGeometry, printMaterial);
  for (const { mesh } of [...panels, ...tops]) { mesh.material = panelProxy; mesh.castShadow = false; }
  const print = (parent: THREE.Object3D, tile: number, width: number, height: number, x: number, y: number, z: number) => {
    const marker = new THREE.Mesh(printGeometry, panelProxy); marker.scale.set(width, height, 1); marker.position.set(x, y, z);
    marker.raycast = () => {}; parent.add(marker);
    prints.push({ mesh: marker, tile, size: new THREE.Vector3(1, 1, 1), lastMatrix: new THREE.Matrix4(), slot: -1 });
    return marker;
  };
  const bit = (parent: THREE.Object3D, size: number[], position: number[], color: number, round = false) => {
    const mesh = new THREE.Mesh(round ? unitDisc : unitBox, objectProxy); mesh.position.set(position[0], position[1], position[2]); mesh.scale.set(size[0], size[1], size[2]);
    if (parent.userData.fracturable) mesh.userData.fracturable = parent.userData.fracturable;
    parent.add(mesh); (round ? roundProxies : officeProxies).push({ mesh, size: new THREE.Vector3(1, 1, 1), lastMatrix: new THREE.Matrix4(), slot: -1, color: new THREE.Color(color) });
    return mesh;
  };
  const officeObject = (name: string, x: number, z: number, half: number[], mass: number, build: (root: THREE.Group) => void, sound: OfficeMaterial = "paper") => {
    const root = new THREE.Group(); root.name = name; root.position.set(x, layout.tableY + half[1] + .004, z); scene.add(root); build(root);
    root.updateWorldMatrix(true, true);
    return { root, body: physics.addProp(root, new THREE.Vector3(half[0], half[1], half[2]), mass, undefined, sound) };
  };
  // Thin covers and exposed paper edges give these objects their real layered
  // construction while each complete stack uses a single sleeping body.
  officeObject("Office paper stack", -1.45, 1.02, [.165, .035, .225], .3, root => {
    const pageHeight = .398, pageWidth = pageHeight * 596 / 842;
    bit(root, [.316, .003, .438], [0, -.031, 0], 0x768374);
    bit(root, [.056, .003, .021], [.09, -.031, -.213], 0x87937e);
    // Canted reams under a fan of individual loose sheets. Vary the stock
    // at the exposed edges without leaving air gaps between the layers.
    let edge = -.0295;
    for (let i = 0; i < 19; i++) {
      const thickness = i < 9 ? .0048 : .00088;
      const sheet = bit(root, [pageWidth, thickness, pageHeight],
        [Math.sin(i*2.3)*.004, edge + thickness/2, Math.cos(i*1.7)*.004 + i*.00045],
        [0xdfdcd3,0xf1eee6,0xd1cfc6,0xebe9e1][i%4]);
      sheet.rotation.y = Math.sin(i*1.4)*.023 + (i-11)*.003;
      edge += thickness;
    }
    const page = new THREE.Group(); page.position.set(.003, .023, -.001); page.rotation.y = -.023; root.add(page);
    page.name = "You're On Mute call sheet";
    bit(page, [pageWidth, .0015, pageHeight], [0, 0, 0], 0xf5f3ee);
    print(page, CALL_SHEET, pageWidth, pageHeight, 0, .001, 0).rotation.x = -Math.PI / 2;
    // A bent-wire paper clip lies across the top right of the cover sheet.
    for (const x of [.101, .117]) bit(page, [.002, .0018, .037], [x, .002, -.158], 0xa6aaa5);
    bit(page, [.018, .0018, .002], [.109, .002, -.176], 0xa6aaa5);
    bit(page, [.012, .0018, .002], [.112, .002, -.140], 0xa6aaa5);
  });

  for (const [index, color] of [0x69776e, 0x74777c, 0x967d70].entries()) {
    const height = [.414, .426, .406][index];
    const x = -1.58 + (index - 1) * .115, z = -2.22 + [0, -.004, .006][index];
    const cover = new THREE.Group(); cover.position.set(0,-height/2,.128);
    const {body} = officeObject(archives[index] + " binder", x, z, [.049, height / 2 + .001, .146], .23, binder => {
      binder.rotation.z = [-.009, .004, -.006][index];
      for (const x of [-.0455, .0455]) bit(binder, [.004, height, .278], [x, 0, 0], color);
      binder.add(cover);
      bit(binder, [.095, height, .013], [0, 0, .134], color);
      bit(binder, [.079, height - .022, .252], [0, 0, -.004], 0xdedccf);
      // Page ends are inset from the covers, visible across the top and back.
      for (let edge = 0; edge < 7; edge++) {
        bit(binder, [.078, .0007, .001], [0, (height - .022) / 2 + .0004, -.111 + edge * .035], 0xb7b9ad);
      }
      for (const x of [-.041, .041]) bit(binder, [.003, height - .008, .002], [x, 0, .1415], 0x555e55);
      bit(binder, [.063, .119, .001], [0, .064, .142], 0x4d554e);
      bit(binder, [.056, .111, .0013], [0, .064, .143], 0xe5dfcb);
      print(binder, index + 1, .054, .103, 0, .064, .1445);
      bit(binder, [.03, .03, .002], [0, -.135, .1425], 0xaeb2a7, true);
      bit(binder, [.021, .021, .001], [0, -.135, .144], 0x292f2a, true);
      bit(binder, [.086, .006, .0015], [0, -height / 2 + .006, .142], 0xb0b4a9);
      for (const detail of [...binder.children]) {
        if (detail.position.z < .13) continue;
        cover.add(detail); detail.position.sub(cover.position);
      }
    });
    files.register(physics,body,cover);
  }
  const phoneArt = new THREE.Group();
  addCrackedIPhone(phoneArt, resources, images);
  const heldPhone = phoneArt.clone(true);
  heldPhone.rotation.set(1.10, -.13, -.09, "YXZ");
  const phone = officeObject("Office desk phone", -1.24, compact ? -.89 : .38, [.118, .016, .227], .22, root => root.add(phoneArt), "metal");
  jobs.forEach(({ title }, i) => {
    const color = [0xd3b482, 0x9bb8ae, 0xb8adce][i % 3];
    const fan = (i - (jobs.length - 1) / 2) / Math.max(1, jobs.length-1);
    officeObject(title + " folder", -1.72 + fan * .028, .43 + fan*.264, [.265, .012, .206], .12, folder => {
      folder.position.y += i * .024; folder.rotation.y = fan * .16;
      bit(folder, [.51, .016, .344], [0, 0, 0], 0xe7e3d8);
      bit(folder, [.528, .003, .36], [0, .009, 0], color);
      bit(folder, [.175, .003, .04], [fan*.326, .009, -.185], color);
      print(folder, CALL_SHEET + 1 + i, .31, .155, -.066, .0115, -.038).rotation.x = -Math.PI / 2;
      print(folder, CALL_SHEET + 1 + i, .144, .051, fan*.326, .0115, -.178).rotation.x = -Math.PI/2;
    });
  });
  const note = (parent: THREE.Mesh, x: number, y: number, color: number, tile?: number) => {
    const paper = new THREE.Group(); paper.position.set(x, y, .056); paper.rotation.z = Math.sin(x * 13 + y) * .075;
    paper.name = tile === 0 ? "Shark doodle Post-it" : tile === LEGALLY_GLOBAL_NOTE ? "Legally Global doodle Post-it" : "Post-it";
    parent.add(paper);
    const width = tile === 0 || tile === LEGALLY_GLOBAL_NOTE ? .33 : .20, height = width * .92;
    bit(paper, [width, height, .0012], [0, 0, 0], color);
    bit(paper, [width, .025, .0012], [0, -height / 2 - .011, .003], color).rotation.x = -.19;
    if (tile !== undefined) print(paper, tile, width * .97, height * .97, 0, 0, .0015);
    else for (let line = 0; line < 3; line++) {
      bit(paper, [.126 - line * .022, .002, .0006], [-line * .008, .036 - line * .022, .001], 0x777b69);
    }
    bit(paper, [.011, .011, .005], [0, height * .43, .004], 0x999e9b, true);
    physics.hang(paper, new THREE.Vector3(width / 2, height / 2 + .012, .004), .025, "paper");
  };
  const rearLeft = part("Cubicle back 1"), rearRight = part("Cubicle back 2");
  note(rearLeft, -.37, .81, 0xe9cf80, 0);
  note(rearLeft, -.61, .51, 0xeddda4); note(rearLeft, .38, .87, 0xcbd3b4);
  note(rearRight, .48, .64, 0xf3d2d4, LEGALLY_GLOBAL_NOTE); note(rearRight, .79, .84, 0xdfd7b0, 6);
  note(part("Cubicle left 1"), .45, .78, 0xe4dca5); note(rearRight, -.42, .8, 0xcad6b8);
  for (const [x, y, width, height, tile] of [[-2.27, 3, .94, .83, 4], [1.76, 2.93, .79, .71, 5]]) {
    const picture = new THREE.Group(); picture.name = tile === 4 ? "Framed Bless This Desk photograph" : "Framed You're on Mute photograph";
    picture.position.set(x, y, -5.88); scene.add(picture);
    bit(picture, [width, height, .042], [0, 0, 0], 0x484237);
    bit(picture, [width - .049, height - .049, .006], [0, 0, .023], 0xf0ebe0);
    print(picture, tile, width - .092, height - .088, 0, 0, .028);
    physics.hangRearWallPicture(picture, new THREE.Vector3(width / 2, height / 2, .028));
  }

  const notice = new THREE.Group();
  notice.name = "Break Free notice";
  notice.position.set(-.38, 3.86, -5.88);
  scene.add(notice);
  const noticeWidth = 1.55, noticeHeight = noticeWidth * 456 / 720;
  bit(notice, [noticeWidth, noticeHeight, .018], [0, 0, 0], 0xb9b8ab);
  const noticeInk = new THREE.MeshStandardMaterial({ roughness: .71 });
  loadOfficeMap(noticeInk, "break-free-notice.svg", images, resources);
  const noticeFace = new THREE.Mesh(new THREE.PlaneGeometry(noticeWidth, noticeHeight), noticeInk);
  noticeFace.position.z = .010;
  noticeFace.receiveShadow = true;
  notice.add(noticeFace);
  resources.push(noticeInk, noticeFace.geometry);
  physics.hangRearWallPicture(notice, new THREE.Vector3(noticeWidth / 2, noticeHeight / 2, .011));

  const batch = (name: string, material: THREE.Material, entries: BatchedDetail[], geometry = unitBox as THREE.BufferGeometry) => {
    const printRects = geometry === printGeometry ? new THREE.InstancedBufferAttribute(new Float32Array(entries.length * 4), 4) : null;
    if (printRects) geometry.setAttribute("printRect", printRects);
    const mesh = new THREE.InstancedMesh(geometry, material, entries.length);
    mesh.name = name; mesh.castShadow = mesh.receiveShadow = true;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false;
    resources.push(mesh); scene.add(mesh);
    const instanceMatrix = new THREE.Matrix4();
    return () => {
      let count = 0, changed = false, colorsChanged = false;
      for (const entry of entries) {
        let ancestor: THREE.Object3D | null = entry.mesh, shown = true;
        while (ancestor && ancestor !== scene) {
          if (!ancestor.visible) { shown = false; break; }
          ancestor = ancestor.parent;
        }
        // Removed debris retains its children for reset, but stops rendering.
        if (!shown || ancestor !== scene) { entry.slot = -1; continue; }
        entry.mesh.updateWorldMatrix(true, false);
        instanceMatrix.copy(entry.mesh.matrixWorld).scale(entry.size);
        if (entry.slot !== count || !entry.lastMatrix.equals(instanceMatrix)) {
          mesh.setMatrixAt(count, instanceMatrix); entry.lastMatrix.copy(instanceMatrix); changed = true;
        }
        if (printRects && entry.tile !== undefined && entry.slot !== count) {
          const tile = entry.tile, height = Math.max(1024,256*(jobs.length+1));
          const region = (x:number,y:number,w:number,h:number) =>
            printRects.setXYZW(count,x/1536,1-(y+h)/height,w/1536,h/height);
          if (tile === CALL_SHEET) region(512,0,512,1024);
          else if (tile > CALL_SHEET) region(1024,(tile-CALL_SHEET)*256,512,256);
          else if (tile >= 1 && tile <= 3) region(1024+(tile-1)*160,0,160,256);
          else region(tile%2*256,Math.floor(tile/2)*256,256,256);
          printRects.needsUpdate = true;
        }
        if (entry.color && entry.slot !== count) { mesh.setColorAt(count, entry.color); colorsChanged = true; }
        entry.slot = count++;
      }
      mesh.count = count; mesh.visible = count > 0;
      if (changed) mesh.instanceMatrix.needsUpdate = true;
      if (colorsChanged && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };
  };
  const updateMetal = batch("Office metal details", frame, decorationProxies);
  const updateObjects = batch("Office small objects", objectMaterial, officeProxies);
  const updateRoundDetails = batch("Office round details", objectMaterial, roundProxies, unitDisc);
  const updatePanels = batch("Cubicle and cabinet panels", panel, panels);
  const updateTops = batch("Desk worktops", top, tops);
  const updatePrint = batch("Office project prints", printMaterial, prints, printGeometry);
  let lastDamage = -1, wasMoving = true;
  const updateDecorations = (moving = true) => {
    if (moving || wasMoving || lastDamage !== physics.broken) {
      updateMetal(); updateObjects(); updateRoundDetails(); updatePanels(); updateTops(); updatePrint();
    }
    wasMoving = moving; lastDamage = physics.broken;
  };
  updateDecorations();
  return { ready, layout, files, updateDecorations, phone: { ...phone, held: heldPhone } };
}

function loadOfficeMap(material: THREE.MeshStandardMaterial | THREE.MeshBasicMaterial, filename: string,
  manager: THREE.LoadingManager, resources: Resource[], base = [0xe8, 0xe5, 0xd8], jobs?: DeskJob[]) {
  // The first frame can reach the GPU before the image arrives. Its 1px
  // allocation cannot be resized, so swap maps while keeping the shader warm.
  const placeholder = new THREE.DataTexture(new Uint8Array([...base, 255]), 1, 1);
  placeholder.colorSpace = THREE.SRGBColorSpace;
  placeholder.needsUpdate = true;
  material.map = placeholder;
  resources.push(placeholder);
  if (typeof document === "undefined") return;
  const texture = new THREE.TextureLoader(manager).load("/images/jobs-breakout/" + filename, loaded => {
    if (jobs) {
      material.map = addDeskLabels(loaded, jobs);
      resources.push(material.map); loaded.dispose();
    } else material.map = loaded;
    placeholder.dispose();
  });
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  resources.push(texture);
}

/** The Network phone's already-composited display needs a single texture lookup. */
function addCrackedIPhone(root: THREE.Group, resources: Resource[], images: THREE.LoadingManager) {
  const frame = new THREE.MeshStandardMaterial({ color: 0x26272b, metalness: .64, roughness: .31 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x111318, metalness: .19, roughness: .21 });
  const display = new THREE.MeshBasicMaterial({ toneMapped: false });
  loadOfficeMap(display, "network-cracked-screen.webp", images, resources, [0x24, 0x24, 0x2b]);
  resources.push(frame, glass, display);
  const outline = (width: number, height: number, radius: number) => {
    const shape = new THREE.Shape(), w = width / 2, h = height / 2;
    shape.moveTo(-w + radius, -h); shape.lineTo(w - radius, -h); shape.absarc(w - radius, -h + radius, radius, -Math.PI / 2, 0, false);
    shape.lineTo(w, h - radius); shape.absarc(w - radius, h - radius, radius, 0, Math.PI / 2, false);
    shape.lineTo(-w + radius, h); shape.absarc(-w + radius, h - radius, radius, Math.PI / 2, Math.PI, false);
    shape.lineTo(-w, -h + radius); shape.absarc(-w + radius, -h + radius, radius, Math.PI, Math.PI * 1.5, false);
    return shape;
  };
  const plane = (width: number, height: number, radius: number, y: number) => {
    const geometry = new THREE.ShapeGeometry(outline(width, height, radius), 4);
    const points = geometry.getAttribute("position"), uv = geometry.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) uv.setXY(i, points.getX(i) / width + .5, points.getY(i) / height + .5);
    return geometry.rotateX(-Math.PI / 2).translate(0, y, 0);
  };
  const slab = (w: number, h: number, r: number, depth: number, y: number) => new THREE.ExtrudeGeometry(outline(w,h,r),
    { depth, bevelEnabled: false, curveSegments: 4 }).rotateX(-Math.PI / 2).translate(0, y, 0);
  const metal: THREE.BufferGeometry[] = [slab(.226,.447,.027,.014,-.007),
    slab(.086,.089,.017,.005,-.012).translate(.059,0,-.161)];
  for (const [x,z,length] of [[-.113,-.067,.042],[-.113,-.014,.042],[.113,-.038,.059]]) {
    metal.push(new THREE.BoxGeometry(.004,.004,length).translate(x,0,z));
  }
  const dark: THREE.BufferGeometry[] = [plane(.223,.443,.027,.0076)];
  for (const [x,z] of [[.04,-.141],[.079,-.159],[.042,-.18]]) {
    metal.push(new THREE.CylinderGeometry(.016,.016,.004,12).translate(x,-.013,z));
    dark.push(new THREE.CylinderGeometry(.012,.013,.0016,12).translate(x,-.015,z));
  }
  const mesh = (geo: THREE.BufferGeometry, material: THREE.Material, name: string) => {
    const item = new THREE.Mesh(geo, material); item.name = name; root.add(item); resources.push(geo); return item;
  };
  const merge = (parts: THREE.BufferGeometry[]) => {
    const expanded = parts.map(g => g.index ? g.toNonIndexed() : g), combined = mergeGeometries(expanded)!;
    new Set([...parts,...expanded]).forEach(g => g.dispose()); return combined;
  };
  mesh(merge(metal), frame, "iPhone aluminium rail").castShadow = true;
  mesh(merge(dark), glass, "iPhone bezel and cameras");
  mesh(plane(.208,.426,.023,.0081), display, "Cracked Network screen");
}
