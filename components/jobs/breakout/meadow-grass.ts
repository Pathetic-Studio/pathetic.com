import * as THREE from "three";
import type { Resource } from "./weapons";
import { bindVegetationBrush, vegetationBrushShader, type VegetationInfluence } from "./vegetation-influence";
import { useOutdoorLighting } from "./outdoor-material";

type GroundHeight = (x: number, z: number) => number;

// Height and both slope components share a single vertex texture fetch. It
// covers the walking bounds plus the wider grass layer on every side.
function samplePlantingSurface(heightAt: GroundHeight) {
  const cols = 256, rows = 224, step = .7, left = -88, back = -106;
  const heights = new Float32Array(cols * rows);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) heights[row * cols + col] = heightAt(left + col * step, back + row * step);
  }
  const data = new Uint16Array(cols * rows * 4);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const i = row * cols + col;
      const dx = (heights[row * cols + Math.min(col + 1, cols - 1)] - heights[row * cols + Math.max(col - 1, 0)]) / (2 * step);
      const dz = (heights[Math.min(row + 1, rows - 1) * cols + col] - heights[Math.max(row - 1, 0) * cols + col]) / (2 * step);
      data[i * 4] = THREE.DataUtils.toHalfFloat(heights[i]);
      data[i * 4 + 1] = THREE.DataUtils.toHalfFloat(dx);
      data[i * 4 + 2] = THREE.DataUtils.toHalfFloat(dz);
    }
  }
  const texture = new THREE.DataTexture(data, cols, rows, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  const u = 1 / (cols * step), v = 1 / (rows * step);
  return { texture, uv: new THREE.Vector4(u, v, .5 / cols - left * u, .5 / rows - back * v) };
}

function createBladeField(compact: boolean) {
  const geometry = new THREE.InstancedBufferGeometry();
  // Each crown has a long leaf and a shorter, separately angled leaf.
  // X is the width across a leaf, Y is its height, and Z selects the leaf.
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([
    -.5, 0, 0,  .5, 0, 0,  -.36, .56, 0,  .36, .56, 0,  0, 1, 0,
    -.5, 0, 1,  .5, 0, 1,  -.36, .56, 1,  .36, .56, 1,  0, 1, 1,
  ], 3));
  geometry.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4, 5, 6, 7, 7, 6, 8, 7, 8, 9,
    // Two triangular silhouettes suffice when the leaves are seen through the office wall.
    0, 1, 4, 5, 6, 9]);
  geometry.setDrawRange(0, 18);
  geometry.computeVertexNormals();

  const layers = [
    { side: compact ? 112 : 150, span: compact ? 12 : 15, height: 1 },
    { side: compact ? 76 : 102, span: compact ? 31 : 36, height: 1.15 },
  ];
  const count = layers.reduce((total, layer) => total + layer.side * layer.side, 0);
  const roots = new Float32Array(count * 4), leaves = new Float32Array(count * 4);
  let seed = 83253, i = 0;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return (seed >>> 0) / 4294967296; };
  for (const { side, span, height } of layers) {
    const step = span / side;
    for (let row = 0; row < side; row++) for (let col = 0; col < side; col++, i++) {
      const x = (col + random()) * step, z = (row + random()) * step;
      const length = height * (.09 + random() * .14);
      const angle = random() * Math.PI * 2;
      roots.set([x, z, span, length], i * 4);
      leaves.set([Math.cos(angle), Math.sin(angle), random(), .4 + random() * .65], i * 4);
    }
  }
  geometry.setAttribute("plant", new THREE.InstancedBufferAttribute(roots, 4));
  geometry.setAttribute("leaf", new THREE.InstancedBufferAttribute(leaves, 4));
  geometry.instanceCount = count;
  return geometry;
}

