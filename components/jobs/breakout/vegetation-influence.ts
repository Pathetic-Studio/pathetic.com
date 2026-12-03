import * as THREE from "three";

const BRUSH_STROKES = 4;
const BRUSH_RADIUS = 1.55;
const BRUSH_CORE_RADIUS = .20;
const BRUSH_MAX_TILT = .64;
const BRUSH_RESPONSE = 18;
const BRUSH_RETURN = 7;
const TRAIL_RETURN = 7;
export type VegetationInfluence = {
  position: { value: THREE.Vector3 };
  strength: { value: number };
  time: { value: number };
  starts: { value: THREE.Vector4[] };
  ends: { value: THREE.Vector4[] };
};

/** Four continuously lagging brush samples; roots never move. */
export const vegetationBrushShader = `
  uniform vec4 uBrushStarts[${BRUSH_STROKES}],uBrushEnds[${BRUSH_STROKES}];
  uniform float uBrushStrength;
  vec2 meadowBrush(vec2 root){
    if(uBrushStrength<.001)return vec2(0.);
    vec2 direction=vec2(0.);float weights=0.,strongest=0.;
    for(int i=0;i<${BRUSH_STROKES};i++){
      float energy=uBrushEnds[i].z;
      if(energy>.001){
        vec2 from=uBrushStarts[i].xy,to=uBrushEnds[i].xy;
        vec2 stroke=to-from;
        float along=clamp(dot(root-from,stroke)/max(dot(stroke,stroke),.0001),0.,1.);
        vec2 delta=root-mix(from,to,along);
        float distanceSquared=dot(delta,delta);
        if(distanceSquared<${(BRUSH_RADIUS * BRUSH_RADIUS).toFixed(4)}){
          // Fade in distance, rather than squared distance, so the wider brush
          // has a long gentle edge. The quintic profile also eases its curvature
          // to zero at both ends without increasing the maximum stem bend.
          float edge=clamp((sqrt(distanceSquared)-${BRUSH_CORE_RADIUS.toFixed(4)})/${(BRUSH_RADIUS - BRUSH_CORE_RADIUS).toFixed(4)},0.,1.);
          float falloff=max(0.,1.-edge*edge*edge*(edge*(edge*6.-15.)+10.));
          float weight=falloff*energy;
          direction+=uBrushStarts[i].zw*weight;weights+=weight;
          strongest=max(strongest,weight);
        }
      }
    }
    return direction/max(weights,.001)*strongest*${BRUSH_MAX_TILT.toFixed(2)};
  }
`;

export function bindVegetationBrush(shader: { uniforms: Record<string, THREE.IUniform> }, influence?: VegetationInfluence) {
  shader.uniforms.uBrushStarts = influence?.starts ?? { value: Array.from({ length: BRUSH_STROKES }, () => new THREE.Vector4()) };
  shader.uniforms.uBrushEnds = influence?.ends ?? { value: Array.from({ length: BRUSH_STROKES }, () => new THREE.Vector4()) };
  shader.uniforms.uBrushStrength = influence?.strength ?? { value: 0 };
}

