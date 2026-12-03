// Points are in paper space, measured in print widths. Walking the silhouette lets a fold
// travel around a die cut without jumping across transparent corners or holes in the lettering.
export type EdgePoint = { x: number; y: number; nx: number; ny: number; peelWidth: number; corner: number };
type Point = { x: number; y: number };
const samples = 160;
export const wrap = (t: number) => {
  const fraction = t - Math.floor(t);
  return fraction === 1 ? 0 : fraction;
};

function resample(loop: Point[], shortSide: number): EdgePoint[] {
  const lengths = [0];
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i], b = loop[(i + 1) % loop.length];
    lengths.push(lengths[i] + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const points: Point[] = [];
  let segment = 0;
  for (let i = 0; i < samples; i++) {
    const distance = lengths[loop.length] * i / samples;
    while (lengths[segment + 1] < distance) segment++;
    const a = loop[segment], b = loop[(segment + 1) % loop.length];
    const k = (distance - lengths[segment]) / (lengths[segment + 1] - lengths[segment]);
    points.push({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });
  }
  const directions = points.map((p, i) => {
    const next = points[(i + 1) % samples];
    return Math.atan2(next.y - p.y, next.x - p.x);
  });
  const turns = directions.map((direction, i) => {
    const delta = direction - directions[(i + samples - 1) % samples];
    return Math.atan2(Math.sin(delta), Math.cos(delta));
  });
  // Spread the change in direction over a physical length of paper. Unwrapping
  // angles keeps even a narrow die-cut tip turning in the same direction.
  const reach = Math.min(samples * .09, Math.max(4, .19 * shortSide * samples / lengths[loop.length]));
  const count = Math.ceil(reach);
  const weight = (offset: number) => Math.max(0, 1 - (offset / reach) ** 2) ** 2;
  return points.map((p, i) => {
    const a = points[(i + samples - 3) % samples], b = points[(i + 3) % samples];
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    // Measure the actual stock behind this point once. A narrow letter or an
    // inward notch can lift only a small corner before it reaches another edge.
    let thickness = Infinity;
    for (let j = 0; j < samples; j++) {
      const c = points[j], d = points[(j + 1) % samples];
      const ex = d.x - c.x, ey = d.y - c.y, den = ny * ex - nx * ey;
      if (Math.abs(den) < 1e-9) continue;
      const cx = c.x - p.x, cy = c.y - p.y;
      const depth = (cx * ey - cy * ex) / den, along = (cy * nx - cx * ny) / den;
      if (depth > .002 && along >= 0 && along <= 1) thickness = Math.min(thickness, depth);
    }
    const ax = p.x - a.x, ay = p.y - a.y, bx = b.x - p.x, by = b.y - p.y;
    const bend = (ax * by - ay * bx) / (Math.hypot(ax, ay) * Math.hypot(bx, by) || 1);
    const peelWidth = Math.max(.03, Math.min(.19, thickness * .48)) * (1 - .5 * Math.max(0, bend));
    let direction = directions[(i - count - 1 + samples) % samples];
    let totalAngle = 0, totalWeight = 0, cornerTurn = 0;
    for (let k = -count; k <= count; k++) {
      const turn = turns[(i + k + samples) % samples];
      direction += turn;
      const w = weight(k + .5);
      totalAngle += direction * w; totalWeight += w;
      cornerTurn -= turn * weight(k);
    }
    const tangent = totalAngle / totalWeight;
    return { ...p, nx: -Math.sin(tangent), ny: Math.cos(tangent), peelWidth,
      corner: Math.max(0, Math.min(1, cornerTurn / (Math.PI / 2))) };
  });
}

