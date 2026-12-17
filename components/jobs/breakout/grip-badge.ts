import * as THREE from "three";
import type { Resource } from "./weapons";

// Contours sampled from Pathetic/assets/logo/PATHETIC_Round.svg in its
// original 801 x 799 viewBox, centred, Y up. Each letter has an outer path
// and optional counters. Max simplification error before rounding is .55.
// Keep the small vector source here so the grip needs no extra texture or request.
// prettier-ignore
const letters = [
  [[-296,261,-314,238,-331,215,-345,192,-358,168,-370,145,-379,121,-387,97,-393,73,-397,49,-400,24,-401,0,-400,-24,-397,-48,-393,-73,-387,-97,-379,-121,-370,-145,-358,-168,-345,-192,-331,-215,-314,-238,-296,-261,-276,-283,-262,-296,-285,-267,-304,-241,-319,-215,-332,-188,-343,-160,-351,-130,-358,-96,-364,-58,-345,-59,-338,-57,-334,-53,-329,-47,-322,-32,-314,1,-296,106,-285,159,-269,222,-244,298,-243,305,-243,308,-245,308,-249,306,-276,283], [-365,43,-359,94,-355,115,-349,136,-343,155,-335,175,-314,219,-299,225,-295,226,-293,224,-292,220,-294,203,-318,105,-325,82,-330,65,-337,53,-343,46,-351,44]],
  [[-223,285,-249,226,-270,168,-287,111,-294,82,-299,54,-303,26,-306,-2,-307,-30,-308,-58,-307,-85,-304,-112,-300,-139,-295,-166,-288,-192,-280,-218,-270,-244,-259,-269,-246,-294,-232,-319,-214,-331,-231,-298,-243,-268,-253,-235,-262,-195,-210,-207,-197,-251,-186,-288,-172,-322,-156,-361,-136,-370,-159,-306,-169,-275,-188,-212,-196,-181,-210,-120,-216,-89,-224,-28,-227,2,-229,62,-229,91,-226,150,-222,179,-218,208,-212,237,-205,266,-198,294,-188,323,-178,351,-193,343], [-274,-89,-276,-33,-275,5,-273,29,-270,52,-265,87,-261,111,-252,147,-233,213,-240,174,-245,137,-248,101,-249,66,-248,30,-245,-8,-241,-48,-234,-93]],
  [[-161,210,-169,153,-177,70,-180,16,-180,-10,-180,-37,-178,-89,-173,-141,-166,-192,-157,-243,-146,-295,-125,-373,-106,-380,-119,-326,-130,-273,-139,-221,-146,-169,-151,-116,-154,-64,-155,-11,-153,43,-150,99,-145,155,-138,213,-129,273,-90,279,-83,336,-74,388,-116,377,-156,361,-173,313,-187,261,-150,269]],
  [[-75,292,-85,194,-91,97,-93,32,-93,-32,-90,-129,-85,-194,-75,-292,-61,-391,-42,-394,-51,-312,-57,-235,-61,-151,-64,-49,6,-50,7,-238,11,-399,32,-399,33,0,32,399,11,399,8,253,6,84,-63,83,-60,175,-56,250,-50,319,-42,394,-61,391]],
  [[49,198,50,0,49,-198,45,-399,84,-397,122,-390,130,-337,137,-279,104,-282,71,-284,74,-173,76,-52,144,-51,144,4,143,78,76,79,74,187,71,286,102,284,133,281,127,338,119,391,82,397,45,399]],
  [[197,184,205,99,209,16,208,-64,203,-143,194,-221,180,-300,162,-380,180,-374,201,-296,212,-244,221,-192,228,-141,232,-89,235,-37,235,-10,234,16,232,70,224,153,216,211,205,270,242,262,228,314,211,362,171,378,129,389,138,336,145,280,184,274]],
  [[234,328,254,268,263,238,277,179,283,149,291,89,293,60,295,0,293,-60,291,-89,283,-149,277,-179,263,-238,254,-268,234,-327,223,-357,240,-349,264,-291,275,-262,292,-204,300,-175,311,-117,315,-88,317,-58,319,-29,320,0,319,29,317,58,315,88,311,117,300,175,292,204,275,262,264,291,240,349,223,357]],
  [[390,198,380,223,358,251,332,282,300,316,292,323,289,324,288,322,289,316,302,268,311,229,317,197,323,161,327,120,331,75,333,32,334,-5,333,-49,330,-89,327,-126,322,-166,316,-201,310,-232,301,-271,288,-318,288,-322,288,-324,293,-322,303,-312,338,-275,365,-243,389,-210,396,-186,401,-160,384,-191,365,-219,357,-228,350,-235,345,-238,341,-237,339,-232,339,-221,350,-143,354,-99,358,-51,359,-3,358,40,356,83,351,136,340,220,339,232,340,236,341,238,345,239,350,236,365,220,381,196,396,169]],
];

// A rounded lip and a narrow vertical wall follow the actual letter outlines.
// The last ring beds into the grip. No disc between the letters.
const profile = [
  // inset in artwork units, height, outward normal weight
  [4.7, 0.0047, 0.17],
  [0.65, 0.00425, 0.74],
  [-1.5, 0.00345, 1],
  [-1.5, -0.0035, 1],
];
const scale = 0.000115;

