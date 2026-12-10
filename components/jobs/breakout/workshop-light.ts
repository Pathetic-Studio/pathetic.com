import * as THREE from "three";

const cabinets = new WeakMap<
  THREE.Group,
  { world: THREE.Matrix4; inverse: { value: THREE.Matrix4 }; lit: { value: number } }
>();
/** Two small practical lights in cabinet coordinates. Only the surfaces of the
 * diorama evaluate these lights. Detached pieces cross back into the office lighting. */
export function lightWorkshopMaterial(material: THREE.Material, cabinet: THREE.Group, fur = false) {
  let lights = cabinets.get(cabinet);
  if (!lights) {
    lights = { world: new THREE.Matrix4(), inverse: { value: new THREE.Matrix4() }, lit: { value: 1 } };
    cabinets.set(cabinet, lights);
  }
  const { world, inverse: toCabinet, lit: enabled } = lights;
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + (fur ? "/fur-lamp" : "/bench-lamp");
  material.onBeforeRender = () => {
    if (!world.equals(cabinet.matrixWorld)) toCabinet.value.copy(world.copy(cabinet.matrixWorld)).invert();
    enabled.value = cabinet.visible ? 1 : 0;
  };
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.uniforms.workshopInverse = toCabinet;
    shader.uniforms.workshopLit = enabled;
    shader.vertexShader =
      "uniform mat4 workshopInverse; varying vec3 vBenchP; varying vec3 vBenchN;\n" + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      "#include <project_vertex>",
      `#include <project_vertex>
      vBenchP=(workshopInverse * modelMatrix * vec4(transformed,1.)).xyz;
      vBenchN=normalize(mat3(workshopInverse) * inverseTransformDirection(normalMatrix * normal,viewMatrix));`,
    );
    shader.fragmentShader =
      "varying vec3 vBenchP; varying vec3 vBenchN; uniform float workshopLit; uniform mat4 workshopInverse;\n" +
      shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `
      vec3 N=normalize(vBenchN);
      vec3 keyRay=vec3(.104,.510,-.256)-vBenchP;
      float range2=max(.002,dot(keyRay,keyRay));
      vec3 L=normalize(keyRay);
      float cone=smoothstep(-.08,.80,dot(-L,normalize(vec3(-.20,-1.0,.20))));
      float diffuseLamp=clamp((dot(N,L)+.22)/1.22,0.,1.);
      float power=cone*(.52+.47/(.12+range2));
      vec3 screenRay=vec3(.166,.311,-.240)-vBenchP;
      float green=max(.0,dot(N,normalize(screenRay))) * smoothstep(-.035,.14,screenRay.x) * .026/(.025+dot(screenRay,screenRay));
      float sky=.25+.27*max(0.,N.y)+.24*max(0.,N.z);
      vec3 energy=sky*vec3(.59,.69,.76)+diffuseLamp*power*vec3(1.,.66,.36)+green*vec3(.10,.58,.20);
      vec3 localColour=diffuseColor.rgb*energy;
      #ifdef STANDARD
        vec3 viewDir=normalize((workshopInverse*vec4(cameraPosition,1.)).xyz-vBenchP);
        float gloss=pow(max(dot(N,normalize(viewDir+L)),0.),mix(60.,12.,roughnessFactor));
        localColour+=vec3(1.,.73,.45)*.14*power*gloss*diffuseLamp+reflectedLight.indirectSpecular*.10;
      #endif
      ${fur ? "localColour=diffuseColor.rgb*(vec3(.33)+.88*energy);" : ""}
      vec3 over=max(abs(vBenchP-vec3(0.,.35,-.28))-vec3(.50,.405,.32),vec3(0.));
      outgoingLight=mix(outgoingLight,localColour,workshopLit*(1.-smoothstep(.01,.12,length(over))));
      #include <opaque_fragment>`,
    );
  };
}
