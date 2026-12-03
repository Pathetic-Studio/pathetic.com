import * as THREE from "three";
import { createMatrixRain, GLYPH_FRAMES, GLYPH_CHANGE_INTERVAL, matrixGlyphGLSL } from "@/components/blocks/talent-matrix/matrix-glyph-takeover";
import type { MatrixCityView } from "@/lib/matrix-office-passage";
import type { MatrixDeskModel } from "./matrix-desk-model";
import { ROOM } from "./destruction";

const vertexShader = `
  varying vec2 screen;
  void main() {
    screen = uv;
    gl_Position = vec4(position.xy, 0., 1.);
  }`;

const fragmentShader = `
  varying vec2 screen;
  uniform sampler2D room;
  uniform sampler2D depthMap;
  uniform sampler2D alphabet;
  uniform mat4 clipToWorld;
  ${matrixGlyphGLSL}
  uniform vec3 miniature;
  uniform vec2 cityUv, uvToRadius;
  uniform float roomWidth;
  uniform float progress;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1,311.7))) * 4375.8545);
  }
  void main() {
    vec3 colour = texture2D(room, screen).rgb;
    float depth = texture2D(depthMap, screen).x;
    vec4 wp = clipToWorld * vec4(screen * 2. - 1., depth * 2. - 1., 1.);
    vec3 p = wp.xyz / wp.w;
    vec3 normal = abs(normalize(cross(dFdx(p), dFdy(p)) + vec3(.0000001)));
    // Project glyphs onto the actual wall, desktop and floor planes.
    vec2 uv = normal.y > max(normal.x,normal.z) ? p.xz : normal.x > normal.z ? p.zy : p.xy;
    vec2 grid = uv * vec2(10.,6.);
    vec2 cell = floor(grid);
    float glyph = floor(hash(cell + floor(progress*6. + hash(cell.xx)*2.)) * 16.);
    vec2 tileUV = vec2((glyph + fract(grid.x)) / 16., fract(grid.y));
    float ink = texture2D(alphabet, tileUV).a;
    float light = dot(colour, vec3(.2126,.7152,.0722));
    float edge = smoothstep(.018,.14, fwidth(light)) +
                 smoothstep(.045,.28, max(length(dFdx(p)),length(dFdy(p))));
    vec2 lineDist = abs(fract(uv * 1.6 + .5) - .5) / max(fwidth(uv * 1.6), vec2(.0001));
    float gridLine = 1. - smoothstep(.2,1.15,min(lineDist.x,lineDist.y));
    float detail = min(1., ink * (.22 + .42*hash(cell)*min(1.,light+.25)) + gridLine*.16 + edge*.62);
    vec3 code = vec3(.001,.009,.004) + vec3(.025,.58,.12) * detail
              + vec3(.003,.077,.018) * min(light,1.);
    vec3 local = p - miniature;
    float painted = 0.;
    vec4 glyphs = vec4(0.);
    if (progress > 0.) {
      // Propagate from the tabletop skyline. Depth delays surfaces behind
      // the desk, while the projected radius keeps the source legible in portrait.
      float screenRadius = length((screen - cityUv) * uvToRadius);
      float surfaceRadius = min(1., length(local) / roomWidth);
      float arrival = mix(screenRadius, surfaceRadius, .35);
      float softness = clamp(uSoftness * .9, .075, .16);
      float radius = mix(-softness * .55, 1. + softness * .8, progress);
      float distanceToFront = arrival - radius;
      painted = 1. - smoothstep(-softness * .55, softness * .42, distanceToFront);
      glyphs = matrixGlyphEdge(screen, progress, distanceToFront, softness, softness * 1.5);
    }
    vec3 result = mix(code, colour, painted);
    result = mix(result, glyphs.rgb, glyphs.a * (1. - smoothstep(.93, 1., progress)));
    // The city remains visible as the source throughout the reveal.
    bool onModel = local.y >= .017 && local.y < .49 && abs(local.x) <= .366 && abs(local.z) <= .414;
    if (onModel) result = colour;
    gl_FragColor = vec4(result,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

function glyphAtlas() {
  const sheet = document.createElement("canvas");
  sheet.width = 16 * 20; sheet.height = 26;
  const context = sheet.getContext("2d")!;
  context.fillStyle = "#fff"; context.font = "bold 21px monospace"; context.textAlign = "center";
  "01PATHETIC<>/+-=".split("").forEach((letter, i) => context.fillText(letter, i * 20 + 10, 20));
  const atlas = new THREE.CanvasTexture(sheet);
  atlas.generateMipmaps = false; atlas.minFilter = THREE.LinearFilter;
  return atlas;
}

/** One temporary colour/depth pass on the office's existing renderer. */
export class MatrixOfficePaint {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private rain: ReturnType<typeof createMatrixRain>;
  private settled = false;
  private entryFence?: { gl: WebGL2RenderingContext; sync: WebGLSync };
  private cycleMs: number;
  private size = new THREE.Vector2();
  private projectedCity = new THREE.Vector3();
  private target: THREE.WebGLRenderTarget;
  private atlas = glyphAtlas();
  private plane = new THREE.PlaneGeometry(2, 2);
  private material: THREE.ShaderMaterial;

  constructor(renderer: THREE.WebGLRenderer, miniature: THREE.Vector3, view: MatrixCityView) {
    const settings = view.rain;
    this.rain = createMatrixRain(view.quality, settings?.density, settings?.color, settings?.softness);
    this.cycleMs = GLYPH_CHANGE_INTERVAL / THREE.MathUtils.clamp(settings?.speed ?? 1, .2, 3);
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      type: renderer.extensions.has("EXT_color_buffer_float") ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType),
      stencilBuffer: false, generateMipmaps: false,
    });
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        room: { value: this.target.texture }, depthMap: { value: this.target.depthTexture },
        ...this.rain.uniforms, alphabet: { value: this.atlas }, miniature: { value: miniature },
        cityUv: { value: new THREE.Vector2() }, uvToRadius: { value: new THREE.Vector2() },
        roomWidth: { value: 2 * ROOM.half },
        clipToWorld: { value: new THREE.Matrix4() }, progress: { value: 0 },
      },
      vertexShader, fragmentShader, depthTest: false, depthWrite: false,
    });
    this.scene.add(new THREE.Mesh(this.plane, this.material));
  }

  // The linear travel buffer and the tonemapped office canvas use different
  // programs. In either case only prepare objects visible inside the office.
  warmRoom(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera,
    compile: (objects: THREE.Object3D, camera: THREE.Camera, scene: THREE.Scene) => Promise<unknown>,
    destination: "travel" | "office") {
    const visible = new THREE.Group();
    visible.traverse = visit => scene.traverseVisible(visit);
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(destination === "travel" ? this.target : null);
    try { return compile(visible, camera, scene); }
    finally { renderer.setRenderTarget(previous); }
  }

  draw(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera,
    progress: number, model: MatrixDeskModel, settled = false) {
    renderer.getDrawingBufferSize(this.size);
    const scale = Math.min(1, Math.sqrt(1_500_000 / (this.size.x * this.size.y)));
    const width = Math.max(1, Math.round(this.size.x * scale)), height = Math.max(1, Math.round(this.size.y * scale));
    if (width !== this.target.width || height !== this.target.height) {
      this.target.setSize(width, height);
      this.settled = false;
    }
    if (!this.settled || !settled) {
      camera.updateMatrixWorld();
      this.material.uniforms.clipToWorld.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
      if (settled) {
        model.root.getWorldPosition(this.projectedCity).project(camera);
        const uv = this.material.uniforms.cityUv.value as THREE.Vector2;
        uv.set(this.projectedCity.x * .5 + .5, this.projectedCity.y * .5 + .5);
        const aspect = width / height;
        const reach = Math.hypot(aspect * Math.max(uv.x, 1 - uv.x), Math.max(uv.y, 1 - uv.y));
        this.material.uniforms.uvToRadius.value.set(aspect / reach, 1 / reach);
      }
      renderer.setRenderTarget(this.target);
      try { renderer.render(scene, camera); } finally { renderer.setRenderTarget(null); }
      this.settled = settled;
    }
    this.material.uniforms.progress.value = progress;
    this.rain.uniforms.uGlyphFrame.value = Math.floor(performance.now() / this.cycleMs) % GLYPH_FRAMES;
    renderer.render(this.scene, this.camera);
    if (!settled) model.drawHorizon(renderer, camera, this.target.depthTexture!, this.size);
  }

  markFirstFrame(renderer: THREE.WebGLRenderer) {
    const gl = renderer.getContext();
    if (!("fenceSync" in gl)) return;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (sync) { this.entryFence = { gl, sync }; gl.flush(); }
  }

  firstFrameReady() {
    if (!this.entryFence) return true;
    const { gl, sync } = this.entryFence;
    if (gl.clientWaitSync(sync, 0, 0) === gl.TIMEOUT_EXPIRED) return false;
    gl.deleteSync(sync); this.entryFence = undefined;
    return true;
  }

  dispose() {
    if (this.entryFence) this.entryFence.gl.deleteSync(this.entryFence.sync);
    this.target.dispose(); this.rain.dispose(); this.atlas.dispose(); this.material.dispose(); this.plane.dispose();
  }
}