/** One bounded height-field query drives all vegetation instances on the GPU. */
export function createVegetationInfluence(heightAt: (x: number, z: number) => number) {
  const uniforms: VegetationInfluence = {
    position: { value: new THREE.Vector3() }, strength: { value: 0 }, time: { value: 0 },
    starts: { value: Array.from({ length: BRUSH_STROKES }, () => new THREE.Vector4()) },
    ends: { value: Array.from({ length: BRUSH_STROKES }, () => new THREE.Vector4()) },
  };
  const point = new THREE.Vector3(), target = new THREE.Vector3(), previous = new THREE.Vector3();
  const handOrigin = new THREE.Vector3(), groundPlane = new THREE.Plane(), groundNormal = new THREE.Vector3();
  const targetPosition = new THREE.Vector2(), sampleVelocity = new THREE.Vector2(), measuredVelocity = new THREE.Vector2(), desired = new THREE.Vector2();
  const positions = Array.from({ length: BRUSH_STROKES }, () => new THREE.Vector2());
  const bends = Array.from({ length: BRUSH_STROKES }, () => new THREE.Vector2());
  let active = false, revision = -1, lastSample = -100, lastMovement = -100, samplePeriod = 1 / 60, retiring = false;
  const enter = (time: number) => {
    // Retain the previous live bend while a new brush starts elsewhere. Old
    // samples fade in place instead of drawing a line across a re-entry gap.
    if (bends[0].lengthSq() > .000001) {
      let weakest = 1;
      for (let i = 2; i < BRUSH_STROKES; i++) if (bends[i].lengthSq() < bends[weakest].lengthSq()) weakest = i;
      positions[weakest].copy(positions[0]); bends[weakest].copy(bends[0]);
    }
    retiring = bends.slice(1).some(bend => bend.lengthSq() > .000001);
    positions[0].set(target.x, target.z); targetPosition.copy(positions[0]); bends[0].set(0, 0);
    if (!retiring) for (let i = 1; i < BRUSH_STROKES; i++) { positions[i].copy(positions[0]); bends[i].set(0, 0); }
    sampleVelocity.set(0, 0); previous.copy(target);
    lastSample = time; lastMovement = -100; samplePeriod = 1 / 60;
  };
  const heightDelta = (ray: THREE.Ray, distance: number) => {
    ray.at(distance, point);
    return point.y - heightAt(point.x, point.z);
  };
  const intersectMeadow = (ray: THREE.Ray) => {
    let near = 0, above = heightDelta(ray, near);
    for (let far = 1.5; far <= 60; far += 1.5) {
      const next = heightDelta(ray, far);
      if (above > 0 && next <= 0) {
        let high = far, low = near, highHeight = next, lowHeight = above;
        for (let i = 0; i < 8; i++) {
          const middle = (low + high) * .5, height = heightDelta(ray, middle);
          if (height > 0) { low = middle; lowHeight = height; } else { high = middle; highHeight = height; }
        }
        // Interpolate the remaining bracket. Its midpoint would quantise the
        // intersection into 5.86mm steps, visible even on a perfectly smooth ray.
        const fraction = THREE.MathUtils.clamp(lowHeight / Math.max(.000000001, lowHeight - highHeight), 0, 1);
        ray.at(THREE.MathUtils.lerp(low, high, fraction), target);
        return target.z < -6.15 && target.z > -58 && Math.abs(target.x) < 34;
      }
      near = far; above = next;
    }
    return false;
  };
  return {
    uniforms,
    update(time: number, dt: number, ray: THREE.Ray | null, pointerRevision = 0, previousPointerRay: THREE.Ray | null = null) {
      uniforms.time.value = time;
      const delta = Math.min(Math.max(dt, 0), .1);
      const hit = !!ray && intersectMeadow(ray);
      if (hit) {
        if (!active) { enter(time); revision = pointerRevision; }
        else if (pointerRevision !== revision) {
          handOrigin.copy(previous);
          if (previousPointerRay) {
            // A local tangent plane resolves the old pointer through today's
            // camera without another height-field march or camera-induced kick.
            const epsilon = .1;
            groundNormal.set(
              heightAt(target.x - epsilon, target.z) - heightAt(target.x + epsilon, target.z),
              epsilon * 2,
              heightAt(target.x, target.z - epsilon) - heightAt(target.x, target.z + epsilon),
            ).normalize();
            groundPlane.setFromNormalAndCoplanarPoint(groundNormal, target);
            previousPointerRay.intersectPlane(groundPlane, handOrigin);
          }
          const dx = target.x - handOrigin.x, dz = target.z - handOrigin.z, distance = Math.hypot(dx, dz);
          const interval = Math.max(1 / 240, time - lastSample);
          if (distance > 2) enter(time);
          else {
            // Filter measured velocity before mapping it to bend. Irregular or
            // sparse pointer delivery must not restart a separate impulse.
            measuredVelocity.set(dx / interval, dz / interval).clampLength(0, 16);
            sampleVelocity.lerp(measuredVelocity, 1 - Math.exp(-interval * 12));
            samplePeriod = Math.max(Math.min(.2, interval), samplePeriod * Math.exp(-interval * 2));
            if (distance > .000000001) lastMovement = time;
            targetPosition.set(target.x, target.z);
            previous.copy(target); lastSample = time;
          }
          revision = pointerRevision;
        } else previous.copy(target);
      } else revision = pointerRevision;
      active = hit;
      // Bridge the actual input cadence rather than fading after a fixed 40ms.
      // Slow trackpad events can be farther apart even while motion continues.
      const hold = Math.min(.24, Math.max(.08, samplePeriod * 1.8 + .016));
      const age = Math.max(0, time - lastMovement - hold);
      const speed = sampleVelocity.length();
      const magnitude = .86 * (1 - Math.exp(-speed / .6));
      desired.copy(sampleVelocity).multiplyScalar(hit && speed > 0 ? magnitude / speed * Math.exp(-age * 16) : 0);
      const response = desired.dot(bends[0]) >= 0 && desired.lengthSq() > bends[0].lengthSq() ? BRUSH_RESPONSE : BRUSH_RETURN;
      bends[0].lerp(desired, 1 - Math.exp(-delta * response));
      positions[0].lerp(targetPosition, 1 - Math.exp(-delta * 24));
      if (retiring) {
        let strongest = 0;
        for (let i = 1; i < BRUSH_STROKES; i++) { bends[i].multiplyScalar(Math.exp(-delta * TRAIL_RETURN)); strongest = Math.max(strongest, bends[i].lengthSq()); }
        if (strongest < .000001) {
          retiring = false;
          for (let i = 1; i < BRUSH_STROKES; i++) { positions[i].copy(positions[0]); bends[i].copy(bends[0]).multiplyScalar(.78 ** i); }
        }
      } else {
        // A continuous delayed trail, with no distance threshold, slot birth or
        // sudden re-bending of a strip the pointer has already passed.
        for (let i = 1; i < BRUSH_STROKES; i++) {
          const follow = 1 - Math.exp(-delta * (20 - i * 3));
          positions[i].lerp(positions[i - 1], follow);
          desired.copy(bends[i - 1]).multiplyScalar(.78);
          bends[i].lerp(desired, follow);
        }
      }
      uniforms.position.value.set(positions[0].x, hit ? target.y : uniforms.position.value.y, positions[0].y);
      uniforms.strength.value = 0;
      for (let i = 0; i < BRUSH_STROKES; i++) {
        const from = positions[i], to = retiring || i === 0 ? from : positions[i - 1];
        const length = from.distanceTo(to), span = Math.min(length, 1.4), magnitude = bends[i].length();
        const x = length > 0 ? to.x + (from.x - to.x) * span / length : to.x;
        const y = length > 0 ? to.y + (from.y - to.y) * span / length : to.y;
        uniforms.starts.value[i].set(x, y, magnitude > .000000001 ? bends[i].x / magnitude : 0, magnitude > .000000001 ? bends[i].y / magnitude : 0);
        uniforms.ends.value[i].set(to.x, to.y, magnitude < .001 ? 0 : magnitude, 0);
        uniforms.strength.value = Math.max(uniforms.strength.value, uniforms.ends.value[i].z);
      }
    },
    reset() {
      active = false; retiring = false; revision = -1; lastSample = lastMovement = -100; samplePeriod = 1 / 60;
      sampleVelocity.set(0, 0); bends.forEach(bend => bend.set(0, 0));
      uniforms.strength.value = 0; uniforms.ends.value.forEach(end => { end.z = 0; });
    },
    snapshot() {
      return { active, strength: uniforms.strength.value, position: uniforms.position.value.toArray(), velocity: sampleVelocity.toArray(), samplePeriod,
        strokes: uniforms.starts.value.map((start, i) => ({ from: [start.x, start.y], direction: [start.z, start.w], to: [uniforms.ends.value[i].x, uniforms.ends.value[i].y], strength: uniforms.ends.value[i].z })) };
    },
  };
}
