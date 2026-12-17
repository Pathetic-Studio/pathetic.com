import * as THREE from "three";
import { ImprovedNoise } from "three/examples/jsm/math/ImprovedNoise.js";
import { createSky } from "./sky";
import { createMeadowGrass } from "./meadow-grass";
import { createMeadowFlowers } from "./meadow-flowers";
import type { Resource } from "./weapons";
import { createVegetationInfluence } from "./vegetation-influence";

const terrainNoise = new ImprovedNoise();

/** The established forward hills and the low corridor out of the office. */
function forwardTerrainHeight(x: number, z: number) {
  const d = -z;
  // Meet the office threshold without a broad, level apron. Blend back into
  // the established terrain before the first hills so their contours stay put.
  const nearEntrance = 1 - THREE.MathUtils.smoothstep(d, 16, 28);
  const blend = THREE.MathUtils.lerp(THREE.MathUtils.smoothstep(d, 5.8, 18), THREE.MathUtils.smoothstep(d, 6, 13.5), nearEntrance);
  const wx = x + terrainNoise.noise(x * .006, .9, d * .006) * 28;
  const wd = d + terrainNoise.noise(x * .004, 4.1, d * .005) * 24;
  const broad = terrainNoise.noise(wx * .012, .7, wd * .012);
  const crossing = terrainNoise.noise(wx * .024, 5.1, wd * .02);
  const close = terrainNoise.noise(x * .067, 8.3, d * .055);
  const amplitude = 2.8 + 12 * THREE.MathUtils.smoothstep(d, 20, 240);
  const far = THREE.MathUtils.smoothstep(d, 160, 330) * 7;
  const pathX = Math.sin(d * .008) * 10;
  const corridor = 1 - .85 * Math.exp(-(((x - pathX) / (8 + Math.max(0, d) * .08)) ** 2))
    * (1 - THREE.MathUtils.smoothstep(d, 45, 120));
  const height = 1.4 + (broad + .3) * amplitude + crossing * 2.4 + close * .24 + far;
  const softened = (height + Math.sqrt(height * height + .7)) * .5;
  const foothill = d > 100 ? THREE.MathUtils.smoothstep(d, 100, 155)
    * (terrainNoise.noise(wx * .035 + 7, 3.8, wd * .028) * 1.7
      + terrainNoise.noise(wx * .071 + 12, 6.2, wd * .057) * .35) : 0;
  let mountains = 0;
  if (d > 135) {
    // Offset oblique contour fields place the valley left of the view and
    // let longer shoulders overlap across it, rather than framing its centre.
    const mx = wx + wd * .4 + 300, md = wd - wx * .4;
    const rolling = terrainNoise.noise(mx * .008 + 9, 3.6, md * .006);
    const shoulder = terrainNoise.noise(mx * .016 + 4, 8.2, md * .011);
    mountains = THREE.MathUtils.smoothstep(d, 135, 265) * (14 + rolling * 25 + shoulder * 7)
      + THREE.MathUtils.smoothstep(d, 245, 335)
        * (8 + terrainNoise.noise((x + 300) * .012 + 5, 2.4, d * .004 - x * .001) * 12);
  }
  const entranceDetail = terrainNoise.noise(x * .27 + 4.8, 1.7, d * .24) * .11
    * THREE.MathUtils.smoothstep(d, 6, 10) * nearEntrance;
  return (softened + foothill + mountains) * corridor * blend + entranceDetail;
}

/** Shared by the terrain mesh, vegetation, camera and objects landing in the field. */
export function terrainHeight(x: number, z: number) {
  const forward = forwardTerrainHeight(x, z);
  if (Math.abs(x) <= 245 && z >= -337 && z <= 8) return forward;
  const radius = Math.hypot(x, z);
  const outside = Math.hypot(
    Math.max(0, Math.abs(x) - 245),
    Math.max(0, z - 8, -337 - z),
  );
  // The office's narrow threshold ramp must not extend as a cliff through the
  // side hills. Use distance from the rectangle, not distance along a ray from
  // its centre: the shallow rear edge otherwise amplifies 2m into a tall ridge.
  const wrap = THREE.MathUtils.smoothstep(outside, 0, 140)
    * (1 - THREE.MathUtils.smoothstep(-z / radius, .25, .7));
  return THREE.MathUtils.lerp(forward, forwardTerrainHeight(x, -radius), wrap);
}

