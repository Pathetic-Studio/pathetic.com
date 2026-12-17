import * as THREE from "three";
import type { Resource } from "./weapons";

type Anchor = [number, number, number];
const paths: Anchor[][] = [
  [
    [0.106, 0.51, -0.268],
    [0.018, 0.46, -0.238],
    [-0.10, 0.457, -0.194],
    [-0.14, 0.394, -0.169],
  ],
  [
    [-0.14, 0.394, -0.169],
    [-0.223, 0.32, -0.158],
    [-0.306, 0.17, -0.16],
    [-0.309, 0.023, -0.185],
  ],
  [
    [-0.14, 0.394, -0.169],
    [-0.071, 0.318, -0.152],
    [-0.036, 0.236, -0.171],
    [0.067, 0.222, -0.186],
  ],
  [
    [-0.309, 0.023, -0.185],
    [-0.21, 0.017, -0.157],
    [-0.13, 0.085, -0.159],
    [-0.077, 0.26, -0.166],
  ],
  [
    [-0.223, 0.32, -0.158],
    [-0.26, 0.347, -0.15],
    [-0.296, 0.365, -0.154],
  ],
  [
    [-0.036, 0.236, -0.171],
    [-0.003, 0.288, -0.16],
    [0.039, 0.3, -0.17],
  ],
];

// A single continuous field across coat, moving eyelids, cap and tail. Evaluate
// it in the actor's space so arcs stay connected when the CRT is thrown.
function insideRat(rat: THREE.Group) {
  const inverse = { value: new THREE.Matrix4() };
  const zap = { value: new THREE.Vector2(-1, 0) };
  const wired = new Set<THREE.Material>();
  rat.traverse(object => {
    if (!(object instanceof THREE.Mesh) || wired.has(object.material)) return;
    const mat: THREE.Material = object.material;
    wired.add(mat);
    const compile = mat.onBeforeCompile, key = mat.customProgramCacheKey();
    mat.customProgramCacheKey = () => key + "/rat-current";
    mat.onBeforeCompile = (shader,renderer) => {
      compile.call(mat,shader,renderer);
      shader.uniforms.zapClock = zap;
      shader.uniforms.ratInverse = inverse;
      shader.vertexShader = "uniform mat4 ratInverse; varying vec3 sparkAt;\n"+shader.vertexShader.replace(
        "#include <project_vertex>", "#include <project_vertex>\nsparkAt=(ratInverse*modelMatrix*vec4(transformed,1.)).xyz;");
      shader.fragmentShader = `
        uniform vec2 zapClock; varying vec3 sparkAt;
        float jag(float y){
          float i=floor(y);
          vec2 h=fract(53.12*fract((i+vec2(0.,1.))*.1031));
          return mix(h.x,h.y,fract(y))-.5;
        }
        float charge(vec2 p,float tick){
          float axis=p.y+tick*.146;
          float path=p.x+.089*jag(axis*20.)+.036*jag(axis*53.)+.013*jag(axis*126.);
          float branch=abs(fract(axis*7.)-.5);
          float fork=abs(path-.134*branch-.018*jag(axis*73.));
          return min(abs(path),fork+.012*branch);
        }
      ` + shader.fragmentShader.replace("#include <opaque_fragment>", `
        if(zapClock.x>=0.){
          float t=zapClock.x, intensity=zapClock.y;
          float tick=floor(t*19.*intensity);
          vec2 xy=vec2(sparkAt.z+.30*sparkAt.x,sparkAt.y);
          float d=charge(vec2(xy.x+.095-.52*xy.y,xy.y),tick);
          d=min(d,charge(vec2(xy.x+.037+.25*xy.y,xy.y),tick+3.));
          d=min(d,charge(vec2(xy.y-.335-.36*xy.x,xy.x),tick+7.));
          float rim=.04*jag(xy.x*23.)+.063*jag(xy.x*8.)+.014*jag(xy.x*85.);
          float sweep=(xy.y+rim+.06)-smoothstep(.122,.35,t)*.75;
          if(sweep<0.)discard;
          d=min(d,sweep*.27);
          float aa=clamp(fwidth(xy.y)*.6,.0006,.006);
          float filament=1.-smoothstep(.0005,.00145+aa,d);
          float glow=exp(-d*105.);
          vec3 arc=vec3(.045,.065,.92)*glow+vec3(.48,.78,1.7)*exp(-d*215.)
                   +vec3(.8,.8,.9)*filament;
          float field=.15+.52*smoothstep(.035,.15,t);
          vec3 shadow=outgoingLight*(1.-field)+field*vec3(.025,.017,.21);
          outgoingLight=mix(outgoingLight,shadow+arc*1.32,smoothstep(0.,.046,t)*intensity);
        }
        #include <opaque_fragment>`);
    };
  });
  return (time:number,reduced:boolean) => {
    zap.value.set(time,reduced?.4:1);
    if(time>=0 && time<.36){
      rat.updateWorldMatrix(true,false);
      inverse.value.copy(rat.matrixWorld).invert();
    }
  };
}

