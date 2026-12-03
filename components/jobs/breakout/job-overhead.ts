import * as THREE from "three";

const BROWSING_HEIGHT = 5.6;
const STAR_WIDTH = 1.07;
const MEADOW_START_Z = -27;
const MEADOW_SCROLL_RATIO = .2;
const MEADOW_TILT = Math.PI / 18;
export const OVERHEAD_ROTATION = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2 + MEADOW_TILT, 0, 0));

export function jobOverheadPlan(count: number, width: number, height: number, fov = 60) {
  const total = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  const w = Number.isFinite(width) ? Math.max(1, width) : 1;
  const h = Number.isFinite(height) ? Math.max(1, height) : 1;
  const columns = w >= 700 ? 2 : 1, rows = Math.ceil(total / columns);
  const topInset = Math.min(columns === 2 ? 120 : 95, h * .3);
  const bottomInset = Math.min(90, h * .25), available = Math.max(1, h - topInset - bottomInset);
  const cellWidth = Math.min(360, Math.max(1, w - (columns === 2 ? 48 : 28)) / columns);
  const desiredSize = columns === 2 ? 168 : Math.max(120, Math.min(136, w * .36));
  const size = Math.max(1, Math.min(desiredSize, cellWidth * .65, available * .5));
  const labelWidth = Math.max(1, Math.min(columns === 2 ? 270 : 260, cellWidth - 24));
  const labelSpace = 12 + 56;
  const rowHeight = Math.max(available * .6, size + labelSpace + 24);
  const firstY = topInset + (rows <= 1
    ? Math.max(size / 2, (available - labelSpace) / 2)
    : Math.max(size / 2 + 8, available * .32));
  const maxScroll = Math.ceil(Math.max(0, rows - 1) * rowHeight);
  const angle = Number.isFinite(fov) ? THREE.MathUtils.clamp(fov, 20, 100) : 60;
  const pixelAngle = 2 * Math.tan(THREE.MathUtils.degToRad(angle / 2)) / h;
  const unitsPerPixel = BROWSING_HEIGHT * pixelAngle / Math.cos(MEADOW_TILT);
  // Even a long list only crosses the near, detailed part of the meadow.
  const meadowPerPixel = Math.min(unitsPerPixel * MEADOW_SCROLL_RATIO, 8 / Math.max(1, maxScroll));
  const slots = Array.from({ length: total }, (_, i) => {
    const row = Math.floor(i / columns), inRow = Math.min(columns, total - row * columns);
    return {
      x: (i % columns - (inRow - 1) / 2) * cellWidth,
      y: firstY + row * rowHeight - h / 2,
      size, labelWidth, position: new THREE.Vector3(), scale: size * unitsPerPixel / STAR_WIDTH,
    };
  });
  return { slots, columns, maxScroll, pixelAngle, meadowPerPixel, height: h };
}

/** Place the actual pickable stars on their screen rows, just above the grass. */
export function positionOverheadJobs(plan: ReturnType<typeof jobOverheadPlan>, rows: number, cameraScroll: number,
  camera: THREE.Vector3, terrainHeight: (x: number, z: number) => number) {
  const z = MEADOW_START_Z + cameraScroll * plan.meadowPerPixel;
  const grassY = terrainHeight(0, z);
  camera.set(0, grassY + .6 + BROWSING_HEIGHT, z + BROWSING_HEIGHT * Math.tan(MEADOW_TILT));
  for (const slot of plan.slots) {
    const screenY = rows - slot.y;
    const ray = slot.position.set(slot.x * plan.pixelAngle, screenY * plan.pixelAngle, -1).applyQuaternion(OVERHEAD_ROTATION);
    let depth = BROWSING_HEIGHT / Math.cos(MEADOW_TILT);
    if (Math.abs(screenY) < plan.height) {
      // Correct for uneven ground along the same view ray. The star stays at
      // exactly its CSS pixel position and size throughout native scrolling.
      for (let i = 0; i < 2; i++) {
        const ground = terrainHeight(camera.x + ray.x * depth, camera.z + ray.z * depth);
        depth = Math.max(.1, (camera.y - ground - .6) / -ray.y);
      }
    }
    slot.position.multiplyScalar(depth).add(camera);
    slot.scale = slot.size * plan.pixelAngle * depth / STAR_WIDTH;
  }
}