export const LANDSCAPE_ARRIVAL_Z = -10.5;
export const LANDSCAPE_STAR_Z = -19;
export const LANDSCAPE_EYE_HEIGHT = 1.9;

/** Preserve the forward mesh and join a regular coarse grid around its edges. */
export function createTerrainSurface(compact: boolean) {
  const nx = compact ? 148 : 236, nz = compact ? 128 : 210;
  const grid = new THREE.PlaneGeometry(1, 1, nx, nz);
  const positions: number[] = [], indices = Array.from(grid.index!.array);
  const coreX = Array.from({ length: nx + 1 }, (_, col) => {
    const u = col / nx * 2 - 1;
    return Math.sign(u) * Math.pow(Math.abs(u), 1.65) * 245;
  });
  const coreZ = Array.from({ length: nz + 1 }, (_, row) => 8 - Math.pow(row / nz, 1.4) * 345);
  for (const z of coreZ) for (const x of coreX) positions.push(x, terrainHeight(x, z) - .025, z);
  // PlaneGeometry's winding faces down after mapping Y to world Z.
  for (let i = 0; i < indices.length; i += 3) [indices[i], indices[i + 2]] = [indices[i + 2], indices[i]];
  grid.dispose();

  // A radial skirt creates long, thin corner triangles whose planes turn a
  // smooth height field into vertical creases. Rectangular cells retain stable
  // slope normals and share the original boundary vertices without seams.
  const spacing = compact ? 20 : 16;
  const sideCount = Math.ceil((650 - 245) / spacing);
  const side = Array.from({ length: sideCount }, (_, i) => 245 + (i + 1) / sideCount * (650 - 245));
  const rear = [10, 14, 20, 28, 38, 53, 73, 98];
  const rearCount = Math.ceil((650 - rear[rear.length - 1]) / spacing);
  for (let i = 1; i <= rearCount; i++) rear.push(98 + i / rearCount * (650 - 98));
  const farCount = Math.ceil((650 - 337) / 20);
  const far = Array.from({ length: farCount }, (_, i) => -337 - (i + 1) / farCount * (650 - 337));
  const xs = [...[...side].reverse().map(x => -x), ...coreX, ...side];
  const zs = [...[...rear].reverse(), ...coreZ, ...far];
  const width = xs.length, vertexMap = new Uint32Array(width * zs.length);
  for (let row = 0; row < zs.length; row++) for (let col = 0; col < width; col++) {
    const coreRow = row - rear.length, coreCol = col - side.length;
    const existing = coreRow >= 0 && coreRow <= nz && coreCol >= 0 && coreCol <= nx;
    const index = existing ? coreRow * (nx + 1) + coreCol : positions.length / 3;
    if (!existing) positions.push(xs[col], terrainHeight(xs[col], zs[row]) - .025, zs[row]);
    vertexMap[row * width + col] = index;
  }
  for (let row = 0; row < zs.length - 1; row++) for (let col = 0; col < width - 1; col++) {
    if (row >= rear.length && row < rear.length + nz && col >= side.length && col < side.length + nx) continue;
    const a = vertexMap[row * width + col], b = vertexMap[row * width + col + 1];
    const c = vertexMap[(row + 1) * width + col], d = vertexMap[(row + 1) * width + col + 1];
    indices.push(a, b, c, b, d, c);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices); geometry.computeVertexNormals(); geometry.computeBoundingSphere();
  const heights = geometry.getAttribute("position");
  const interval = (values: number[], value: number, direction: number) => {
    let lo = 0, hi = values.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >>> 1;
      if (value * direction < values[mid] * direction) hi = mid;
      else lo = mid;
    }
    return lo;
  };
  // Plant distant flowers on the actual triangle plane. Sampling the smooth
  // source field alone can leave small heads floating above coarse hill cells.
  const heightAt = (x: number, z: number) => {
    const col = interval(xs, x, 1), row = interval(zs, z, -1);
    const u = THREE.MathUtils.clamp((x - xs[col]) / (xs[col + 1] - xs[col]), 0, 1);
    const v = THREE.MathUtils.clamp((zs[row] - z) / (zs[row] - zs[row + 1]), 0, 1);
    const a = heights.getY(vertexMap[row * width + col]);
    const b = heights.getY(vertexMap[row * width + col + 1]);
    const c = heights.getY(vertexMap[(row + 1) * width + col]);
    const d = heights.getY(vertexMap[(row + 1) * width + col + 1]);
    return u + v <= 1 ? a * (1 - u - v) + b * u + c * v : d * (u + v - 1) + b * (1 - v) + c * (1 - u);
  };
  return { geometry, heightAt };
}