export function printOutline(bitmap: Uint8ClampedArray | null, w: number, h: number): EdgePoint[] {
  const height = h / w, shortSide = Math.min(1, height);
  const rectangle = () => resample([{ x: -.5, y: height / 2 }, { x: .5, y: height / 2 }, { x: .5, y: -height / 2 }, { x: -.5, y: -height / 2 }], shortSide);
  if (!bitmap) return rectangle();
  const paths = new Map<number, number>();
  const ink = (x: number, y: number) => x >= 0 && x < w && y >= 0 && y < h && bitmap[(y * w + x) * 4 + 3] > 100;
  const stride = w + 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!ink(x, y)) continue;
    const a = y * stride + x, b = a + 1, c = b + stride, d = a + stride;
    if (!ink(x, y - 1)) paths.set(a, b);
    if (!ink(x + 1, y)) paths.set(b, c);
    if (!ink(x, y + 1)) paths.set(c, d);
    if (!ink(x - 1, y)) paths.set(d, a);
  }
  let outer: Point[] = [], largestArea = 0;
  while (paths.size) {
    const start = paths.keys().next().value!;
    const points: Point[] = [];
    let next: number | undefined = start, area = 0;
    while (next !== undefined && paths.has(next)) {
      const i: number = next;
      next = paths.get(i); paths.delete(i);
      const x = i % stride, y = Math.floor(i / stride);
      area += x * Math.floor(next! / stride) - y * (next! % stride);
      points.push({ x: x / w - .5, y: (h / 2 - y) / w });
    }
    if (next === start && area > largestArea) { outer = points; largestArea = area; }
  }
  return outer.length > 2 ? resample(outer, shortSide) : rectangle();
}

export function nearestEdge(outline: EdgePoint[], x: number, y: number, previous?: number) {
  let position = 0, distance = Infinity;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i], b = outline[(i + 1) % outline.length];
    const dx = b.x - a.x, dy = b.y - a.y, lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared ? Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / lengthSquared)) : 0;
    const ex = a.x + t * dx - x, ey = a.y + t * dy - y;
    const d = ex * ex + ey * ey;
    if (d < distance) { position = (i + t) / outline.length; distance = d; }
  }
  // Deep inside the print, nearly tied edges can alternate on a one-pixel movement.
  if (previous !== undefined && Math.abs(wrap(position - previous + .5) - .5) > .12) {
    const last = edgeAt(outline, previous);
    if (Math.hypot(last.x - x, last.y - y) <= Math.sqrt(distance) + .012) return previous;
  }
  // Just inside a corner there are two valid contact points, one on each
  // side. A tiny mouse move across their bisector should round the tip.
  const closest = Math.sqrt(distance), edge = edgeAt(outline, position);
  if (closest < .0001 || edge.corner < .001) return wrap(position);
  const band = Math.min(.033, closest * .85), n = outline.length;
  const center = Math.floor(position * n), reach = Math.ceil(n * .09);
  let offset = 0, weight = 1;
  for (let i = center - reach; i <= center + reach; i++) {
    const a = outline[(i + n) % n], b = outline[(i + 1 + n) % n];
    const dx = b.x - a.x, dy = b.y - a.y, lengthSquared = dx * dx + dy * dy;
    if (!lengthSquared) continue;
    const f = ((x - a.x) * dx + (y - a.y) * dy) / lengthSquared;
    if (f < 0 || f >= 1) continue;
    const travel = (i + f) / n - position;
    if (Math.abs(travel) < 1e-6) continue;
    const d = Math.hypot(a.x + f * dx - x, a.y + f * dy - y);
    const tie = Math.max(0, 1 - (d - closest) / band);
    const local = Math.max(0, Math.min(1, (.09 - Math.abs(travel)) / .025));
    const w = tie * tie * (3 - 2 * tie) * local;
    offset += w * travel; weight += w;
  }
  return wrap(position + Math.min(1, 5 * edge.corner) * offset / weight);
}

/** Position is a fraction of the die-cut perimeter, so the same easing works at either print size. */
export function advancePeelEdge(position: number, target: number, velocity: number, dt: number) {
  let arc = wrap(target - position + .5) - .5;
  // At opposite sides both routes are almost equal. Keep following our current direction.
  if (Math.abs(arc) > .46 && Math.abs(velocity) > .08 && arc * velocity < 0) arc -= Math.sign(arc);
  const desired = Math.max(-.83, Math.min(.83, arc * 6));
  const decay = Math.exp(-20 * dt);
  const nextVelocity = desired + (velocity - desired) * decay;
  const step = desired * dt + (velocity - desired) * (1 - decay) / 20;
  if (arc * step > 0 && Math.abs(step) >= Math.abs(arc)) return { position: target, velocity: 0 };
  return { position: wrap(position + step), velocity: nextVelocity };
}

