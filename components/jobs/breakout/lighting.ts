import * as THREE from "three";
import type { Resource } from "./weapons";

// Keep actual fixtures and light emitters together, including the visible front pair.
export const OFFICE_LIGHT_PANELS = [
  [-3, -5], [3, -5], [-3, 1], [3, 1],
] as const;
export const OFFICE_CEILING_HEIGHT = 4.85;
const PANEL_EMITTER_HEIGHT = OFFICE_CEILING_HEIGHT - .075;
const PANEL_EMITTER_SIZE = 1.9;
// Preserve the previous fluorescent flux across a larger square diffuser.
const PANEL_RADIANCE = 22 * (1.5 * .65) / (PANEL_EMITTER_SIZE * PANEL_EMITTER_SIZE);

/** Fluorescent downlighting indoors, with a separate cached daylight shadow outside. */
export function createBreakoutLighting(scene: THREE.Scene, resources: Resource[], compact: boolean) {
  const ready = compact ? undefined : import("three/examples/jsm/lights/RectAreaLightUniformsLib.js")
    .then(({ RectAreaLightUniformsLib }) => RectAreaLightUniformsLib.init());
  const hemisphere = new THREE.HemisphereLight(0xe7e8dc, 0x9e9a88, .55);
  const roomShadow = new THREE.SpotLight(0xfff5e4, 38, 16, 1.08, .8, 2);
  roomShadow.position.set(OFFICE_LIGHT_PANELS[2][0], PANEL_EMITTER_HEIGHT, OFFICE_LIGHT_PANELS[2][1]); roomShadow.target.position.set(0, .45, -1.9);
  roomShadow.castShadow = true;
  roomShadow.shadow.mapSize.set(compact ? 512 : 1024, compact ? 512 : 1024);
  roomShadow.shadow.camera.near = .06; roomShadow.shadow.camera.far = 16;
  roomShadow.shadow.bias = -.0001; roomShadow.shadow.normalBias = .012; roomShadow.shadow.radius = 3;
  roomShadow.shadow.autoUpdate = false;
  const sun = new THREE.DirectionalLight(0xfff4df, 2.2);
  sun.position.set(-34, 58, 26); sun.target.position.set(0, 0, -25);
  sun.castShadow = true;
  sun.shadow.mapSize.set(compact ? 768 : 1536, compact ? 768 : 1536);
  const extent = compact ? 48 : 65;
  sun.shadow.camera.left = sun.shadow.camera.bottom = -extent;
  sun.shadow.camera.right = sun.shadow.camera.top = extent;
  sun.shadow.camera.near = .1; sun.shadow.camera.far = 210;
  sun.shadow.bias = -.00015; sun.shadow.normalBias = .008; sun.shadow.radius = 2;
  sun.shadow.autoUpdate = false;
  scene.add(hemisphere, roomShadow, roomShadow.target, sun, sun.target);
  resources.push({ dispose() { roomShadow.shadow.dispose(); sun.shadow.dispose(); } });
  // A wide cone approximates each diffuser's downward falloff on phones.
  // Match its on-axis intensity to the panel radiance times its emitting area.
  const lampIntensity = compact ? PANEL_RADIANCE * PANEL_EMITTER_SIZE ** 2 : PANEL_RADIANCE;
  const lamps = OFFICE_LIGHT_PANELS.map(([x, z]) => {
    const light = compact
      ? new THREE.SpotLight(0xfff5e4, lampIntensity, 20, Math.PI / 2, 1, 2)
      : new THREE.RectAreaLight(0xfff5e4, lampIntensity, PANEL_EMITTER_SIZE, PANEL_EMITTER_SIZE);
    light.position.set(x, PANEL_EMITTER_HEIGHT, z);
    if (light instanceof THREE.SpotLight) {
      light.target.position.set(x, 0, z);
      scene.add(light.target);
    } else light.lookAt(x, 0, z);
    scene.add(light);
    return { light, fixture: undefined as THREE.Object3D | undefined };
  });
  const indoorSky = new THREE.Color(0xe7e8dc), outdoorSky = new THREE.Color(0xdbe6e9);
  const indoorGround = new THREE.Color(0x9e9a88), outdoorGround = new THREE.Color(0x79765a);
  let lastDestruction = -1, wasMoving = false;
  return {
    ready,
    invalidate() { roomShadow.shadow.needsUpdate = true; sun.shadow.needsUpdate = true; },
    attachFixtures(fixtures: THREE.Object3D[]) { lamps.forEach((lamp, i) => { lamp.fixture = fixtures[i]; }); },
    update(cameraZ: number, destructionRevision = 0, moving = true) {
      const outside = THREE.MathUtils.smoothstep(-cameraZ, 4.5, 9.5);
      // Daylight is already present beyond a broken wall. The intact roof
      // shadows the office, while fluorescent lights illuminate its interior.
      // Keeping the sun active also removes a shader switch at the doorway.
      if (destructionRevision !== lastDestruction) sun.shadow.needsUpdate = true;
      // Camera parallax does not change a world-space shadow. Refresh only
      // while a tool/debris moves, plus a final frame when physics settles.
      if (moving || wasMoving || destructionRevision !== lastDestruction) roomShadow.shadow.needsUpdate = true;
      wasMoving = moving;
      lastDestruction = destructionRevision;
      roomShadow.visible = outside < 1;
      roomShadow.intensity = lamps[2].fixture?.visible === false ? 0 : 38 * (1 - outside);
      hemisphere.color.copy(indoorSky).lerp(outdoorSky, outside);
      hemisphere.groundColor.copy(indoorGround).lerp(outdoorGround, outside);
      hemisphere.intensity = THREE.MathUtils.lerp(.55, .9, outside);
      scene.environmentIntensity = THREE.MathUtils.lerp(.14, .25, outside);
      for (const lamp of lamps) {
        // Prewarm the outdoor variant without fluorescent lights: no area-light
        // calculations are needed on every grass pixel once the office is behind us.
        lamp.light.visible = outside < 1;
        lamp.light.intensity = lamp.fixture?.visible === false ? 0 : lampIntensity * (1 - outside);
      }
    },
  };
}