export function createTerrainGeometry(compact: boolean) { return createTerrainSurface(compact).geometry; }

const meadowNoise = `
  float hash21(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
  float noise21(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash21(i),hash21(i+vec2(1.,0.)),f.x),mix(hash21(i+vec2(0.,1.)),hash21(i+1.),f.x),f.y);}
`;

// Cloud shadows, hillside tints and slope variation span many metres. Compute
// them at terrain vertices and leave the individual leaves to the pixel shader.
const meadowToneShader = `
  uniform float uTime;
  vec4 meadowTone(vec3 p,vec3 n){
    float field=noise21(p.xz*.047);
    float cloud=.91+.09*smoothstep(.28,.66,noise21(p.xz*.021+vec2(uTime*.005,0.)));
    float canopy=1.+.12*smoothstep(12.,36.,-p.z)*(1.-smoothstep(90.,160.,-p.z));
    vec3 tint=mix(vec3(.84,1.06,.94),vec3(1.06,1.,.84),field)*canopy*cloud;
    float distant=smoothstep(85.,200.,-p.z);
    if(distant>0.){
      float broad=noise21(p.xz*.013+vec2(11.3,19.8));
      float fold=noise21(vec2(p.x*.022+p.z*.009,p.z*.061)+vec2(4.8,9.2));
      vec3 base=mix(vec3(.78,.97,.91),vec3(.98,1.04,.8),broad);
      vec3 varied=mix(vec3(.62,.86,.72),vec3(1.04,1.08,.84),broad)*(.78+fold*.34);
      float facing=dot(n,normalize(vec3(-34.,58.,51.)));
      vec3 hills=mix(base,varied,smoothstep(100.,190.,-p.z))*(.82+.24*smoothstep(.4,.9,facing));
      tint*=mix(vec3(1.),hills,distant);
    }
    return vec4(tint,.8+field*.17);
  }
`;

