import * as THREE from "three";

export const STAR_GLOW = {
  opacity: .62,
  hoverOpacity: .78,
  scale: 1.85,
  hoverScale: 1.95,
} as const;

type StarAppearance = {
  mesh: { material: THREE.MeshBasicMaterial; scale: THREE.Vector3 };
  glow: THREE.Sprite;
  baseColor: THREE.Color;
  hover: number;
  reveal: number;
};

/** The original soft, full-centre glow, shared by every job star. Match its
 * radial falloff without a visible ring or another texture/model request. */
export function createBreakoutStarGlowTexture(): THREE.DataTexture {
  const size = 128, data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const radius = Math.hypot((x + .5) / size - .5, (y + .5) / size - .5);
    const t = THREE.MathUtils.clamp((radius - 10 / 256) / (.5 - 10 / 256), 0, 1);
    const alpha = t < .3 ? THREE.MathUtils.lerp(.82, .38, t / .3)
      : t < .7 ? THREE.MathUtils.lerp(.38, .1, (t - .3) / .4)
        : THREE.MathUtils.lerp(.1, 0, (t - .7) / .3);
    const i = (y * size + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = 255;
    data[i + 3] = Math.round(alpha * 255);
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.name = "Breakout star halo";
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true; texture.needsUpdate = true;
  return texture;
}

export function createBreakoutStarGlowMaterial(texture: THREE.Texture, color: THREE.ColorRepresentation): THREE.SpriteMaterial {
  return new THREE.SpriteMaterial({
    map: texture, color, transparent: true, opacity: STAR_GLOW.opacity,
    depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  });
}

/** Hover gently strengthens the coloured glow without lightening the star's
 * body. No allocations, extra draws or post-processing are needed per frame. */
export function updateBreakoutStarAppearance(star: StarAppearance, highlighted: boolean, dt: number, reducedMotion = false): void {
  star.hover = reducedMotion ? Number(highlighted) : THREE.MathUtils.damp(star.hover, Number(highlighted), 14, dt);
  star.mesh.material.color.copy(star.baseColor);
  star.glow.material.color.copy(star.baseColor);
  star.glow.material.opacity = THREE.MathUtils.lerp(STAR_GLOW.opacity, STAR_GLOW.hoverOpacity, star.hover) * star.reveal;
  star.glow.scale.setScalar(star.mesh.scale.x * THREE.MathUtils.lerp(STAR_GLOW.scale, STAR_GLOW.hoverScale, star.hover));
}