// Bake a soft contact shadow directly from the outlines. A small local
// occlusion map follows both faces without a dynamic shadow pass.
export function badgeOcclusion(resources: Resource[]) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 192;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "white";
  context.fillRect(0, 0, 192, 192);
  context.translate(96, 96);
  context.scale((scale * 192) / 0.12, (-scale * 192) / 0.12);
  const impression = new Path2D();
  for (const letter of letters) {
    for (const path of letter) {
      impression.moveTo(path[0], path[1]);
      for (let i = 2; i < path.length; i += 2) impression.lineTo(path[i], path[i + 1]);
      impression.closePath();
    }
  }
  context.fillStyle = "black";
  context.shadowColor = "rgba(0,0,0,.85)";
  context.shadowBlur = 8;
  context.shadowOffsetY = 3;
  context.fill(impression, "evenodd");
  context.shadowBlur = 3;
  context.shadowOffsetY = 1;
  context.fill(impression, "evenodd");
  const shade = new THREE.CanvasTexture(canvas);
  resources.push(shade);
  return shade;
}

export function gripBadge(resources: Resource[]) {
  const positions: number[] = [],
    normals: number[] = [],
    indices: number[] = [];
  const u = new THREE.Vector2(),
    v = new THREE.Vector2();
  const n = new THREE.Vector3();

  for (const letter of letters) {
    const paths = letter.map((points) => {
      const path: THREE.Vector2[] = [];
      for (let i = 0; i < points.length; i += 2) path.push(new THREE.Vector2(points[i], points[i + 1]));
      return path;
    });
    const faces = THREE.ShapeUtils.triangulateShape(paths[0], paths.slice(1));
    for (const side of [1, -1]) {
      const start = positions.length / 3;
      for (const path of paths) {
        const count = path.length;
        const ring = positions.length / 3;
        for (let i = 0; i < count; i++) {
          const p = path[i];
          u.subVectors(p, path[(i + count - 1) % count]).normalize();
          v.subVectors(path[(i + 1) % count], p).normalize();
          const ox = u.y + v.y,
            oy = -u.x - v.x;
          const inv = 1 / Math.max(0.001, Math.hypot(ox, oy));
          const nx = ox * inv,
            ny = oy * inv;
          const miter = Math.min(1.65, 2 * inv);
          const base = ring + i * profile.length;
          const next = ring + ((i + 1) % count) * profile.length;
          for (const [j, [inset, height, tilt]] of profile.entries()) {
            const x = (p.x - nx * inset * miter) * scale * side;
            const y = (p.y - ny * inset * miter) * scale;
            // Follow the stock's camber and rake along the lower grip.
            const across = x + 0.31 * y;
            const z = 0.0352 - 2.94 * across * across + height;
            positions.push(0.204 + x, -0.108 + y, z * side);
            const up = Math.sqrt(1 - tilt * tilt);
            n.set(nx * tilt * side + 5.88 * across * up, ny * tilt + 1.82 * across * up, side * up).normalize();
            normals.push(n.x, n.y, n.z);
            if (j) indices.push(base + j - 1, base + j, next + j, base + j - 1, next + j, next + j - 1);
          }
        }
      }
      for (const face of faces) for (const index of face) indices.push(start + index * profile.length);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  const silver = new THREE.MeshStandardMaterial({ color: 0xe1e4ec, metalness: 0.94, roughness: 0.21 });
  silver.name = "Polished silver";
  silver.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "varying vec3 stamp;\n" +
      shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nstamp=position;");
    shader.fragmentShader =
      "varying vec3 stamp;\n" +
      shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `
      // The broad light and thin glints follow the rolled edge in both the
      // world and first-person passes, using their actual view normals.
      vec3 r = reflect(-normalize(vViewPosition), normal);
      float across = stamp.x - .204 + .31 * (stamp.y + .108);
      float depth = abs(stamp.z) + 2.94 * across*across - .0352;
      float occlusion = smoothstep(-.001, .0038, depth);
      float band = dot(r,normalize(vec3(.5,.88,-.16)));
      float key = smoothstep(-.48,-.14,band) * (1.-smoothstep(.14,.33,band));
      float edge = 1.-smoothstep(.016,.12,abs(band-.64));
      float glint = 1.-smoothstep(.01,.13,abs(dot(r,normalize(vec3(.73,-.21,.62)))+.6));
      vec2 micro = stamp.xy * 13400.;
      float grain = fract(52.982*fract(dot(floor(micro),vec2(.06711,.00584))))-.5;
      grain *= 1.-smoothstep(.65,3.,length(fwidth(micro)));
      vec3 metal = vec3(.91,.938,1.)*(.064 + .94*key + .72*edge + .91*glint);
      outgoingLight = (outgoingLight*.42 + metal*(1.+grain*.17))*(.14+.86*occlusion);
      #include <opaque_fragment>
    `,
      );
  };
  resources.push(geometry, silver);
  const badge = new THREE.Mesh(geometry, silver);
  badge.name = "Pathetic grip badge";
  return badge;
}
