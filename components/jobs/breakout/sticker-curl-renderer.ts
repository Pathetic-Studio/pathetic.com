import type { curlProfile } from "./sticker-outline";

export type PrintImage = HTMLImageElement | HTMLCanvasElement;
type Pose = ReturnType<typeof curlProfile>;
const light = { x: -.34, y: .47, z: .814 };
const shadowDrift = .66, shadowSoftness = .075;
const vertex = `#version 300 es
uniform vec4 paperRect;
out vec2 p;
void main() {
  vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  p = paperRect.xy + corner * paperRect.zw;
  gl_Position = vec4(corner * 2. - 1., 0., 1.);
}`;

// Look up the original ink by distance along the sheet. A tight crease opens
// into a broader curve on the reverse, with both arcs sharing a tangent.
const fragment = `#version 300 es
precision highp float;
uniform sampler2D printMap, stockMap;
uniform vec2 hinge, normal;
uniform float height, span, maxLength, radius, angle, pixel, lod;
in vec2 p;
out vec4 colour;
const float PI = 3.14159265;
const vec3 light = vec3(${light.x}, ${light.y}, ${light.z});
vec2 tangent() { return vec2(normal.y, -normal.x); }
struct Bend { float inner, outer, joint, end, jointLength, curvedLength; vec2 offset; };
vec2 unitArc(float a) { return vec2(sin(a), 1. - cos(a)); }
Bend section() {
  Bend b;
  b.end = angle;
  b.inner = radius;
  b.outer = radius * 2.6;
  b.joint = b.end * .68;
  b.jointLength = b.inner * b.joint;
  b.curvedLength = b.jointLength + b.outer * (b.end - b.joint);
  b.offset = (b.inner - b.outer) * unitArc(b.joint);
  return b;
}
vec2 arcPoint(Bend b, float turn) {
  return turn <= b.joint ? b.inner * unitArc(turn) : b.offset + b.outer * unitArc(turn);
}
vec4 ink(vec2 p, float mip, float footprint) {
  vec2 size = vec2(1., height), st = p / size + .5;
  vec2 edge = min(st, 1. - st) * size;
  float coverage = clamp(min(edge.x, edge.y) / footprint + .5, 0., 1.);
  if (coverage == 0.) return vec4(0.);
  return textureLod(printMap, st, mip) * coverage;
}
vec4 over(vec4 top, vec4 below) { return top + below * (1. - top.a); }

// Follow the light ray back to the printed sheet. Transparent gaps between
// protruding parts of a die cut also stay transparent in its cast shadow.
float casterAlpha(float t, float q, float z, float drift) {
  if (q < 0. || q > maxLength + pixel || z <= 0.) return 0.;
  vec2 source = hinge + tangent() * (t - drift * z) + normal * q;
  float footprint = max(pixel, z * ${shadowSoftness});
  float alpha = ink(source, lod + log2(footprint / pixel), footprint).a;
  return alpha * smoothstep(0., .019, z);
}
float arcShadow(float t, float s, float k, float drift, float phase, float scale,
                vec2 offset, float r, float start, float end, float startLength) {
  // Along the light direction a circular arc projects to
  // offset.x + k * offset.y + r * (k + scale * sin(turn - phase)).
  float center = offset.x + k * offset.y + r * k;
  float extent = r * scale;
  float crestHeight = offset.y + r * (1. + k / scale);
  float blur = max(pixel, crestHeight * ${shadowSoftness});
  if (s < center - extent || s > center + extent + blur) return 0.;
  float a = asin(clamp((s - center) / extent, -1., 1.));
  vec2 turns = vec2(phase + a, phase + PI - a);
  float alpha = 0.;
  for (int i = 0; i < 2; ++i) {
    float turn = turns[i];
    if (turn >= start && turn <= end) {
      float q = startLength + r * (turn - start);
      float z = offset.y + r * (1. - cos(turn));
      alpha = max(alpha, casterAlpha(t, q, z, drift));
    }
  }
  return alpha * (1. - smoothstep(extent - blur, extent + blur, s - center));
}
float castShadow(Bend b, float t, float s) {
  vec2 direction = -light.xy / light.z;
  float k = dot(normal, direction), drift = dot(tangent(), direction) * ${shadowDrift};
  float phase = atan(k), scale = sqrt(1. + k * k);
  float alpha = arcShadow(t, s, k, drift, phase, scale, vec2(0.), b.inner, 0., b.joint, 0.);
  alpha = max(alpha, arcShadow(t, s, k, drift, phase, scale, b.offset, b.outer, b.joint, b.end, b.jointLength));
  vec2 end = arcPoint(b, b.end);
  float slope = cos(b.end) + k * sin(b.end);
  if (abs(slope) > .0001) {
    float extra = (s - end.x - k * end.y) / slope;
    if (extra >= 0.) alpha = max(alpha, casterAlpha(t, b.curvedLength + extra, end.y + extra * sin(b.end), drift));
  }
  return .32 * alpha;
}

void paperLayer(inout vec4 dst, float t, float q, float turn, float coverage, float shadow) {
  if (q < 0. || q > maxLength + pixel) return;
  vec2 source = hinge + tangent() * t + normal * q;
  float zNormal = cos(turn);
  vec4 print = ink(source, lod + min(1.2, -.38 * log2(max(.09, abs(zNormal)))), pixel);
  if (print.a < .001) return;
  vec3 face = vec3(-normal * sin(turn), zNormal);
  vec3 rgb = print.rgb / print.a;
  if (zNormal < 0.) {
    face = -face;
    vec3 fibre = textureLod(stockMap, source * vec2(1.52, 1.90), lod).rgb;
    rgb = mix(vec3(.93, .92, .88), fibre, .78) * mix(vec3(1.), rgb, .075);
  }
  rgb *= .70 + .30 * max(0., dot(face, light)) / light.z;
  rgb *= 1. - shadow * (1. - smoothstep(0., .90, turn));
  float alpha = coverage * print.a;
  dst = over(vec4(rgb * alpha, alpha), dst);
}
void arcLayers(inout vec4 dst, float t, float dx, float r, float start, float end, float startLength, float shadow) {
  if (dx < 0. || dx > r + .5 * pixel) return;
  float a = asin(clamp(dx / r, 0., 1.));
  float coverage = clamp((r - dx) / pixel + .5, 0., 1.);
  if (a >= start && a <= end) paperLayer(dst, t, startLength + r * (a - start), a, coverage, shadow);
  a = PI - a;
  if (a >= start && a <= end) paperLayer(dst, t, startLength + r * (a - start), a, coverage, shadow);
}
void main() {
  colour = ink(p, lod, pixel);
  float t = dot(p - hinge, tangent()), s = dot(p - hinge, normal);
  if (abs(t) > span + maxLength * .6 || abs(s) > maxLength * 1.6 + pixel) return;
  Bend bend = section();
  float shadow = castShadow(bend, t, s);
  if (s >= 0. && abs(t) <= span) colour = vec4(0.);
  colour = over(vec4(vec3(.095, .071, .055) * shadow, shadow), colour);
  if (abs(t) > span) return;

  arcLayers(colour, t, s, bend.inner, 0., bend.joint, 0., shadow);
  arcLayers(colour, t, s - bend.offset.x, bend.outer, bend.joint, bend.end, bend.jointLength, shadow);
  float tilt = cos(bend.end);
  if (abs(tilt) > .0001) {
    float extra = (s - arcPoint(bend, bend.end).x) / tilt;
    if (extra > 0.) paperLayer(colour, t, bend.curvedLength + extra, bend.end, 1., shadow);
  }
}`;

