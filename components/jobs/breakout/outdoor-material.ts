import { ShaderChunk } from "three";

// Fluorescent panels only illuminate the office. Excluding their expensive
// area-light integration from meadow pixels keeps the view through a broken
// wall as cheap as the fully outdoor view, while retaining sun and shadows.
const daylight = ShaderChunk.lights_fragment_begin.replace(
  /#if \( NUM_RECT_AREA_LIGHTS > 0 \) && defined\( RE_Direct_RectArea \)[\s\S]*?#endif/,
  "",
);

export function useOutdoorLighting(shader: { fragmentShader: string }) {
  shader.fragmentShader = shader.fragmentShader.replace("#include <lights_fragment_begin>", daylight);
}
