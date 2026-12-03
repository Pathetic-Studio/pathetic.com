import * as THREE from "three";

export type MatrixArtwork = HTMLCanvasElement | ImageBitmap;

// World-space tiles stay undistorted when the planes extend on touch layouts.
const MATRIX_TILE_WIDTH = 156 / 2.8;
const MATRIX_TILE_HEIGHT = 124 / 2.15;
// The distant wall needs larger characters to stay legible in perspective.
const MATRIX_BACKDROP_GLYPH_SCALE = 1.5;

export function matrixTexture(canvas: MatrixArtwork) {
  const texture = new THREE.CanvasTexture(canvas);
  // ImageBitmap uploads ignore WebGL's flipY flag; apply it in UV space.
  if (typeof ImageBitmap !== "undefined" && canvas instanceof ImageBitmap) {
    texture.repeat.y = -1;
    texture.offset.y = 1;
  }
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

export function tileCityPlane(object: THREE.Mesh, isBackdrop: boolean) {
  object.updateWorldMatrix(true, false);
  object.geometry.computeBoundingBox();
  const size = object.geometry.boundingBox!.getSize(new THREE.Vector3());
  const scale = object.getWorldScale(new THREE.Vector3());
  const uv = object.geometry.getAttribute("uv");
  const glyphScale = isBackdrop ? MATRIX_BACKDROP_GLYPH_SCALE : 1;
  const repeatX = size.x * Math.abs(scale.x) / (MATRIX_TILE_WIDTH * glyphScale);
  const repeatY = size.y * Math.abs(scale.y) / (MATRIX_TILE_HEIGHT * glyphScale);
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (uv.getX(i) - 0.5) * repeatX + 0.5, (uv.getY(i) - 0.5) * repeatY + 0.5);
  }
  uv.needsUpdate = true;
}
