import * as THREE from "three";
import { gsap } from "gsap";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { JobsSceneJob } from "../jobs-office-scene";
import { boardSurfaceTexture, noticeboardSign, postingGroupLabel, postingTexture } from "./noticeboard-art";
import { NoticeboardPins } from "./noticeboard-pins";
import { allPostings, filterPostings, postingDesign, postingSource, postingSources, type JobSource, type PostingFilters } from "./noticeboard-postings";
import type { Resource } from "./weapons";

const WIDE = { width: 4.16, height: 1.96 };
const VERTICAL = { width: 1.87, height: 3.04 };
const POSTING_Z = .015;
type Paper = THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
type PaperPose = { position: THREE.Vector3; scale: THREE.Vector3; opacity: number; visible: boolean };

// Measure the rotated prints before fitting a group to its part of the cork.
function layoutPrints(jobs: JobsSceneJob[], columns: number) {
  const gutter = .10;
  const prints = jobs.map(job => {
    const design = postingDesign(job), c = Math.abs(Math.cos(design.angle)), s = Math.abs(Math.sin(design.angle));
    return { job, design, width: design.width * c + design.height * s, height: design.height * c + design.width * s, x: 0, y: 0 };
  });
  let width = 0, height = 0;
  for (let i = 0; i < prints.length; i += columns) {
    const row = prints.slice(i, i + columns);
    const rowWidth = row.reduce((sum, p) => sum + p.width, 0) + (row.length - 1) * gutter;
    const top = Math.max(...row.map(p => p.design.offsetY + p.height / 2));
    const bottom = Math.min(...row.map(p => p.design.offsetY - p.height / 2));
    const stagger = columns === 1 && prints.length > 1 ? (i % 2 ? .07 : -.07) : 0;
    let left = -rowWidth / 2 + stagger;
    if (i) height += gutter;
    for (const print of row) {
      print.x = left + print.width / 2;
      print.y = -height - top + print.design.offsetY;
      left += print.width + gutter;
    }
    width = Math.max(width, rowWidth + 2 * Math.abs(stagger));
    height += top - bottom;
  }
  return { prints, width, height };
}

/** Timber posts, a painted weather cap and the rebates around the cork, in one draw. */
function frameGeometry(width: number, height: number) {
  const parts: THREE.BufferGeometry[] = [];
  function box(w: number, h: number, d: number, x: number, y: number, z: number, color: number, tilt = 0) {
    const g = new THREE.BoxGeometry(w, h, d);
    const pos = g.getAttribute("position"), normals = g.getAttribute("normal"), uv = g.getAttribute("uv");
    const upright = h > w;
    // The photographed fibres run along V. Saw each rail along its length and
    // keep the grain at the same physical scale on the front, edges and posts.
    for (let i = 0; i < pos.count; i++) {
      const along = upright ? pos.getY(i) : pos.getX(i);
      const across = upright ? pos.getX(i) : pos.getY(i);
      const side = upright ? normals.getX(i) : normals.getY(i);
      const end = upright ? normals.getY(i) : normals.getX(i);
      const u = Math.abs(side) > .5 ? pos.getZ(i) : across;
      const v = Math.abs(end) > .5 ? pos.getZ(i) : along;
      uv.setXY(i, u / .42 + parts.length * .27, v / 1.4 + parts.length * .17);
    }
    g.rotateX(tilt); g.translate(x, y, z);
    const c = new THREE.Color(color), colors = new Float32Array(g.getAttribute("position").count * 3);
    for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3)); parts.push(g);
  }
  box(width + .14, height + .16, .16, 0, 0, -.086, 0xa58c6f);
  for (const side of [-1, 1]) {
    const post = side * (width / 2 - .13);
    const top = height / 2 + .375;
    box(.17, top + 2.535, .19, post, (top - 2.535) / 2, -.25, 0xa38b70);
    const trim = height / 2 + .07;
    box(.13, trim + 2.39, .014, post, (trim - 2.39) / 2, -.148, 0xb39c7f);
    box(.095, height + .15, .09, side * (width / 2 + .044), 0, .005, 0xcbab87);
    box(.023, height, .03, side * (width / 2 - .005), 0, .025, 0x755b43);
  }
  for (const side of [-1, 1]) box(width + .18, .085, .105, 0, side * (height / 2 + .042), .005, 0xc6a581);
  box(width + .18, .42, .16, 0, height / 2 + .26, -.055, 0x151515);
  box(width + .38, .08, .56, 0, height / 2 + .53, -.07, 0x202020, .075);
  box(width + .40, .057, .045, 0, height / 2 + .485, .20, 0x191919);
  box(width + .25, .045, .22, 0, -height / 2 - .095, .005, 0xa18768);
  const merged = mergeGeometries(parts)!;
  parts.forEach(g => g.dispose());
  return merged;
}

