import * as THREE from "three";
import { useOutdoorLighting as applyOutdoorLighting } from "./outdoor-material";

// The pigeon GLB faces +Z in bind space. Sculpt once before the flight bounds,
// folded pose and contact hulls are baked so all three share the same shape.
export function shapePigeon(geometry: THREE.BufferGeometry) {
  const p = geometry.getAttribute("position");
  const plumage = new Float32Array(p.count * 3);
  const smooth = THREE.MathUtils.smoothstep;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) * 1000,
      y = p.getY(i) * 1000,
      z = p.getZ(i) * 1000;
    plumage.set([x, y, z], i * 3);
    const core = 1 - smooth(Math.abs(x), 23, 47);
    const breast = core * smooth(z, -91, 7) * (1 - smooth(z, 30, 69)) * smooth(y, -56, -18);
    const neck = core * smooth(y, 4, 33) * (1 - smooth(y, 54, 72)) * smooth(z, -26, 8) * (1 - smooth(z, 40, 69));
    const head = core * smooth(y, 41, 62) * smooth(z, 19, 48) * (1 - smooth(z, 69, 84));
    const tail = 1 - smooth(z, -168, -75);
    const cheek = 1 + 0.235 * breast + 0.32 * neck + 0.22 * head;
    const crown = Math.max(0, 1 - ((z - 63) / 16) ** 2) * smooth(y, 74, 83);
    const throat = smooth(z, 25, 49) * (1 - smooth(z, 51, 71)) * smooth(y, -8, 15) * (1 - smooth(y, 35, 61));
    // Round the crop below the throat, tuck up the beak and fan the tail.
    p.setXYZ(
      i,
      x * (cheek + 0.12 * tail) * 0.001,
      (y -
        8 * breast * (1 - smooth(y, 0, 32)) +
        head * (y - 62) * 0.115 +
        1.4 * crown +
        tail * (2 - 4 * (x / 43) ** 2)) *
        0.001,
      (z +
        7.5 * breast * (1 - smooth(y, 15, 46)) +
        2.1 * throat +
        neck * 3 -
        head * 0.6 +
        Math.max(0, z - 73) * -0.23 +
        tail * (x / 14) ** 2 * 0.88) *
        0.001,
    );
  }
  geometry.setAttribute("plumage", new THREE.BufferAttribute(plumage, 3));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}

// Bind-space markings move with every feather, including the shared fallen mesh.
// Keep the dark wing bars and face detail from the original texture.
export function pigeonLight(shader: THREE.WebGLProgramParametersWithUniforms) {
  applyOutdoorLighting(shader);
  shader.vertexShader =
    "attribute vec3 plumage; varying vec3 vFeathers;\n" +
    shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvFeathers=plumage;");
  shader.fragmentShader =
    "varying vec3 vFeathers;\n" +
    shader.fragmentShader.replace(
      "#include <map_fragment>",
      `
    #include <map_fragment>
    vec3 p=vFeathers; float span=abs(p.x);
    float body=1.-smoothstep(24.,47.,span), face=smoothstep(47.,58.,p.y)*smoothstep(49.,64.,p.z);
    float bib=body*smoothstep(-25.,8.,p.z)*smoothstep(-8.,27.,p.y)*(1.-smoothstep(43.,69.,p.y));
    float feet=1.-smoothstep(-61.,-40.,p.y);
    vec3 grey=vec3(.43,.515,.64);
    float coatLum=dot(diffuseColor.rgb,vec3(.24,.64,.12));
    float chest=body*smoothstep(-136.,-78.,p.z)*(1.-smoothstep(4.,45.,p.y));
    vec3 feathers=diffuseColor.rgb*vec3(.69,.795,.96);
    feathers=mix(feathers,grey*(.26+.47*coatLum),chest*.93);
    // A tile of shingled coverts, narrowing to long overlapping primaries.
    float flight=smoothstep(48.,157.,span);
    vec2 q=mix(vec2(span*.68+p.y*.69,p.z-.38*p.y),vec2(p.z+.29*span,-span),flight);
    q/=mix(vec2(6.8,8.),vec2(11.,44.),flight);
    q+=vec2(.085*sin(q.y*1.7),.093*sin(q.x*2.43));
    vec2 cell=vec2(fract(q.x+floor(q.y)*.5)-.5,fract(q.y));
    float vane=abs(cell.x), edge=cell.y-vane*vane*1.65;
    float detail=1.-smoothstep(.18,.85,length(fwidth(q)));
    float barbs=sin(31.*(cell.y-.62*vane));
    float shine=1.-smoothstep(.0,.04,vane);
    float relief= .12*smoothstep(.05,.15,edge)*(1.-smoothstep(.15,.21,edge))
      -.134*(1.-smoothstep(.0,.075,abs(edge)))+.059*shine+.054*barbs;
    feathers*=1.+detail*relief;
    float sheen=clamp(.5+.46*sin(.089*p.y+.064*p.z+.48*sin(q.x*1.7)+2.*abs(dot(normalize(vNormal),normalize(vViewPosition)))),0.,1.);
    vec3 collar=mix(vec3(.138,.047,.202),vec3(.018,.218,.172),sheen);
    feathers=mix(feathers,(collar+vec3(.011,.019,.038))*(.36+1.65*coatLum+detail*relief),bib*.82);
    feathers=mix(feathers,diffuseColor.rgb,face);
    diffuseColor.rgb=mix(feathers,vec3(.34,.098,.089)*(.30+.87*coatLum),feet);
  `,
    );
}
