import * as THREE from "three";

const GLYPHS = "0011010100110101PATHEticZXCVBNM<>/{}[]$#@";
export const GLYPH_FRAMES = 4;
export const GLYPH_CHANGE_INTERVAL = 170;
type Quality = "desktop" | "tablet" | "mobile";

function cellRandom(column: number, row: number, salt = 0) {
  let value =
    Math.imul(column + 1, 0x1f123bb5) ^
    Math.imul(row + 2, 0x5f356495) ^
    salt;
  value ^= value >>> 15;
  value = Math.imul(value, 0x2c1b3c6d);
  value ^= value >>> 12;
  value = Math.imul(value, 0x297a2d39);
  value ^= value >>> 15;
  return (value >>> 0) / 4294967295;
}

let sheet: HTMLCanvasElement | undefined;
function glyphSheet() {
  if (sheet) return sheet;
  const canvas = document.createElement("canvas");
  const cellWidth = 32, cellHeight = 64;
  canvas.width = cellWidth * 16;
  canvas.height = Math.ceil(GLYPHS.length / 16) * cellHeight;
  const ctx = canvas.getContext("2d")!;
  ctx.font = `700 ${cellWidth * 1.82}px "Arial Narrow", Arial, sans-serif`;
  ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  for (let i = 0; i < GLYPHS.length; i++) {
    const x = i % 16 * cellWidth, y = Math.floor(i / 16) * cellHeight;
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, cellWidth, cellHeight); ctx.clip();
    ctx.fillText(GLYPHS[i], x + cellWidth / 2, y + cellHeight / 2); ctx.restore();
  }
  sheet = canvas;
  return canvas;
}

// Each cell stores a glyph index, opacity, column phase and scale. All four
// rain frames share one small alphabet instead of painting every letter again.
export function createMatrixRain(quality: Quality, density = 96, color = "#00ff46", softness = .13) {
  const [minimum, maximum, multiplier] = quality === "desktop" ? [112,260,1.75]
    : quality === "tablet" ? [88,190,1.35] : [68,148,1.05];
  const columns = THREE.MathUtils.clamp(Math.round(density * multiplier), minimum, maximum);
  const rows = Math.ceil(columns * .25) + 3;
  const data = new Uint8Array(columns * GLYPH_FRAMES * rows * 4);
  for (let x = 0; x < columns; x++) {
    const phase = Math.round(cellRandom(x, 0, 271) * 255);
    const scale = Math.round(cellRandom(x, 0, 113) * 255);
    for (let y = 0; y < rows; y++) {
      const row = y - 1;
      const alpha = cellRandom(x, row, 419) < .045 ? 0 : Math.round((.28 + cellRandom(x, row, 991) * .62) * 255);
      const changing = cellRandom(x, row, 1199) < .38;
      for (let frame = 0; frame < GLYPH_FRAMES; frame++) {
        const i = ((y * GLYPH_FRAMES + frame) * columns + x) * 4;
        data[i] = Math.floor(cellRandom(x, row, 733 + (changing ? frame * 811 : 0)) * GLYPHS.length);
        data[i + 1] = alpha; data[i + 2] = phase; data[i + 3] = scale;
      }
    }
  }
  const cells = new THREE.DataTexture(data, columns * GLYPH_FRAMES, rows);
  cells.needsUpdate = true;
  const atlas = new THREE.CanvasTexture(glyphSheet());
  atlas.minFilter = atlas.magFilter = THREE.LinearFilter; atlas.generateMipmaps = false;
  return {
    uniforms: {
      uGlyphCells: { value: cells }, uGlyphSheet: { value: atlas },
      uGlyphFrame: { value: 0 }, uColumns: { value: columns }, uDataRows: { value: rows },
      uAtlasRows: { value: Math.ceil(GLYPHS.length / 16) },
      uColor: { value: new THREE.Color(color) }, uSoftness: { value: THREE.MathUtils.clamp(softness, .03, .35) },
    },
    dispose() { cells.dispose(); atlas.dispose(); },
  };
}