// Bounds are in print widths, with y increasing up the sheet. A point q past the
// hinge travels a projected distance between q*cos(angle) and q as the paper rolls.
// The extrema of those two projections over the flat rectangle occur at its corners
// or on the hinge, which stays inside the original rectangle.
export function curlPaintBounds(pose: Pose, lengths: Float32Array, height: number) {
  const { hingeX, hingeY, edge: { nx, ny }, angle, span } = pose;
  const cosine = Math.cos(angle), rise = Math.sin(Math.min(angle, Math.PI / 2));
  let left = -.5, right = .5, bottom = -height / 2, top = height / 2;
  for (const x of [-.5, .5]) for (const y of [-height / 2, height / 2]) {
    const q = Math.max(0, (x - hingeX) * nx + (y - hingeY) * ny);
    const shift = q * (1 - cosine);
    left = Math.min(left, x - nx * shift); right = Math.max(right, x - nx * shift);
    bottom = Math.min(bottom, y - ny * shift); top = Math.max(top, y - ny * shift);
  }

  // Bound the light projection conservatively. Its visible coverage comes
  // from the original alpha in the shader, including holes and fine cutouts.
  const slope = -(nx * light.x + ny * light.y) / light.z;
  const near = Math.min(0, cosine) + (Math.min(0, slope) - shadowSoftness) * rise;
  const far = 1 + (Math.max(0, slope) + shadowSoftness) * rise;
  const drift = -(ny * light.x - nx * light.y) / light.z * shadowDrift * pose.maxLength * rise;
  const dx = ny * drift, dy = -nx * drift;
  const minX = Math.min(nx * near, nx * far), maxX = Math.max(nx * near, nx * far);
  const minY = Math.min(ny * near, ny * far), maxY = Math.max(ny * near, ny * far);
  for (let i = 0; i < lengths.length; i++) {
    const q = lengths[i];
    if (!q && !lengths[i - 1] && !lengths[i + 1]) continue;
    const t = span * (2 * i / (lengths.length - 1) - 1);
    const x = hingeX + ny * t, y = hingeY - nx * t;
    left = Math.min(left, x + minX * q + Math.min(0, dx));
    right = Math.max(right, x + maxX * q + Math.max(0, dx));
    bottom = Math.min(bottom, y + minY * q + Math.min(0, dy));
    top = Math.max(top, y + maxY * q + Math.max(0, dy));
  }
  const feather = pose.maxLength * rise * shadowSoftness;
  return { left: left - feather, right: right + feather, bottom: bottom - feather, top: top + feather };
}