export function edgeAt(outline: EdgePoint[], t: number) {
  const index = wrap(t) * outline.length, i = Math.floor(index), a = outline[i], b = outline[(i + 1) % outline.length], f = index - i;
  const nx = a.nx + f * (b.nx - a.nx), ny = a.ny + f * (b.ny - a.ny), len = Math.hypot(nx, ny) || 1;
  return { x: a.x + f * (b.x - a.x), y: a.y + f * (b.y - a.y), nx: nx / len, ny: ny / len,
    peelWidth: a.peelWidth + f * (b.peelWidth - a.peelWidth), corner: a.corner + f * (b.corner - a.corner) };
}

export const CURL_SLICES = 73;

export function measureOutline(outline: EdgePoint[]) {
  const xs = outline.map(p => p.x), ys = outline.map(p => p.y);
  const left = Math.min(...xs), right = Math.max(...xs), bottom = Math.min(...ys), top = Math.max(...ys);
  const corners = outline.filter((p, i) => p.corner > .4 &&
    p.corner > outline[(i + outline.length - 1) % outline.length].corner &&
    p.corner >= outline[(i + 1) % outline.length].corner);
  let sampleMargin = 0;
  for (let i = 0; i < outline.length; i++) {
    const p = outline[i], next = outline[(i + 1) % outline.length];
    sampleMargin = Math.max(sampleMargin, Math.hypot(next.x - p.x, next.y - p.y));
  }
  return { x: (left + right) / 2, y: (bottom + top) / 2, shortSide: Math.min(right - left, top - bottom), corners, sampleMargin };
}