export const matrixGlyphGLSL = `
uniform sampler2D uGlyphCells, uGlyphSheet;
uniform float uGlyphFrame, uColumns, uDataRows, uAtlasRows, uSoftness;
uniform vec3 uColor;
float edgeShape(float x, float progress) {
  return sin(x * 6.0 + progress * 1.5) * 0.03
    + sin(x * 17.0 - progress * 2.2) * 0.01;
}

float matrixColumnHash(float n) {
  n = fract(n * 0.1031);
  n *= n + 33.33;
  n *= n + n;
  return fract(n);
}

// Glyphs stay upright in screen space. The caller supplies the distance to
// its reveal edge, so a descending curtain and an expanding wave share the ink.
vec4 matrixGlyphEdge(vec2 uv, float progress, float distanceToFront, float blendWidth, float maxTrail) {
  float screenY = 1.0 - uv.y;
  float column = floor(uv.x * uColumns);
  float columnOffset =
    (matrixColumnHash(column * 1.71) - 0.5) * blendWidth * 0.72;
  float signedDistance = distanceToFront - columnOffset;
  float distanceAbove = max(-signedDistance, 0.0);
  float coreWidth = max(0.008, blendWidth * 0.075);
  float columnFadeLength = mix(
    blendWidth * 1.2,
    blendWidth * 2.85,
    matrixColumnHash(column + 12.37)
  );
  float towardEdge = 1.0 - smoothstep(0.0, columnFadeLength, distanceAbove);
  float longTrail = 1.0 - smoothstep(
    0.0,
    columnFadeLength * 1.55,
    distanceAbove
  );
  float revealMask = 1.0 - smoothstep(
    -blendWidth * 0.1,
    blendWidth * 0.46,
    signedDistance
  );
  float columnX = (column + .5 + uGlyphFrame * uColumns) / (uColumns * 4.);
  vec4 columnData = texture2D(uGlyphCells, vec2(columnX, .5 / uDataRows));
  float rowY = screenY * uColumns * .25 - columnData.b;
  vec4 cell = texture2D(uGlyphCells, vec2(columnX, (floor(rowY) + 1.5) / uDataRows));
  float index = floor(cell.r * 255. + .5);
  vec2 local = vec2(fract(uv.x * uColumns), fract(rowY));
  local = (local - .5) / (.88 + columnData.a * .26) + .5;
  float inside = step(0., min(local.x, local.y)) * step(max(local.x, local.y), 1.);
  vec2 tile = vec2(mod(index, 16.), floor(index / 16.));
  vec2 glyphUv = (tile + clamp(local, vec2(.01), vec2(.99))) / vec2(16., uAtlasRows);
  float ink = texture2D(uGlyphSheet, vec2(glyphUv.x, 1. - glyphUv.y)).a * cell.g * inside;
  float tailLength = maxTrail * (1.0 - smoothstep(0.56, 1.0, progress));
  float trailingMask = smoothstep(-tailLength, -tailLength + blendWidth * 0.52, signedDistance);
  float glyph = smoothstep(0.08, 0.82, ink)
    * revealMask
    * trailingMask;
  float matrixCode = glyph * (
    0.2 + longTrail * 0.34 + towardEdge * 0.78
  );
  float whiteHeat =
    glyph * towardEdge * towardEdge * towardEdge;
  float columnMist = 1.0 - smoothstep(
    0.0,
    blendWidth * 0.42,
    abs(signedDistance)
  );
  float columnTip =
    (1.0 - smoothstep(0.0015, coreWidth, abs(signedDistance)))
    * glyph;
  float edgeFog = columnMist * glyph * 0.84;
  float entrance = smoothstep(0.015, 0.075, progress);
  float alpha = (matrixCode + edgeFog * 0.7 + columnTip * 0.2)
    * entrance;
  vec3 rgb = mix(
    uColor * 0.78,
    vec3(0.68, 1.0, 0.75),
    clamp(whiteHeat + edgeFog * 0.72 + columnTip * 0.24, 0.0, 1.0)
  );
  return vec4(rgb, clamp(alpha, 0.0, 1.0));
}

vec4 matrixGlyphTakeover(vec2 uv, float progress) {
  float blendWidth = clamp(uSoftness * 1.45, 0.14, 0.3);
  float front = progress * (1.0 + blendWidth * 2.0) - blendWidth
    + edgeShape(uv.x, progress) * blendWidth * 0.18;
  return matrixGlyphEdge(uv, progress, 1.0 - uv.y - front, blendWidth, 1.28);
}
`;