export function buildWorkshopElectricity(parent: THREE.Group, resources: Resource[], rat: THREE.Group) {
  const energize = insideRat(rat);
  const root = new THREE.Group();
  root.name = "Electrical discharge";
  root.visible = false;
  parent.add(root);
  const ink = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: { strength: { value: 0 } },
    vertexShader: `attribute float edge; varying float vEdge;
      void main(){vEdge=edge;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying float vEdge;uniform float strength;
      void main(){float x=abs(vEdge); float core=1.-smoothstep(.05,.22,x);
        float aura=pow(1.-x,2.);vec3 ink=mix(vec3(.24,.19,1.),vec3(.80,1.,1.),core);
        gl_FragColor=vec4(ink,(core+.64*aura)*(1.-smoothstep(.8,1.,x))*strength);}`,
  });
  const states = Array.from({ length: 5 }, (_, pose) => {
    const pos: number[] = [],
      edge: number[] = [],
      indices: number[] = [];
    paths.forEach((path, k) => {
      const start = pos.length / 3;
      let count = 0;
      for (let i = 0; i < path.length - 1; i++) {
        const from = new THREE.Vector3(...path[i]),
          to = new THREE.Vector3(...path[i + 1]);
        const steps = Math.max(3, Math.ceil(from.distanceTo(to) / 0.018));
        for (let j = i === 0 ? 0 : 1; j <= steps; j++) {
          const t = j / steps,
            v = from.clone().lerp(to, t),
            seed = pose * 811 + k * 71 + i * 23 + j * 53;
          const jitter = Math.sin(t * Math.PI) * 0.014;
          v.x += Math.sin(seed * 7.31) * jitter;
          v.y += Math.sin(seed * 4.83) * jitter;
          const dir = to.clone().sub(from).normalize(),
            w = k < 4 ? 0.009 : 0.005;
          pos.push(v.x - dir.y * w, v.y + dir.x * w, v.z, v.x + dir.y * w, v.y - dir.x * w, v.z);
          edge.push(-1, 1);
          if (count > 0) {
            const a = start + count * 2;
            indices.push(a - 2, a - 1, a, a - 1, a + 1, a);
          }
          count++;
        }
      }
    });
    const geom = new THREE.BufferGeometry();
    geom.setIndex(indices);
    geom.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geom.setAttribute("edge", new THREE.Float32BufferAttribute(edge, 1));
    const m = new THREE.Mesh(geom, ink);
    m.raycast = () => {};
    root.add(m);
    resources.push(geom);
    return m;
  });
  const data = new Uint8Array(32 * 32 * 4);
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 32; x++) {
      const i = (y * 32 + x) * 4,
        r = Math.hypot((x - 15.5) / 15.5, (y - 15.5) / 15.5);
      data.set([255, 255, 255, Math.round(178 * Math.max(0, 1 - r) ** 2)], i);
    }
  const texture = new THREE.DataTexture(data, 32, 32);
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  const bloom = new THREE.SpriteMaterial({
    map: texture,
    color: 0x7682ff,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  const bounce = new THREE.Sprite(bloom);
  bounce.position.set(-0.15, 0.245, -0.16);
  bounce.scale.set(0.47, 0.52, 1);
  bounce.raycast = () => {};
  root.add(bounce);
  resources.push(ink, bloom, texture);
  return (time: number, reduced: boolean) => {
    energize(time,reduced);
    root.visible = time >= 0 && time < .55;
    if (!root.visible) return;
    const envelope = THREE.MathUtils.smoothstep(time, 0, .11) * (1 - THREE.MathUtils.smoothstep(time, .25, .55));
    const index = reduced ? 1 : Math.min(4, Math.floor(time / .09));
    states.forEach((m, i) => {
      m.visible = i === index;
    });
    ink.uniforms.strength.value = envelope * (reduced ? 0.48 : 1.35);
    bloom.opacity = envelope * (reduced ? 0.18 : 0.55);
  };
}