const grassColorShader = `
  uniform sampler2D uTurf;
  uniform sampler2D uLeafBed;
  const float turfScale=.63;
  const mat2 turfRotation=mat2(.7986,-.6018,.6018,.7986);
  vec2 secondTurfUv(vec2 uv){return turfRotation*uv*.83+vec2(.317,.713);}
  vec3 turfSample(vec2 uv,float blend){
    vec3 a=texture2D(uTurf,uv).rgb;
    vec3 b=texture2D(uTurf,secondTurfUv(uv)).rgb;
    return mix(a,b,blend);
  }
  vec3 meadowColor(vec3 p,vec3 n,float blend,float canopyDetail,float viewDistance){
    vec3 weights=pow(abs(n),vec3(6.));weights/=dot(weights,vec3(1.));
    vec3 color=turfSample(p.xz*turfScale,blend)*weights.y;
    if(weights.x>.005)color+=turfSample(p.zy*turfScale,blend)*weights.x;
    if(weights.z>.005)color+=turfSample(p.xy*turfScale,blend)*weights.z;
    // Longer, overlapping leaves supply the shadows between nearby stems.
    // Keep the colour of the scanned turf across the meadow.
    float nearLeaves=1.-smoothstep(20.,55.,viewDistance);
    if(nearLeaves>0.){
      vec3 leaves=texture2D(uLeafBed,turfRotation*p.xz*.32).rgb;
      float leafLight=dot(leaves,vec3(.2126,.7152,.0722));
      color*=mix(1.,clamp(leafLight/.18,.28,2.3),nearLeaves*.6);
    }
    // Individual blades disappear into the mip average beyond the near field.
    // A fixed, larger grass-group scale keeps the same photographic texture
    // visible on the hills and under the fading instanced grass. Fixed UVs at
    // each scale avoid the sliding/stretching of distance-scaled coordinates.
    if(canopyDetail>0.){
      vec3 canopy=texture2D(uTurf,p.xz*.045+vec2(.317,.713)).rgb;
      float canopyLight=dot(canopy,vec3(.2126,.7152,.0722));
      canopy*=clamp(.72+canopyLight*2.8,.78,1.22);
      color=mix(color,canopy,canopyDetail*.84);
    }
    float luminance=dot(color,vec3(.2126,.7152,.0722));
    vec3 meadow=mix(color,vec3(luminance),.04)*vec3(.82,1.14,.98);
    float fieldTexture=noise21(p.xz*.64)*.13+noise21(p.xz*2.4)*.07;
    return meadow*vMeadowTone.rgb*(vMeadowTone.a+fieldTexture);
  }
`;

export function createLandscape(scene: THREE.Scene, resources: Resource[], compact: boolean) {
  const root = new THREE.Group();
  root.name = "Landscape";
  scene.add(root);
  const influence = createVegetationInfluence(terrainHeight);
  let meadow: ReturnType<typeof buildMeadow> | undefined;
  function prepare() {
    if (!meadow) {
      meadow = buildMeadow(root, resources, compact, influence);
      meadow.update(0, false);
    }
    return meadow;
  }
  return {
    root,
    get ready() { return prepare().ready; },
    resetInfluence: influence.reset,
    influenceSnapshot: influence.snapshot,
    update(...args: Parameters<ReturnType<typeof buildMeadow>["update"]>) {
      if (args[1] !== false) prepare();
      meadow?.update(...args);
    },
  };
}

