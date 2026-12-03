import * as THREE from "three";
import type { JobStarColorName } from "./jobs-office-scene";
type Disposable = { dispose(): void };

const JOB_STAR_COLORS: Record<JobStarColorName, string> = {
  yellow: '#D8FF56',
  pink: '#F22978',
  blue: '#168CF2',
  orange: '#FF8A1F',
  magenta: '#FF2AD4',
  cyan: '#34FFF1',
};
export function resolveJobStarColor(color?: JobStarColorName | null): string {
  return JOB_STAR_COLORS[color || 'yellow'];
}

export function createJobStarShape(): THREE.Shape {
  // Matches the slightly squat five-point star used by the site navigation
  // and newsletter controls, instead of the generic eight-point burst.
  const points: ReadonlyArray<readonly [number, number]> = [
    [0, 0.4886],
    [0.125, 0.1364],
    [0.5, 0.1364],
    [0.1818, -0.0795],
    [0.2955, -0.4432],
    [0, -0.2273],
    [-0.2955, -0.4432],
    [-0.1818, -0.0795],
    [-0.5, 0.1364],
    [-0.125, 0.1364],
  ];
  const shape = new THREE.Shape();
  points.forEach(([x, y], index) => {
    if (index === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });

  shape.closePath();
  return shape;
}

export function createJobGlowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Unable to create job glow texture');
  const gradient = context.createRadialGradient(128, 128, 10, 128, 128, 128);
  gradient.addColorStop(0, 'rgba(255, 255, 255, .82)');
  gradient.addColorStop(0.3, 'rgba(255, 255, 255, .38)');
  gradient.addColorStop(0.7, 'rgba(255, 255, 255, .1)');
  gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 256, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createMonitorTexture(disposables: Disposable[]): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  if (context) {
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.center.set(0.5, 0.5);
  texture.rotation = Math.PI;
  const logo = new Image();
  logo.onload = () => {
    if (!context) return;
    context.save();
    // Preserve the monitor model's mirrored UV orientation.
    context.translate(canvas.width, 0);
    context.scale(-1, 1);
    const width = 352;
    const height = width * logo.naturalHeight / logo.naturalWidth;
    context.drawImage(logo, (512 - width) / 2, (256 - height) / 2, width, height);
    context.restore();
    texture.needsUpdate = true;
  };
  logo.src = '/images/network/profile-logo.svg';
  texture.addEventListener('dispose', () => { logo.onload = null; });
  disposables.push(texture);
  return texture;
}
