import * as THREE from "three";
import { SECTION_TITLE_SCALE } from "../../ui/text-styles";
import { postingSource, type PostingDesign, type JobSource } from "./noticeboard-postings";
import type { JobsSceneJob } from "../jobs-office-scene";

function surface(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  return canvas.getContext("2d")!;
}

function texture(ctx: CanvasRenderingContext2D) {
  const map = new THREE.CanvasTexture(ctx.canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

function printWithFont(map: THREE.CanvasTexture, face: string, title: string, print: () => void) {
  print();
  if (!document.fonts || document.fonts.check(face, title)) return;
  let disposed = false;
  const dispose = () => { disposed = true; };
  map.addEventListener("dispose", dispose);
  void document.fonts.load(face, title).then(() => { if (!disposed) print(); }, () => {})
    .finally(() => map.removeEventListener("dispose", dispose));
}

export function postingGroupLabel(font: string, source: JobSource, title: string) {
  const ctx = surface(480, 96), map = texture(ctx);
  map.anisotropy = 4;
  const face = `700 64px ${font}`;
  const text = title.toUpperCase();
  printWithFont(map, face, text, () => {
    const dark = source === "pathetic";
    ctx.fillStyle = "#201e1c"; ctx.fillRect(0, 0, 480, 96);
    ctx.fillStyle = dark ? "#201e1c" : "#fffaf1"; ctx.fillRect(3, 3, 474, 90);
    ctx.fillStyle = dark ? "#fffaf1" : "#201e1c";
    ctx.font = face; ctx.textAlign = "center";
    const ink = ctx.measureText(text);
    ctx.fillText(text, 240, (96 + ink.actualBoundingBoxAscent - ink.actualBoundingBoxDescent) / 2, 440);
    map.needsUpdate = true;
  });
  return map;
}

export function boardSurfaceTexture(kind: "cork" | "timber") {
  const cork = kind === "cork";
  const tile = cork ? surface(576, 768) : surface(320, 384);
  const { width, height } = tile.canvas;
  tile.fillStyle = cork ? "#b1855f" : "#d3d3d3";
  tile.fillRect(0, 0, width, height);
  const map = texture(tile);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
  const image = new Image();
  image.decoding = "async";
  const release = () => { image.onload = image.onerror = null; map.removeEventListener("dispose", release); };
  image.onload = () => { tile.drawImage(image, 0, 0, width, height); map.needsUpdate = true; release(); };
  image.onerror = release;
  map.addEventListener("dispose", release);
  image.src = `/images/jobs-breakout/noticeboard/${kind}-grain.webp`;
  return map;
}

// Only the ink and screw heads are printed here. The actual black fascia underneath
// catches the same daylight and shows the same grain from either side of the board.
export function noticeboardSign(font: string, worldWidth: number, portrait: boolean) {
  const height = 180, width = Math.round(height * worldWidth / .39);
  const ctx = surface(width, height);
  const map = texture(ctx);
  map.anisotropy = 4;
  const title = "OPPORTUNITIES";
  const face = `700 160px ${font}`;
  const stretch = SECTION_TITLE_SCALE[portrait ? "mobile" : "desktop"].stretchScaleX;
  function print() {
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    ctx.font = face;
    const ink = ctx.measureText(title);
    const inkWidth = ink.actualBoundingBoxLeft + ink.actualBoundingBoxRight;
    const inkHeight = ink.actualBoundingBoxAscent + ink.actualBoundingBoxDescent;
    const fit = Math.min(height * .73 / inkHeight, (width - 150) / (inkWidth * stretch));
    // Centre the visible capitals in the opening between the roof and timber lip.
    ctx.translate(width / 2, height * .47);
    ctx.scale(stretch * fit, fit);
    ctx.fillStyle = "#fff";
    ctx.fillText(title, (ink.actualBoundingBoxLeft - ink.actualBoundingBoxRight) / 2,
      (ink.actualBoundingBoxAscent - ink.actualBoundingBoxDescent) / 2);
    ctx.restore();

    for (const x of [28, width - 28]) {
      ctx.save();
      ctx.translate(x, height * .47);
      const metal = ctx.createLinearGradient(-3, -5, 3, 5);
      metal.addColorStop(0, "#c1c0ba"); metal.addColorStop(.47, "#817f79"); metal.addColorStop(1, "#4a4843");
      ctx.fillStyle = metal; ctx.beginPath(); ctx.arc(0, 0, 5, 0, Math.PI * 2); ctx.fill();
      ctx.rotate(x < width / 2 ? -.55 : .24); ctx.fillStyle = "#302f2e"; ctx.fillRect(-3.1, -.75, 6.2, 1.5);
      ctx.restore();
    }
    map.needsUpdate = true;
  }
  printWithFont(map, face, title, print);
  return map;
}

type Ink = CanvasRenderingContext2D;

function pin(ctx: Ink, x: number, y: number) {
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = "#48271475"; ctx.beginPath(); ctx.ellipse(6, 9, 13, 6, .4, 0, Math.PI * 2); ctx.fill();
  const enamel = ctx.createRadialGradient(-5, -6, 1, 0, 0, 13);
  enamel.addColorStop(0, "#ffd7b7"); enamel.addColorStop(.25, "#ff7656");
  enamel.addColorStop(.7, "#c52213"); enamel.addColorStop(1, "#72281c");
  ctx.fillStyle = enamel; ctx.beginPath(); ctx.arc(0, 0, 12, 0, Math.PI * 2); ctx.fill(); ctx.restore();
}

function line(ctx: Ink, x: number, y: number, toX: number, toY: number) {
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(toX, toY); ctx.stroke();
}

// Stretch the letterforms to the printed width, even on short single-word titles.
function headline(ctx: Ink, text: string, x: number, y: number, width: number) {
  ctx.save(); ctx.translate(x, y);
  ctx.scale(width / Math.max(1, ctx.measureText(text).width), 1);
  ctx.fillText(text, 0, 0); ctx.restore();
}

function wrap(ctx: Ink, copy: string, width: number) {
  const lines: string[] = [];
  let current = "";
  for (const word of copy.split(/\s+/)) {
    if (current && ctx.measureText(current + " " + word).width > width) { lines.push(current); current = ""; }
    current += (current ? " " : "") + word;
  }
  if (current) lines.push(current);
  return lines;
}

function paperFront(ctx: Ink, job: JobsSceneJob, font: string) {
  // A production call sheet with perforated contact tabs, including one already torn off.
  const sheet = new Path2D();
  sheet.moveTo(17, 19); sheet.lineTo(621, 22); sheet.lineTo(619, 766);
  sheet.lineTo(551, 763); sheet.lineTo(550, 845);
  for (let x = 548; x >= 17; x -= 4) sheet.lineTo(x, 846 + Math.sin(x * 5.1) * 2);
  sheet.closePath();
  ctx.fillStyle = "#fff4d7"; ctx.shadowColor = "#50301790"; ctx.shadowBlur = 6; ctx.shadowOffsetX = 4; ctx.shadowOffsetY = 8;
  ctx.fill(sheet); ctx.shadowColor = "transparent";
  ctx.save(); ctx.clip(sheet);
  const light = ctx.createLinearGradient(20, 18, 605, 848);
  light.addColorStop(0, "#fff9e8"); light.addColorStop(.63, "#fff3d7"); light.addColorStop(1, "#eddfbb");
  ctx.fillStyle = light; ctx.fillRect(14, 17, 612, 840);
  const ink = "#25251c";
  ctx.fillStyle = ctx.strokeStyle = ink; ctx.font = 'bold 22px "Courier New", monospace';
  const source = postingSource(job) === "pathetic" ? "PATHETIC" : "PARTNER JOB";
  ctx.fillText(source, 44, 73); ctx.textAlign = "right"; ctx.fillText(job.team?.toUpperCase() ?? "OPEN ROLE", 593, 73, 290);
  ctx.textAlign = "left"; ctx.fillRect(44, 90, 550, 5);
  const name = job.title.toUpperCase().split(/\s+/);
  const rows = name.length <= 1 ? name : [name.slice(0, -1).join(" "), name.at(-1)!];
  ctx.font = `900 130px ${font}`;
  rows.forEach((row, i) => headline(ctx, row, 40, rows.length === 1 ? 278 : 210 + i * 108, 550));
  ctx.fillRect(44, 342, 550, 2);
  const intro = job.summary?.split(/\n\s*\n/)[0] ?? "";
  const textWidth = 530;
  let bodySize = 39;
  let lines: string[];
  do {
    ctx.font = `italic 700 ${bodySize}px Georgia, serif`;
    lines = wrap(ctx, intro, textWidth);
    if (lines.length * bodySize < 218 || bodySize <= 20) break;
    bodySize -= 2;
  } while (true);
  lines.slice(0, 6).forEach((row,i) => ctx.fillText(row, 46, 406 + i * bodySize * 1.07, textWidth));
  ctx.strokeStyle = ink; ctx.lineWidth = 2; line(ctx, 44, 640, 594, 640);
  ctx.font = 'bold 20px "Courier New", monospace';
  if (job.location) ctx.fillText(job.location.toUpperCase(), 46, 681, 390);
  ctx.textAlign = "right"; if (job.employmentType) ctx.fillText(job.employmentType.toUpperCase(), 593, 681, 132);
  ctx.textAlign = "left"; ctx.font = `700 29px ${font}`; ctx.fillText("Read the posting  ↗", 46, 737);
  ctx.setLineDash([6, 5]); line(ctx, 17, 765, 622, 765); ctx.setLineDash([]);
  for (let i = 0; i < 8; i++) {
    const x = 17 + i * 67;
    ctx.strokeStyle = "#8f8b73"; ctx.lineWidth = 1.7; line(ctx, x, 765, x, 849);
    ctx.save(); ctx.translate(x + 39, 838); ctx.rotate(-Math.PI / 2);
    ctx.font = 'bold 13px "Courier New", monospace'; ctx.fillText(source, 0, 0); ctx.restore();
  }
  ctx.restore(); pin(ctx, 312, 32);
}

export function postingTexture(job: JobsSceneJob, design: PostingDesign, font: string) {
  function paper() {
    const ctx = surface(640, 864);
    paperFront(ctx, job, font);
    return ctx;
  }
  if (!design.print) return texture(paper());

  const image = new Image();
  image.decoding = "async";
  const map = new THREE.Texture();
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  const release = () => { image.onload = image.onerror = null; map.removeEventListener("dispose", release); };
  image.onload = () => {
    map.image = image;
    map.needsUpdate = true;
    release();
  };
  image.onerror = () => {
    map.image = paper().canvas;
    map.needsUpdate = true;
    release();
  };
  map.addEventListener("dispose", release);
  image.src = design.print.src;
  return map;
}