/** Anchored, curved leaves provide close detail over the continuous photographic turf. */
export function createMeadowGrass(scene: THREE.Object3D, resources: Resource[], compact: boolean, heightAt: GroundHeight, influence?: VegetationInfluence) {
  const geometry = createBladeField(compact), ground = samplePlantingSurface(heightAt);
  const time = { value: 0 };
  const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  material.onBeforeCompile = shader => {
    shader.uniforms.uTime = time;
    shader.uniforms.uPlanting = { value: ground.texture };
    shader.uniforms.uPlantingUv = { value: ground.uv };
    bindVegetationBrush(shader, influence);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
        attribute vec4 plant,leaf;
        uniform sampler2D uPlanting;
        uniform vec4 uPlantingUv;
        uniform float uTime;
        varying vec3 vLeafColor;
        ${vegetationBrushShader}`)
      .replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>
        // A blade only changes world cell once it has faded completely out of
        // range. Walking, scrolling and camera travel never slide visible roots.
        vec2 forward=-vec2(viewMatrix[0][2],viewMatrix[2][2]);
        vec2 fieldCentre=cameraPosition.xz+forward*(plant.z*.21);
        vec2 root=plant.xy-plant.z*floor((plant.xy-fieldCentre)/plant.z+.5);
        vec2 surfaceUv=root*uPlantingUv.xy+uPlantingUv.zw;
        vec3 ground=texture2D(uPlanting,surfaceUv).rgb;
        float sister=position.z;
        float spread=sister*(1.02+leaf.z*2.65);
        vec2 shoot=mat2(cos(spread),sin(spread),-sin(spread),cos(spread))*leaf.xy;
        vec2 grain=vec2(sin(root.y*.72+root.x*.31),cos(root.x*.59-root.y*.23));
        vec2 direction=normalize(shoot+grain*.46);
        vec2 across=vec2(direction.y,-direction.x);
        vec2 facing=.19*direction+.28*position.x*across;
        objectNormal=normalize(vec3(-ground.y-facing.x,1.,-ground.z-facing.y));`)
      .replace("#include <begin_vertex>", `float distanceInLayer=length(root-fieldCentre)*2./plant.z;
        float cover=1.-smoothstep(.64,.98,distanceInLayer);
        float outsideOffice=max(abs(root.x)-6.08,abs(root.y)-6.08);
        cover*=smoothstep(0.,.75,outsideOffice);
        vec2 border=min(surfaceUv,1.-surfaceUv);
        cover*=smoothstep(.002,.018,min(border.x,border.y));
        float h=plant.w*cover*mix(1.,.52+.29*leaf.z,sister);
        float t=position.y;
        vec2 wind=vec2(.86,.38)*sin(uTime*1.28+root.y*.75+root.x*.48);
        float width=(.079+.043*leaf.z)*position.x;
        vec2 horizontal=h*(across*(width+t*t*(leaf.z-.5)*.24)+direction*(leaf.w*t*t+.08*sister)+wind*.08*t*t);
        vec3 blade=vec3(horizontal.x,h*t,horizontal.y);
        vec2 brush=meadowBrush(root);
        float tilt=length(brush);
        if(tilt>.001){
          vec2 axis=brush/tilt;
          float along=dot(axis,blade.xz),s=sin(tilt),c=cos(tilt);
          blade.xz+=axis*(along*(c-1.)+blade.y*s);
          blade.y=blade.y*c-along*s;
        }
        blade.y+=dot(ground.yz,blade.xz);
        vec3 transformed=vec3(root.x,ground.x-.007,root.y)+blade;
        vec3 pigment=mix(vec3(.062,.149,.031),vec3(.182,.29,.062),mix(leaf.z,.85-leaf.z*.67,sister));
        vLeafColor=pigment*mix(.46,1.14,t)*(.98+.2*position.x);
      `);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLeafColor;")
      .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb*=vLeafColor;")
      .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal*=faceDirection;nonPerturbedNormal=normal;");
    useOutdoorLighting(shader);
  };
  material.customProgramCacheKey = () => "meadow-blades";
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "Meadow grass blades";
  mesh.receiveShadow = true; mesh.frustumCulled = false;
  resources.push(geometry, material, ground.texture);
  scene.add(mesh);
  return { update(t: number, visible: boolean, distant: boolean) {
    time.value = t; mesh.visible = visible;
    geometry.setDrawRange(distant ? 18 : 0, distant ? 6 : 18);
  } };
}
