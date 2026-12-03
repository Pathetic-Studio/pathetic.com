/** The full turn used by the PATHETIC footer lettering. */
export function flipFace(face: Element, axis: "X" | "Y", direction = 1) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches ||
      face.getAnimations().some(animation => animation.id === "pathetic-hover-flip")) return;
  face.animate([
    { transform: `rotate${axis}(0deg)` },
    { transform: `rotate${axis}(${direction * 360}deg)` },
  ], { id: "pathetic-hover-flip", duration: 720, easing: "cubic-bezier(.32,0,.2,1)" });
}
