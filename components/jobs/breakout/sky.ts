import * as THREE from "three";
import type { Resource } from "./weapons";

/** A directional sky photograph with natural cloud scale and horizon perspective. */
export function createSky(scene: THREE.Object3D, resources: Resource[], compact = false) {
  let disposed = false;
  resources.push({ dispose() { disposed = true; } });
  const texture = { value: null as THREE.Texture | null };
  const loaded = { value: 0 };
  const time = { value: 0 };
  const geometry = new THREE.SphereGeometry(1, compact ? 40 : 56, compact ? 24 : 32);
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, toneMapped: false, fog: false,
    uniforms: {
      uSky: texture,
      uLoaded: loaded,
      uTime: time,
      uZenith: { value: new THREE.Color(0x227ee6) },
      uHorizon: { value: new THREE.Color(0xb2d7ef) },
    },
    vertexShader: `
      varying vec3 vSkyDirection;
      void main(){
        vSkyDirection=position;
        // A sky is effectively infinitely far away: rotate with the view but
        // never slide or zoom as the player crosses the office wall.
        vec4 clip=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
        gl_Position=clip.xyww;
      }
    `,
    fragmentShader: `
      varying vec3 vSkyDirection;
      uniform sampler2D uSky;
      uniform float uLoaded,uTime;
      uniform vec3 uZenith,uHorizon;
      vec3 skyProjection(vec2 uv,vec3 clearSky){
        float vertical=smoothstep(0.,.045,uv.y)*(1.-smoothstep(.86,1.,uv.y));
        return mix(clearSky,texture2D(uSky,clamp(uv,.001,.999)).rgb,vertical*uLoaded);
      }
      void main(){
        vec3 direction=normalize(vSkyDirection);
        float elevation=max(direction.y,0.);
        vec3 clearSky=mix(uHorizon,uZenith,1.-exp(-elevation*5.));
        // Slowly advect the photographic clouds through the stationary sky.
        // A bounded directional drift preserves cloud proportions and the
        // horizon, with no texture wrapping or sudden animation restart.
        float drift=sin(uTime*.02)*.12;
        float c=cos(drift),s=sin(drift);
        vec3 cloudDirection=vec3(c*direction.x-s*direction.z,direction.y,s*direction.x+c*direction.z);
        // Overlapping cardinal projections cover every pan direction. The
        // forward view keeps its existing photo scale; side views no longer
        // run off that photograph into a vertical strip of plain blue.
        float front=max(abs(cloudDirection.z),.001);
        float side=max(abs(cloudDirection.x),.001);
        vec2 zUv=vec2(.5-cloudDirection.x*sign(cloudDirection.z)/front/3.14,cloudDirection.y/front/1.116);
        vec2 xUv=vec2(.5+cloudDirection.z*sign(cloudDirection.x)/side/3.14,cloudDirection.y/side/1.116);
        float azimuth=atan(side,front);
        float sideBlend=smoothstep(.64,.93,azimuth);
        vec3 photographic=mix(skyProjection(zUv,clearSky),skyProjection(xUv,clearSky),sideBlend);
        gl_FragColor=vec4(photographic,1.);
        #include <colorspace_fragment>
      }
    `,
  });
  resources.push(geometry, material);
  const sky = new THREE.Mesh(geometry, material);
  sky.name = "XP daylight sky";
  sky.frustumCulled = false;
  sky.renderOrder = -1000;
  scene.add(sky);
  const ready = new THREE.TextureLoader().loadAsync("/images/jobs-breakout/xp-daylight-sky.webp").then(map => {
    if (disposed) { map.dispose(); return; }
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = compact ? 2 : 4;
    resources.push(map);
    texture.value = map;
    loaded.value = 1;
    return map;
  });
  return { ready, update(seconds: number, visible = true) { time.value = seconds; sky.visible = visible; } };
}