function smooth(from: number, to: number, value: number) {
  const t = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

export function stickerGrip(outline: EdgePoint[], center: ReturnType<typeof measureOutline>, x: number, y: number, previous?: number) {
  const near = nearestEdge(outline, x, y, previous);
  const dx = x - center.x, dy = y - center.y, lengthSquared = dx * dx + dy * dy;
  if (lengthSquared < (.06 * center.shortSide) ** 2) return { position: previous ?? near, amount: 0 };

  // Look outward from the hand to the first cut edge. Distance along this ray
  // gives a consistent rim-to-centre pull on both long and short sides.
  let distance = Infinity, radial = near, inside = false;
  let a = outline[outline.length - 1], sideA = dx * (a.y - y) - dy * (a.x - x);
  for (let i = 0; i < outline.length; i++) {
    const b = outline[i], sideB = dx * (b.y - y) - dy * (b.x - x);
    if ((sideA > 0) !== (sideB > 0)) {
      const t = sideA / (sideA - sideB);
      const along = ((a.x + t * (b.x - a.x) - x) * dx + (a.y + t * (b.y - a.y) - y) * dy) / lengthSquared;
      if (along >= -1e-8 && along < distance) {
        distance = Math.max(0, along); radial = wrap((i - 1 + t) / outline.length); inside = sideA > sideB;
      }
    }
    a = b; sideA = sideB;
  }
  if (!inside) {
    const edge = edgeAt(outline, near);
    const gap = Math.hypot(x - edge.x, y - edge.y);
    return { position: near, amount: .68 * (1 - smooth(0, .04 * center.shortSide, gap)) };
  }
  const inward = distance / (1 + distance);
  const amount = (.68 + .88 * smooth(0, .70, inward)) * (1 - smooth(.71, .86, inward));
  if (amount === 0) return { position: previous ?? near, amount };
  const arc = wrap(radial - near + .5) - .5;
  return { position: wrap(near + arc * smooth(.05, .38, inward)), amount };
}

/** A straight crease through the real die cut. All stock beyond the crease
 * rolls together, including the outer corner when the hand is on a side. */
export function curlProfile(outline: EdgePoint[], position: number, lift: number, lengths: Float32Array, printHeight: number, center = measureOutline(outline)) {
  const edge = edgeAt(outline, position), corner = edge.corner;
  const shortSide = Math.min(1, printHeight), deepPull = smooth(.86, 1.34, lift);
  const dx = edge.x - center.x, dy = edge.y - center.y, distance = Math.hypot(dx, dy) || 1;
  const radialX = dx / distance, radialY = dy / distance;
  // Use the side of the print under the hand to steer the crease. A recessed
  // notch in a die cut must still lift the outside of the sticker.
  const alignment = radialX * edge.nx + radialY * edge.ny;
  const radialWeight = 1 - (.58 - .20 * deepPull) * smooth(0, .65, alignment);
  const nx = edge.nx + (radialX - edge.nx) * radialWeight;
  const ny = edge.ny + (radialY - edge.ny) * radialWeight;
  const length = Math.hypot(nx, ny) || 1;
  const lean = .09 * (1 - corner), c = Math.cos(lean), s = Math.sin(lean);
  edge.nx = (nx * c + ny * s) / length;
  edge.ny = (ny * c - nx * s) / length;

  const rimDepth = Math.min(edge.peelWidth, (.07 + .085 * corner) * shortSide);
  const extraDepth = Math.min(1.5 * edge.peelWidth, (.25 + .08 * corner) * shortSide);
  const available = Math.max(.001, dx * edge.nx + dy * edge.ny - .06 * center.shortSide);
  const pullDepth = rimDepth * (.47 + .77 * Math.min(1.45, lift)) + deepPull * extraDepth;
  // On a scalloped or rounded edge the grip can project beyond both nearby
  // corners. Set the crease far enough behind a real tip to carry it along.
  let tipAhead = -Infinity;
  for (const tip of center.corners) {
    tipAhead = Math.max(tipAhead, (tip.x - edge.x) * edge.nx + (tip.y - edge.y) * edge.ny);
  }
  const depth = Math.min(available, Number.isFinite(tipAhead) ? Math.max(pullDepth, .65 * pullDepth - tipAhead) : pullDepth);
  const fullTurn = 2.30 + .66 * corner + deepPull * (.55 - .45 * corner);
  const angle = fullTurn * Math.sin(Math.min(1, lift / 1.4) * Math.PI / 2) ** .88;
  const radius = depth * (.20 - .035 * corner + .012 * deepPull);
  const hingeX = edge.x - depth * edge.nx, hingeY = edge.y - depth * edge.ny;

  // These samples describe the silhouette for its shadow. The visible fold
  // itself samples the full print, so even a fine corner keeps its exact cut.
  const count = outline.length;
  const along = new Float32Array(count), free = new Float32Array(count);
  let extent = 0, maxLength = 0;
  for (let i = 0; i < count; i++) {
    const x = outline[i].x - hingeX, y = outline[i].y - hingeY;
    along[i] = x * edge.ny - y * edge.nx;
    free[i] = x * edge.nx + y * edge.ny;
    if (free[i] >= 0) {
      extent = Math.max(extent, Math.abs(along[i]));
      maxLength = Math.max(maxLength, free[i]);
    }
  }
  for (let i = 0, j = count - 1; i < count; j = i++) {
    if ((free[i] > 0) === (free[j] > 0)) continue;
    const cut = along[i] + (along[j] - along[i]) * free[i] / (free[i] - free[j]);
    extent = Math.max(extent, Math.abs(cut));
  }
  // The alpha contour can turn between samples. Let the original ink texture
  // resolve those last pixels at the tip and along the sides of the flap.
  const span = extent + center.sampleMargin;
  const step = 2 * span / (lengths.length - 1);
  lengths.fill(0);
  for (let i = 0, j = count - 1; i < count; j = i++) {
    if (Math.max(free[i], free[j]) <= 0) continue;
    const a = along[j], b = along[i];
    if (Math.abs(b - a) < 1e-8) continue;
    const first = Math.max(0, Math.ceil((span + Math.min(a, b)) / step));
    const last = Math.min(lengths.length - 1, Math.floor((span + Math.max(a, b)) / step));
    for (let k = first; k <= last; k++) {
      const f = (k * step - span - a) / (b - a);
      lengths[k] = Math.max(lengths[k], free[j] + f * (free[i] - free[j]));
    }
  }
  return { edge, hingeX, hingeY, depth, span, maxLength: maxLength + center.sampleMargin, angle, radius };
}