export function createCurlRenderer(redraw: () => void, lost: () => void) {
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: "low-power" });
  if (!gl) return null;
  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(program, shader); gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program); gl.getExtension("WEBGL_lose_context")?.loseContext(); return null;
  }
  gl.useProgram(program);
  const uniform = (name: string) => gl.getUniformLocation(program, name)!;
  const u = { paperRect: uniform("paperRect"), hinge: uniform("hinge"), normal: uniform("normal"), span: uniform("span"), maxLength: uniform("maxLength"), radius: uniform("radius"),
    angle: uniform("angle"), height: uniform("height"), pixel: uniform("pixel"), lod: uniform("lod") };
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  const texture = (unit: number, name: string, wrap: number) => {
    const map = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, map); gl.uniform1i(uniform(name), unit);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return map;
  };
  const printed = texture(0, "printMap", gl.CLAMP_TO_EDGE), stock = texture(1, "stockMap", gl.REPEAT);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([235, 232, 221, 255]));
  gl.generateMipmap(gl.TEXTURE_2D);
  const paper = new Image();
  paper.onload = () => {
    if (gl.isContextLost()) return;
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, stock);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, paper);
    gl.generateMipmap(gl.TEXTURE_2D); redraw();
  };
  paper.src = "/images/jobs-breakout/noticeboard/sticker-backing.webp";
  canvas.addEventListener("webglcontextlost", lost);
  let pixels = 1, sourceWidth = 1, targetPixels = 0, height = 1;
  let area = { left: -.5, right: .5, bottom: -.5, top: .5 };
  const sizeCanvas = () => {
    const width = area.right - area.left, tall = area.top - area.bottom;
    const density = Math.min(targetPixels, 1440 / Math.max(width, tall));
    const w = Math.max(1, Math.round(width * density)), h = Math.max(1, Math.round(tall * density));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    canvas.style.left = (area.left + .5) * 100 + "%";
    canvas.style.top = (.5 - area.top / height) * 100 + "%";
    canvas.style.width = width * 100 + "%";
    canvas.style.height = tall / height * 100 + "%";
    pixels = w / width;
    gl.viewport(0, 0, w, h);
    gl.uniform4f(u.paperRect, area.left, area.bottom, width, tall);
    gl.uniform1f(u.height, height);
  };
  let previousPose: Pose | undefined;
  return {
    canvas,
    print(image: PrintImage) {
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, printed);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image); gl.generateMipmap(gl.TEXTURE_2D);
      sourceWidth = image instanceof HTMLImageElement ? image.naturalWidth : image.width;
    },
    resize(width: number, aspect: number) {
      if (height !== 1 / aspect) {
        height = 1 / aspect;
        area = { left: -.5, right: .5, bottom: -height / 2, top: height / 2 };
      }
      targetPixels = width * Math.min(2.5, window.devicePixelRatio || 1);
      if (targetPixels > 0) sizeCanvas();
      previousPose = undefined;
    },
    draw(pose: Pose, lengths: Float32Array) {
      if (gl.isContextLost() || targetPixels <= 0) return false;
      if (pose !== previousPose) {
        const bounds = curlPaintBounds(pose, lengths, height);
        const guard = 2 / pixels;
        if (bounds.left - guard < area.left || bounds.right + guard > area.right ||
            bounds.bottom - guard < area.bottom || bounds.top + guard > area.top) {
          // Reserve in blocks and reuse them as the hand moves. The stock and its hit
          // target keep their original dimensions while the render can extend past them.
          const block = Math.max(.125 * Math.min(1, height), 8 / pixels);
          const reserve = (amount: number) => block * Math.ceil(Math.max(0, amount + guard) / block);
          area.left -= reserve(area.left - bounds.left); area.right += reserve(bounds.right - area.right);
          area.bottom -= reserve(area.bottom - bounds.bottom); area.top += reserve(bounds.top - area.top);
          sizeCanvas();
        }
        gl.uniform1f(u.span, pose.span); gl.uniform1f(u.maxLength, pose.maxLength);
        gl.uniform2f(u.hinge, pose.hingeX, pose.hingeY); gl.uniform2f(u.normal, pose.edge.nx, pose.edge.ny);
        gl.uniform1f(u.radius, pose.radius); gl.uniform1f(u.angle, pose.angle);
        previousPose = pose;
      }
      gl.uniform1f(u.pixel, 1 / pixels); gl.uniform1f(u.lod, Math.max(0, Math.log2(sourceWidth / pixels)));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return true;
    },
    dispose() {
      paper.onload = null; canvas.removeEventListener("webglcontextlost", lost); canvas.remove();
      gl.deleteTexture(printed); gl.deleteTexture(stock); gl.deleteProgram(program); gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