function buildMeadow(root: THREE.Group, resources: Resource[], compact: boolean, influence: ReturnType<typeof createVegetationInfluence>) {
  const track = <T extends Resource>(resource: T) => { resources.push(resource); return resource; };
  const time = { value: 0 };
  let disposed = false;
  track({ dispose() { disposed = true; } });
  const initialTexel = (r: number, g: number, b: number, color: boolean) => {
    const texture = track(new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1));
    texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.needsUpdate = true;
    return { value: texture as THREE.Texture };
  };
  const turf = initialTexel(100, 130, 57, true);
  const turfNormal = initialTexel(128, 128, 255, false);
  const leafBed = initialTexel(118, 118, 118, true);
  const loadTurf = (path: string, uniform: typeof turf, color: boolean) => new THREE.TextureLoader().loadAsync(path).then(texture => {
    if (disposed) { texture.dispose(); return; }
    texture.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = compact ? 4 : 8;
    uniform.value = track(texture);
    return texture;
  });
  const turfReady = [
    loadTurf("/images/jobs-breakout/meadow-grass-color.webp", turf, true),
    loadTurf("/images/jobs-breakout/meadow-grass-normal.webp", turfNormal, false),
    loadTurf("/images/jobs-breakout/meadow-turf.webp", leafBed, true),
  ];
  const terrain = createTerrainSurface(compact);
  const geometry = track(terrain.geometry);
  const material = track(new THREE.MeshLambertMaterial());
  material.onBeforeCompile = shader => {
    shader.uniforms.uTime = time; shader.uniforms.uTurf = turf; shader.uniforms.uTurfNormal = turfNormal; shader.uniforms.uLeafBed = leafBed;
    const meadowVaryings = "varying vec3 vMeadow,vMeadowNormal; varying vec4 vMeadowTone;";
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>\n${meadowVaryings}\n${meadowNoise}\n${meadowToneShader}`)
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvMeadow=position;vMeadowNormal=normal;vMeadowTone=meadowTone(position,normal);");
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>\n${meadowVaryings}\nuniform sampler2D uTurfNormal;\n${meadowNoise}\n${grassColorShader}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        // Vary which turf sample dominates. The UVs stay fixed to the ground,
        // and both colour and relief follow the same blades when the view moves.
        float turfBlend=.06+.88*smoothstep(.28,.73,noise21(vMeadow.xz*.38+vec2(7.1,2.3)));
        float viewDistance=distance(cameraPosition,vMeadow);
        float distantRelief=smoothstep(32.,94.,viewDistance)*smoothstep(20.,70.,-vMeadow.z);
        diffuseColor.rgb=meadowColor(vMeadow,normalize(vMeadowNormal),turfBlend,distantRelief,viewDistance);
      `)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        vec3 meadowN=normalize(vMeadowNormal);
        vec3 meadowT=normalize(cross(meadowN,vec3(0.,0.,1.)));
        vec3 meadowB=cross(meadowT,meadowN);
        vec2 turfUv=vMeadow.xz*turfScale;
        vec3 normalA=texture2D(uTurfNormal,turfUv).xyz*2.-1.;
        vec3 normalB=texture2D(uTurfNormal,secondTurfUv(turfUv)).xyz*2.-1.;
        vec2 slopes=mix(normalA.xy/max(normalA.z,.3),normalB.xy*turfRotation/max(normalB.z,.3),turfBlend);
        vec3 turfSlope=(meadowT*slopes.x+meadowB*slopes.y)*.34;
        // Preserve the lighting normal of the actual hill. The fine grass map
        // supplies local leaf detail; it must not replace the hill's curvature.
        normal=normalize(normal+mat3(viewMatrix)*turfSlope);
        if(distantRelief>0.){
          // Reuse the same photographic normal map at grass-group scale so
          // distant mip levels retain relief after individual blades disappear.
          // Fixed world coordinates avoid swimming or stretching during travel.
          vec3 grassGroups=texture2D(uTurfNormal,vMeadow.xz*.045+vec2(.317,.713)).xyz*2.-1.;
          vec3 groupSlope=(meadowT*grassGroups.x+meadowB*grassGroups.y)*(.7/max(grassGroups.z,.35));
          normal=normalize(normal+mat3(viewMatrix)*groupSlope*distantRelief);
          diffuseColor.rgb*=mix(1.,.94+.06*grassGroups.z,distantRelief);
        }
      `);
  };
  material.customProgramCacheKey = () => "continuous-meadow-canopy-v3";
  const ground = new THREE.Mesh(geometry, material); ground.castShadow = ground.receiveShadow = true; ground.name = "Rolling mountain terrain"; root.add(ground);

  const sky = createSky(root, resources, compact);
  const grass = createMeadowGrass(root, resources, compact, terrain.heightAt, influence.uniforms);
  const flowers = createMeadowFlowers(root, resources, compact, terrain.heightAt, influence.uniforms);
  return {
    ready: Promise.all([sky.ready, ...turfReady]).catch(error => {
      if (!disposed) console.warn("Could not load a meadow texture", error);
      return [];
    }),
    update(t: number, visible = true, pointer: THREE.Ray | null = null, dt = 1 / 60, pointerRevision = 0, previousPointerRay: THREE.Ray | null = null, distantView = false) {
      time.value = t;
      ground.visible = visible;
      influence.update(t, dt, visible ? pointer : null, pointerRevision, previousPointerRay);
      grass.update(t, visible, distantView);
      flowers.group.visible = visible; flowers.setDistantView(distantView);
      sky.update(t, visible);
    },
  };
}