function corkGeometry(width: number, height: number) {
  // The first and last strips sit in the recess behind the lip of the frame.
  const g = new THREE.PlaneGeometry(width, height, 3, 3);
  const positions = g.getAttribute("position"), uv = g.getAttribute("uv");
  const xs = [-width / 2, -width / 2 + .028, width / 2 - .028, width / 2];
  const ys = [height / 2, height / 2 - .045, -height / 2 + .022, -height / 2];
  const colors = new Float32Array(positions.count * 3);
  for (let i = 0; i < positions.count; i++) {
    const col = i % 4, row = Math.floor(i / 4);
    const x = xs[col], y = ys[row];
    positions.setXY(i, x, y);
    uv.setXY(i, (x + width / 2) / .93, (y + height / 2) / 1.24);
    const sideShade = col === 0 || col === 3 ? .75 : 1;
    const lipShade = row === 0 ? .55 : row === 3 ? .82 : 1;
    colors.fill(sideShade * lipShade, i * 3, i * 3 + 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return g;
}

export class FieldNoticeboard {
  readonly root = new THREE.Group();
  readonly center: THREE.Vector3;
  readonly pan = new THREE.Vector2();
  blend = 0;
  private target = new THREE.Vector2();
  private limits = new THREE.Vector2();
  private extents = new THREE.Vector2();
  private largest = new THREE.Vector2();
  private hitBounds: THREE.Box3;
  private papers = new Map<JobsSceneJob, Paper>();
  private headings = new Map<JobSource, Paper>();
  private group = new THREE.Group();
  private pins: NoticeboardPins;
  private inkObserver?: MutationObserver;
  private filterMotion?: gsap.core.Timeline;
  private structures: [THREE.Group, THREE.Group];
  private readerX = NaN;
  private readerY = NaN;
  private vertical = false;
  private corkWidth = WIDE.width;
  private corkHeight = WIDE.height;
  private readingY = 0;
  private filtered: JobsSceneJob[] = [];
  private layer: HTMLElement | null = null;
  private birdInFront = false;
  private point = new THREE.Vector3();
  private height = 1;
  private bottomInset = 0;
  private aspect = 1;
  private aperture = 1;
  private depth = 1;
  private readHeight = 1;
  private fieldScale = 1;

  constructor(private jobs: JobsSceneJob[], private terrain: (x: number, z: number) => number,
    private fieldZ: number, private arrivalZ: number, resources: Resource[]) {
    this.root.name = "Field noticeboard";
    this.center = new THREE.Vector3(0, this.terrain(0, fieldZ) + 2.13, fieldZ);
    this.root.position.copy(this.center);
    const font = getComputedStyle(document.body).getPropertyValue("--font-sans").trim() || '"Arial Narrow", Arial, sans-serif';
    const cork = boardSurfaceTexture("cork"), grain = boardSurfaceTexture("timber");
    const sheet = new THREE.PlaneGeometry(1, 1);
    const timber = new THREE.MeshStandardMaterial({ map: grain, vertexColors: true, roughness: .91 });
    const corkFace = new THREE.MeshStandardMaterial({ map: cork, vertexColors: true, roughness: 1 });
    const build = ({ width, height }: typeof WIDE) => {
      const structure = new THREE.Group();
      const frame = new THREE.Mesh(frameGeometry(width, height), timber);
      frame.castShadow = frame.receiveShadow = true;
      const face = new THREE.Mesh(corkGeometry(width, height), corkFace);
      face.receiveShadow = true;
      const sign = noticeboardSign(width + .07);
      const plaque = new THREE.Mesh(sheet, new THREE.MeshBasicMaterial({ map: sign, toneMapped: false, transparent: true, depthWrite: false }));
      plaque.position.set(0, height / 2 + .26, .03); plaque.scale.set(width + .07, .39, 1);
      structure.add(frame, face, plaque); resources.push(frame.geometry, face.geometry, plaque.material, sign);
      return structure;
    };
    this.structures = [build(WIDE), build(VERTICAL)];
    this.structures[1].visible = false;
    this.pins = new NoticeboardPins(() => this.syncInk());
    resources.push(timber, corkFace, grain, cork, sheet, this.pins);
    this.hitBounds = new THREE.Box3();
    this.root.add(...this.structures, this.group, this.pins.group);
    for (const { value, label } of postingSources) {
      const map = postingGroupLabel(font, value, label);
      const ink = new THREE.MeshBasicMaterial({ map, toneMapped: false, transparent: true, depthWrite: false });
      const heading = new THREE.Mesh(sheet, ink);
      heading.name = label; heading.visible = false;
      this.headings.set(value, heading); this.root.add(heading); resources.push(map, ink);
    }
    for (const job of jobs) {
      const map = postingTexture(job, postingDesign(job), font);
      const ink = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false });
      const paper = new THREE.Mesh(sheet, ink);
      this.papers.set(job, paper); this.group.add(paper); resources.push(map, ink);
    }
    this.setFilter(null);
    resources.push({ dispose: () => { this.filterMotion?.kill(); this.inkObserver?.disconnect(); } });
    this.root.updateMatrixWorld(true);
  }

  resize(width: number, height: number, fov: number, touch = false, bottomInset = 0) {
    this.filterMotion?.progress(1);
    const first = this.height === 1;
    this.height = height; this.aspect = width / height;
    this.bottomInset = bottomInset;
    // Phones keep the upright board when turned sideways. Portrait windows
    // and tablets use it too, including nearly square split-screen views.
    const vertical = height >= width || width < 768 || (touch && height < 600);
    const changed = vertical !== this.vertical;
    this.vertical = vertical;
    const format = vertical ? VERTICAL : WIDE;
    this.corkWidth = format.width; this.corkHeight = format.height;
    this.structures[0].visible = !vertical; this.structures[1].visible = vertical;
    this.aperture = 2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2);
    const z = Math.min(this.fieldZ, this.arrivalZ - (this.corkWidth + .4) / (this.aperture * this.aspect * .9));
    this.center.set(0, this.terrain(0, z) + 2.13, z);
    this.root.position.copy(this.center); this.root.updateMatrixWorld(true);
    this.hitBounds.min.set(-this.corkWidth / 2 - .1, -this.corkHeight / 2 - .1, -.18).add(this.center);
    this.hitBounds.max.set(this.corkWidth / 2 + .1, this.corkHeight / 2 + .55, .22).add(this.center);
    if (changed || first) this.arrange();
    else {
      const range = this.limits.y, pan = this.pan.y, target = this.target.y;
      this.framePostings();
      if (vertical && range > 0) {
        // Keep the same place when mobile browser chrome changes the visible height.
        this.pan.y = pan / range * this.limits.y;
        this.target.y = target / range * this.limits.y;
      }
    }
    this.syncReader();
  }

  cameraPosition(out: THREE.Vector3) {
    out.copy(this.center); out.x += this.pan.x; out.y += this.readingY - this.pan.y; out.z += this.depth + POSTING_Z;
    return out;
  }

  get fillsLens() {
    const halfHeight = (this.depth + POSTING_Z) * this.aperture / 2;
    return Math.abs(this.readingY - this.pan.y) + halfHeight < this.corkHeight / 2 && Math.abs(this.pan.x) + halfHeight * this.aspect < this.corkWidth / 2;
  }

  distanceTo(ray: THREE.Raycaster) {
    return ray.ray.intersectBox(this.hitBounds, this.point) ? ray.ray.origin.distanceTo(this.point) : Infinity;
  }

  constrainWalk(next: THREE.Vector3, from: THREE.Vector3) {
    const half = this.corkWidth / 2 + .25, depth = .4;
    if (Math.abs(next.x - this.center.x) >= half || Math.abs(next.z - this.center.z) >= depth) return;
    if (Math.abs(from.z - this.center.z) >= depth) next.z = this.center.z + Math.sign(from.z - this.center.z) * depth;
    else next.x = this.center.x + (from.x >= this.center.x ? half : -half);
  }

  // Someone can walk around to the back of the board. Go round the nearest
  // post rather than taking the reading camera straight through the timber.
  pathAroundBoard(from: THREE.Vector3, to: THREE.Vector3) {
    const a = from.z - this.center.z, b = to.z - this.center.z;
    if (a * b >= 0) return;
    const crossX = THREE.MathUtils.lerp(from.x, to.x, a / (a - b)) - this.center.x;
    if (Math.abs(crossX) > this.corkWidth / 2 + .4) return;
    const x = this.center.x + (crossX < 0 ? -1 : 1) * (this.corkWidth / 2 + .85);
    return new THREE.CatmullRomCurve3([from.clone(),
      new THREE.Vector3(x, this.center.y, this.center.z + Math.sign(a) * .85),
      new THREE.Vector3(x, this.center.y, this.center.z + Math.sign(b) * .85), to.clone()], false, "centripetal");
  }

  setFilter(team: string | null, filters?: Pick<PostingFilters, "source" | "query">, animate = false) {
    const { source, query } = filters ?? allPostings;
    const matches = filterPostings(this.jobs, { team, source, query });
    if (filters && matches.length === this.filtered.length && matches.every((job, i) => job === this.filtered[i])) return;
    this.filterMotion?.kill();
    this.filterMotion = undefined;
    this.layer?.parentElement?.removeAttribute("data-filtering");
    const previous = new Map<Paper, PaperPose>();
    const view = { height: this.readHeight, y: this.readingY, panX: this.pan.x, panY: this.pan.y };
    for (const p of [...this.papers.values(), ...this.headings.values()]) {
      if (animate && this.layer) previous.set(p, { position: p.position.clone(), scale: p.scale.clone(), opacity: p.material.opacity, visible: p.visible });
      p.material.opacity = 1;
    }
    this.filtered = matches;
    const included = new Set(this.filtered);
    for (const [job, paper] of this.papers) paper.visible = included.has(job);
    this.arrange();
    if (previous.size) this.transitionFilter(previous, view);
    else this.syncReader();
  }

  private transitionFilter(previous: Map<Paper, PaperPose>, view: { height: number; y: number; panX: number; panY: number }) {
    const region = this.layer?.parentElement;
    region?.setAttribute("data-filtering", "");
    const motion = gsap.timeline({ paused: true,
      onUpdate: () => this.syncReader(true),
      onComplete: () => { this.filterMotion = undefined; region?.removeAttribute("data-filtering"); this.syncReader(); },
    });
    const applyView = () => {
      this.readHeight = view.height; this.depth = view.height / this.aperture; this.readingY = view.y;
      this.pan.set(view.panX, view.panY);
    };
    motion.to(view, { height: this.readHeight, y: this.readingY, panX: this.pan.x, panY: this.pan.y,
      duration: .4, ease: "power2.inOut", onUpdate: applyView }, 0);
    applyView();

    let entering = 0;
    for (const p of this.papers.values()) {
      const was = previous.get(p)!;
      if (!was.visible && !p.visible) continue;
      const included = p.visible, size = p.scale.clone(), dest = p.position.clone();
      p.visible = true; p.material.opacity = was.visible ? was.opacity : 0;
      if (!included) {
        motion.to(p.scale, { x: was.scale.x * .55, y: was.scale.y * .55, duration: .16, ease: "power2.in" }, 0)
          .to(p.material, { opacity: 0, duration: .15, onComplete: () => { p.visible = false; } }, 0);
        continue;
      }
      const at = was.visible ? 0 : .075 + .022 * Math.min(entering++, 6);
      if (was.visible) {
        p.position.copy(was.position); p.scale.copy(was.scale);
        motion.to(p.position, { x: dest.x, y: dest.y, duration: .38, ease: "power2.inOut" }, 0)
          .to(p.scale, { x: was.scale.x * .94, y: was.scale.y * .94, duration: .095, ease: "sine.out" }, 0);
      } else p.scale.multiplyScalar(.46);
      motion.to(p.scale, { x: size.x, y: size.y, duration: .34, ease: "back.out(1.45)" }, was.visible ? .095 : at)
        .to(p.material, { opacity: 1, duration: .14 }, at);
    }
    for (const heading of this.headings.values()) {
      const was = previous.get(heading)!, included = heading.visible;
      if (!was.visible && !included) continue;
      const dest = heading.position.clone();
      const moving = included && was.visible && !dest.equals(was.position);
      heading.visible = true; heading.material.opacity = was.visible ? was.opacity : 0;
      if (moving || !included) {
        heading.position.copy(was.position);
        motion.to(heading.material, { opacity: 0, duration: .085, ease: "none",
          onComplete: () => { heading.visible = included; heading.position.copy(dest); } }, 0);
      }
      if (included) motion.to(heading.material, { opacity: 1, duration: .115, ease: "none" }, moving ? .085 : 0);
    }
    this.filterMotion = motion;
    this.syncInk();
    this.syncReader(true);
    motion.play();
  }

  private arrange() {
    const sources = postingSources.map(({ value }) => ({
      source: value, jobs: this.filtered.filter(job => postingSource(job) === value),
    })).filter(group => group.jobs.length);
    const columns = this.vertical ? 1 : sources.length === 2 ? 2 : 3;
    const groups = sources.map(({ source, jobs }) => ({ source, ...layoutPrints(jobs, columns) }));
    const innerWidth = this.corkWidth - .24, innerHeight = this.corkHeight - .22;
    const labelHeight = this.vertical ? .15 : .17, labelWidth = labelHeight * 5;
    const labelSpace = labelHeight + .07, groupGap = .16;
    const count = groups.length, gaps = Math.max(0, count - 1) * groupGap;
    const laneWidth = this.vertical ? innerWidth : (innerWidth - gaps) / Math.max(1, count);
    const naturalHeight = this.vertical ? groups.reduce((sum, g) => sum + g.height, 0) : Math.max(0, ...groups.map(g => g.height));
    const availableHeight = innerHeight - (this.vertical ? count * labelSpace + gaps : labelSpace);
    this.fieldScale = Math.min(1, laneWidth / (Math.max(0, ...groups.map(g => g.width)) || 1), availableHeight / (naturalHeight || 1));
    const scale = this.fieldScale;
    let top = this.vertical ? (naturalHeight * scale + count * labelSpace + gaps) / 2 : innerHeight / 2;
    this.largest.set(0, 0); this.extents.set(0, 0);
    for (const heading of this.headings.values()) heading.visible = false;
    for (const [index, group] of groups.entries()) {
      const x = this.vertical ? 0 : -innerWidth / 2 + laneWidth / 2 + index * (laneWidth + groupGap);
      const heading = this.headings.get(group.source)!;
      heading.visible = true; heading.scale.set(labelWidth, labelHeight, 1);
      heading.position.set(x, top - labelHeight / 2, POSTING_Z);
      this.extents.x = Math.max(this.extents.x, 2 * Math.abs(x) + labelWidth);
      this.extents.y = Math.max(this.extents.y, 2 * Math.abs(heading.position.y) + labelHeight);
      const padding = this.vertical ? 0 : (availableHeight - group.height * scale) / 2;
      const printsTop = top - labelSpace - padding;
      for (const print of group.prints) {
        const p = this.papers.get(print.job)!;
        p.position.set(x + print.x * scale, printsTop + print.y * scale, POSTING_Z);
        p.scale.set(print.design.width * scale, print.design.height * scale, 1); p.rotation.z = print.design.angle;
        const w = print.width * scale, h = print.height * scale;
        this.largest.x = Math.max(this.largest.x, w); this.largest.y = Math.max(this.largest.y, h);
        this.extents.x = Math.max(this.extents.x, 2 * Math.abs(p.position.x) + w);
        this.extents.y = Math.max(this.extents.y, 2 * Math.abs(p.position.y) + h);
      }
      if (this.vertical) top = printsTop - group.height * scale - groupGap;
    }
    this.group.updateWorldMatrix(true, true);
    this.framePostings();
    this.pan.set(0, 0); this.target.set(0, 0);
    if (this.filtered.length) this.centerJob(this.filtered[0], true);
    if (this.showPortraitSign) this.pan.y = this.target.y = -this.limits.y;
  }

  // The full marquee and board fit together while the prints stay legible.
  private get overview() { return this.filtered.length <= 3 || this.fieldScale >= .5; }
  private get showPortraitSign() { return this.vertical && this.filtered.length > 1 && this.overview; }

  private framePostings() {
    const wide = !this.vertical && this.height * this.aspect >= 760 && this.aspect >= 1.1;
    const postingWidth = wide ? Math.min(this.extents.x, 3.85 * this.fieldScale) / .92 : this.largest.x / .83;
    const viewingWidth = this.showPortraitSign ? Math.max(postingWidth, this.corkWidth - .10) : postingWidth;
    this.readHeight = Math.max(this.largest.y / .72, viewingWidth / this.aspect, 1.3 * this.fieldScale);
    this.readingY = 0;
    if (wide && this.overview) {
      // Frame the complete marquee below the navigation, including its roof.
      const safeTop = Math.min(.22, 86 / this.height);
      const safeBottom = Math.max(Math.min(.13, 44 / this.height), this.bottomInset / this.height);
      this.readHeight = Math.max((this.corkWidth + .4) / (this.aspect * .92), 2.65 / (1 - safeTop - safeBottom));
      this.readingY = 1.56 - (.5 - safeTop) * this.readHeight;
    }
    this.depth = this.readHeight / this.aperture;
    const extra = .17 * this.fieldScale;
    // Leave room for the fixed navigation and field controls at both ends.
    const endMargin = Math.max(extra, Math.min(92, this.height * .18) * this.readHeight / this.height);
    const limit = (content: number, view: number, margin: number) => content > view ? (content - view) / 2 + margin : 0;
    this.limits.set(limit(this.extents.x, this.readHeight * this.aspect, extra), limit(this.extents.y, this.readHeight, endMargin));
    if (this.vertical && this.filtered.length) {
      const top = this.corkHeight / 2 + .57 - this.readHeight / 2 + endMargin;
      // The timber ledge sits .12 below the cork and projects .115 towards the camera.
      const railViewHeight = (this.depth + POSTING_Z - .115) * this.aperture;
      const bottomMargin = Math.max(endMargin / this.readHeight, this.bottomInset / this.height);
      const bottom = -this.corkHeight / 2 - .12 + railViewHeight * (.5 - bottomMargin);
      this.readingY = (top + bottom) / 2;
      this.limits.y = Math.max(0, (top - bottom) / 2);
    }
    this.target.clamp(this.limits.clone().negate(), this.limits); this.pan.clamp(this.limits.clone().negate(), this.limits);
  }

  stopPan() { this.target.copy(this.pan); }

  panPixels(x: number, y: number, immediate: boolean) {
    this.filterMotion?.progress(1);
    const unit = this.readHeight / this.height;
    this.target.x = THREE.MathUtils.clamp(this.target.x + x * unit, -this.limits.x, this.limits.x);
    this.target.y = THREE.MathUtils.clamp(this.target.y + y * unit, -this.limits.y, this.limits.y);
    if (immediate) this.pan.copy(this.target);
  }

  wheelPixels(x: number, y: number) {
    // A conventional mouse wheel can traverse a wide board on a narrow display.
    if (!this.limits.y && Math.abs(y) > Math.abs(x)) this.panPixels(y, 0, false);
    else this.panPixels(x, y, false);
  }

  centerJob(job: JobsSceneJob, immediate = false) {
    this.filterMotion?.progress(1);
    const p = this.papers.get(job);
    if (!p?.visible) return;
    this.target.set(THREE.MathUtils.clamp(p.position.x, -this.limits.x, this.limits.x),
      THREE.MathUtils.clamp(this.readingY - p.position.y, -this.limits.y, this.limits.y));
    if (immediate) this.pan.copy(this.target);
  }

  update(blend: number, dt: number, reducedMotion: boolean) {
    this.blend = blend;
    if (this.filterMotion || this.target.equals(this.pan)) return;
    this.pan.lerp(this.target, reducedMotion ? 1 : 1 - Math.exp(-dt * 16));
    if (this.pan.distanceToSquared(this.target) < 1e-8) this.pan.copy(this.target);
  }

  // Keep native-resolution art at rest. Use the scene for moving layouts and
  // prints with a pin on them so the shafts and heads occlude the paper correctly.
  setReader(layer: HTMLElement | null) {
    if (layer === this.layer) { if (layer) this.syncReader(); return; }
    this.inkObserver?.disconnect();
    this.layer = layer;
    this.pins.setReader(layer, () => this.stopPan(), (dx, dy) => this.panPixels(dx, dy, true));
    if (layer) {
      this.inkObserver = new MutationObserver(() => this.syncInk());
      this.inkObserver.observe(layer, { subtree: true, attributes: true, attributeFilter: ["aria-expanded", "data-paper-live"] });
      this.syncReader();
    } else {
      this.filterMotion?.progress(1);
      this.syncInk();
    }
  }

  private syncInk() {
    const links = new Map<string, HTMLElement>();
    this.layer?.querySelectorAll<HTMLElement>("[data-posting-key]").forEach(link => {
      links.set(link.dataset.postingKey!, link);
    });
    const moving = this.layer?.parentElement?.matches("[data-filtering], [data-pin-held]");
    for (const [job, p] of this.papers) {
      const link = links.get(job.key), inScene = !link || this.birdInFront || !!moving || this.pins.covers(p);
      link?.toggleAttribute("data-world-print", inScene);
      p.material.visible = inScene && link?.getAttribute("aria-expanded") !== "true" && !link?.querySelector("[data-paper-live]");
    }
  }

  setBirdInFront(visible: boolean) {
    if (visible === this.birdInFront) return;
    this.birdInFront = visible;
    this.syncInk();
  }

  private syncReader(animating = false) {
    const px = this.height / this.readHeight;
    this.pins.layout(this.corkWidth, this.corkHeight, px, this.depth);
    if (!this.layer) return;
    this.readerX = this.readerY = NaN;
    if (this.layer.parentElement) this.layer.parentElement.dataset.pannable = String(this.canPan);
    const buttons = this.layer.querySelectorAll<HTMLAnchorElement>("[data-posting-key]");
    const papers = new Map(this.filtered.map(job => [job.key, this.papers.get(job)!]));
    // Size the prints in screen pixels so the composited fold stays sharp.
    for (const button of buttons) {
      const p = papers.get(button.dataset.postingKey!);
      if (!p) continue;
      button.style.left = p.position.x * px + "px"; button.style.top = -p.position.y * px + "px";
      button.style.width = p.scale.x * px + "px"; button.style.height = p.scale.y * px + "px";
      button.style.transform = `translate(-50%, -50%) rotate(${-p.rotation.z}rad)`;
      if (!animating) {
        const face = button.querySelector("[data-print]");
        const print = p.material.map?.image;
        if (face && print instanceof HTMLCanvasElement && print.parentElement !== face) face.replaceChildren(print);
      }
    }
    this.paintReader(this.pan.x, this.pan.y - this.readingY);
    if (!animating) this.syncInk();
  }

  // One composited transform for every posting, only when the camera actually moves.
  paintReader(cameraX: number, cameraY: number) {
    if (!this.layer || (cameraX === this.readerX && cameraY === this.readerY)) return;
    this.readerX = cameraX; this.readerY = cameraY;
    this.pins.project(cameraX, cameraY);
    const px = this.height / this.readHeight;
    this.layer.style.transform = `translate(${-cameraX * px}px, ${-cameraY * px}px)`;
  }

  printFor(job: JobsSceneJob): HTMLCanvasElement | undefined {
    const print = this.papers.get(job)?.material.map?.image;
    return print instanceof HTMLCanvasElement ? print : undefined;
  }

  includes(job: JobsSceneJob) { return this.filtered.includes(job); }

  get canPan() { return this.limits.x > 0 || this.limits.y > 0; }
}
