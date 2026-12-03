import * as THREE from "three";

/** Subtle world-space finish that stays aligned when a wall becomes fragments. */
export function applyOfficeFinish(material: THREE.MeshStandardMaterial, kind: "plaster" | "ceiling" | "laminate" = "plaster") {
  const strength = kind === "ceiling" ? .075 : kind === "plaster" ? .035 : .018;
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vOfficeSurface;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vec4 officePosition=vec4(position,1.);
        #ifdef USE_INSTANCING
          officePosition=instanceMatrix*officePosition;
        #endif
        vOfficeSurface=(modelMatrix*officePosition).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vOfficeSurface;
        float officeHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
        float officeNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
          return mix(mix(officeHash(i),officeHash(i+vec2(1.,0.)),f.x),mix(officeHash(i+vec2(0.,1.)),officeHash(i+1.),f.x),f.y);}
      `)
      .replace("#include <color_fragment>", `#include <color_fragment>
        vec2 surfaceUv=vec2(vOfficeSurface.x+vOfficeSurface.z,vOfficeSurface.y+vOfficeSurface.z);
        float grain=officeNoise(surfaceUv*95.);
        float fineVisibility=1.-smoothstep(.25,1.2,length(fwidth(surfaceUv*95.)));
        float mottling=officeNoise(surfaceUv*3.8);
        diffuseColor.rgb*=1.-${strength.toFixed(3)}*(mottling*.45+grain*fineVisibility*.55);
        ${kind === "ceiling" ? `
          // Painted grid seams, with solid tiles behind them: no sky can leak
          // through subpixel gaps when the camera moves beneath the ceiling.
          vec2 grid=abs(fract(vOfficeSurface.xz*.5+.5)-.5)*2.;
          float seam=min(grid.x,grid.y);
          diffuseColor.rgb*=mix(.61,1.,smoothstep(.005,.012+fwidth(seam),seam));
        ` : ""}
      `);
  };
  material.customProgramCacheKey = () => `office-finish-${kind}-v2`;
}
