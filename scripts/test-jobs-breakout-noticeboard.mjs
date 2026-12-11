import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import ts from "typescript";
import * as THREE from "three";
import nextConfig from "../next.config.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = await fs.mkdtemp(path.join(os.tmpdir(), "jobs-noticeboard-"));
try {
  await fs.symlink(path.join(root, "node_modules"), path.join(dir, "node_modules"), "dir");
  async function transpile(file, dest) {
    const source = await fs.readFile(path.join(root, "components/jobs/breakout/" + file + ".ts"), "utf8");
    await fs.writeFile(path.join(dir, dest), ts.transpileModule(source
      .replace('"./noticeboard-art"', '"./art.mjs"').replace('"./noticeboard-postings"', '"./designs.mjs"')
      .replace('"./noticeboard-pins"', '"./pins.mjs"').replace('"./sticker-outline"', '"./outline.mjs"'), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    }).outputText);
  }
  await transpile("noticeboard", "board.mjs");
  await transpile("noticeboard-pins", "pins.mjs");
  await transpile("noticeboard-postings", "designs.mjs");
  await transpile("noticeboard-location", "location.mjs");
  const { readBoardLocation, boardLocationUrl, boardPathSlug } = await import(pathToFileURL(path.join(dir, "location.mjs")));
  const location = (query, slug) => readBoardLocation(new URLSearchParams(query), ["Production", "Creative", "Design"], slug);
  const shared = new URL("https://example.com/jobs?campaign=site#open");
  for (const [query, view, source, team] of [
    ["", "office", null, null], ["view=jobs", "board", null, null], ["view=board", "board", null, null],
    ["source=partners", "board", "partner", null], ["view=jobs&source=pathetic", "board", "pathetic", null],
    ["source=pathetic&type=CREATIVE&q=art+%26+ideas", "board", "pathetic", "Creative"],
    ["view=unknown&source=unknown&type=unknown", "office", null, null],
  ]) {
    const state = location(query), url = boardLocationUrl(shared, state);
    assert.deepEqual([state.view, state.filters.source, state.filters.team], [view, source, team]);
    assert.deepEqual(location(url.search), state, "A copied URL must restore all filters");
    assert.equal(url.searchParams.get("campaign"), "site"); assert.equal(url.hash, "#open");
    assert.equal(boardLocationUrl(url, location("")).href, shared.href, "Reset removes just the noticeboard parameters");
  }
  await transpile("preview-jobs", "roles.mjs");
  const { BREAKOUT_JOBS, jobsWithNoticeboardColors } = await import(pathToFileURL(path.join(dir, "roles.mjs")));
  const { filterPostings, postingDesign } = await import(pathToFileURL(path.join(dir, "designs.mjs")));
  assert.deepEqual(BREAKOUT_JOBS.map(job => job.slug).sort(), ["account-manager", "creative-producer"]);
  const account = BREAKOUT_JOBS.find(job => job.slug === "account-manager");
  assert.equal(account.title, "Account Director");
  const description = account.description.flatMap(block => block.children.map(span => span.text)).join(" ");
  assert.match(description, /hiring an account director/i);
  assert.doesNotMatch(description, /account manager\b/i);
  for (const query of ["account director", "Account Management", "director full time"]) {
    const matches = filterPostings(BREAKOUT_JOBS, { source: "pathetic", team: "Account Management", query });
    assert.deepEqual(matches.map(job => job.slug), ["account-manager"], "The job title, type and employment terms should find the posting");
  }
  const producerFilter = { source: "pathetic", team: "Production", query: "producer" };
  const [producer] = filterPostings(BREAKOUT_JOBS, producerFilter);
  assert.equal(producer?.slug, "creative-producer");
  assert.equal(filterPostings(BREAKOUT_JOBS, { ...producerFilter, source: "partner" }).length, 0);
  assert.equal(filterPostings(BREAKOUT_JOBS, { source: "partner", team: null, query: "" }).length, 0);
  for (const { slug } of BREAKOUT_JOBS) {
    const direct = location("view=jobs&source=partner&type=design&q=remote", slug);
    assert.equal(direct.view, "board");
    const url = boardLocationUrl(shared, direct);
    assert.equal(url.pathname, "/jobs/" + slug);
    assert(!url.searchParams.has("view"));
    assert.deepEqual(location(url.search, boardPathSlug(url.pathname + "/")), direct);
    const close = boardLocationUrl(url, { view: "board", filters: direct.filters });
    assert.equal(close.pathname, "/jobs"); assert.equal(close.hash, "#open");
    assert.deepEqual(location(close.search).filters, direct.filters);
    assert.equal(close.searchParams.get("campaign"), "site");
  }
  assert.equal(boardPathSlug("/jobs"), "");
  for (const p of ["/jobs-breakout", "/jobs-breakout/designer", "/jobs-old/designer", "/jobs/designer/extra"]) assert.equal(boardPathSlug(p), undefined);
  const redirects = await nextConfig.redirects();
  for (const suffix of ["", "/:path+"]) {
    assert(redirects.some(rule => rule.source === "/jobs-breakout" + suffix &&
      rule.destination === "/jobs" + suffix && rule.permanent), "Old room and role bookmarks should redirect directly");
  }
  const edited = jobsWithNoticeboardColors({ account_manager: { textColor: { hex: "#382038" } } });
  const editedAccount = edited.find(job => job.slug === account.slug);
  assert.equal(editedAccount.textColor, "#382038"); assert.equal(editedAccount.panelColor, account.panelColor);
  assert.deepEqual(edited.find(job => job.slug === producer.slug), producer);
  await transpile("sticker-outline", "outline.mjs");
  const { printOutline, nearestEdge, edgeAt, measureOutline, stickerGrip, curlProfile, CURL_SLICES, advancePeelEdge, wrap } = await import(pathToFileURL(path.join(dir, "outline.mjs")));
  const rect = printOutline(null, 80, 60);
  assert.deepEqual(edgeAt(rect, -Number.EPSILON / 8), edgeAt(rect, 0), "Subpixel drift across the perimeter seam still hits the first sample");
  for (const [x, y, nx, ny] of [[-.48, 0, -1, 0], [.45, 0, 1, 0], [0, .33, 0, 1], [0, -.35, 0, -1]]) {
    const e = edgeAt(rect, nearestEdge(rect, x, y)); assert(e.nx * nx + e.ny * ny > .98);
  }
  for (const x of [.101, .102, .103]) {
    assert(Math.abs(edgeAt(rect, nearestEdge(rect, x, .375)).x - x) < 1e-8, "Small pointer moves track the continuous printed edge");
  }
  const travel = (a, b) => wrap(b - a + .5) - .5;
  function follow(start, target, fps, seconds) {
    let state = { position: start, velocity: 0 };
    for (let i = 0; i < Math.round(fps * seconds); i++) {
      const next = advancePeelEdge(state.position, target, state.velocity, 1 / fps);
      assert(Math.abs(travel(state.position, next.position)) * fps < .84, "A sudden pointer move cannot whip the fold around the perimeter");
      state = next;
    }
    return state;
  }
  const sweep = [30, 60, 120].map(fps => follow(.22, .69, fps, .4).position);
  assert(Math.max(...sweep) - Math.min(...sweep) < .01, "Sweeping around the print feels consistent at different frame rates");
  assert(advancePeelEdge(.22, .69, 0, 1 / 60).position - .22 < .004, "A fast sweep starts gently");
  assert(Math.abs(travel(follow(.98, .03, 60, 1).position, .03)) < .001, "The shortest path also works through the perimeter seam");
  const moving = follow(.2, .61, 60, .15);
  const reversing = advancePeelEdge(moving.position, .1, moving.velocity, 1 / 60);
  assert(reversing.velocity > 0 && reversing.velocity < moving.velocity, "Reversing the pointer eases out of existing motion");
  const mask = new Uint8ClampedArray(80 * 60 * 4);
  for (let y = 10; y < 50; y++) for (let x = 18; x < 70; x++) {
    if (x < 38 || x > 43 || y < 27 || y > 32) mask[(y * 80 + x) * 4 + 3] = 255;
  }
  const cutout = printOutline(mask, 80, 60);
  const edge = (x, y) => edgeAt(cutout, nearestEdge(cutout, x, y));
  assert(Math.abs(edge(-.5, 0).x + .275) < .015, "The fold starts at the die cut rather than the transparent image margin");
  assert(Math.abs(edge(0, 0).y) > .23, "A hole in the artwork cannot capture the peel");
  const tabMask = new Uint8ClampedArray(100 * 100 * 4);
  for (let y = 0; y < 100; y++) for (let x = 0; x < 90; x++) {
    if (x < 55 || y >= 46 && y < 54) tabMask[(100 * y + x) * 4 + 3] = 255;
  }
  const tab = printOutline(tabMask, 100, 100);
  assert(edgeAt(tab, nearestEdge(tab, .23, .04)).peelWidth < .053, "The underside cannot span through a thin die-cut letter");
  assert(edgeAt(tab, nearestEdge(tab, -.26, .5)).peelWidth > .16, "Broad paper still gets a full fold");
  const lengths = new Float32Array(CURL_SLICES);
  await transpile("sticker-curl-renderer", "renderer.mjs");
  const { curlPaintBounds } = await import(pathToFileURL(path.join(dir, "renderer.mjs")));
  const require = createRequire(import.meta.url);
  const sharp = createRequire(require.resolve("next/package.json"))("sharp");
  for (const job of [producer, account]) {
    const { print } = postingDesign(job);
    assert.ok(print, `${job.title} needs its own die-cut sticker`);
    const image = await sharp(path.join(root, "public", print.src)).metadata();
    assert.deepEqual([image.width, image.height, image.hasAlpha], [print.width, print.height, true]);
  }
  const designer = postingDesign({ key: "preview-designer" }).print, printHeight = designer.height / designer.width;
  const sampleWidth = 224, sampleHeight = Math.round(sampleWidth * printHeight);
  const alpha = await sharp(path.join(root, "public", designer.src)).resize(sampleWidth, sampleHeight, { fit: "fill" }).ensureAlpha().raw().toBuffer();
  const silhouette = printOutline(alpha, sampleWidth, sampleHeight), centre = measureOutline(silhouette);
  // On a 459px-wide Designer print these grips carry the flap about 54px above
  // or 41px below the flat sticker, past the old 13px canvas margin.
  for (const [x, y, edge, overhang] of [[.60, .595, "top", .11], [.38, .429, "bottom", .08]]) {
    const grip = stickerGrip(silhouette, centre, x - .5, (.5 - y) * printHeight);
    const pose = curlProfile(silhouette, grip.position, Math.min(1.48, grip.amount * 1.28), lengths, printHeight, centre);
    const bounds = curlPaintBounds(pose, lengths, printHeight);
    assert(Math.abs(bounds[edge]) >= printHeight / 2 + overhang, `Designer’s ${edge} flap fits at full pull`);
  }
  const freeLength = (pose, point) => (point.x - pose.hingeX) * pose.edge.nx + (point.y - pose.hingeY) * pose.edge.ny;
  for (const outline of [rect, cutout, tab]) {
    const corners = outline.filter(point => point.corner > .45), center = measureOutline(outline);
    for (let i = 0; i < outline.length; i++) for (const lift of [.58, 1.34]) {
      const pose = curlProfile(outline, i / outline.length, lift, lengths, outline === tab ? 1 : .75, center);
      assert(lengths.every(n => Number.isFinite(n) && n >= 0 && n <= pose.maxLength + 1e-6));
      assert(pose.radius > 0 && pose.angle < Math.PI);
      assert.equal(lengths[0], 0); assert.equal(lengths.at(-1), 0);
      assert(freeLength(pose, center) < 0, "The centre of the print stays on the attached side of the crease");
      assert(corners.some(point => freeLength(pose, point) > .001 &&
        Math.abs((point.x - pose.hingeX) * pose.edge.ny - (point.y - pose.hingeY) * pose.edge.nx) < pose.span),
        "A real convex corner is included throughout the perimeter, even at the middle of a side");
    }
  }
  const top = nearestEdge(rect, 0, .375);
  const poseAt = (position, lift) => curlProfile(rect, position, lift, lengths, .75);
  assert(poseAt(top, .2).angle < Math.PI / 2, "The first part of a lift shows the printed face");
  const hover = poseAt(top, .86);
  const straightDepth = hover.depth / .75;
  assert(straightDepth > .06 && straightDepth < .09 && hover.angle < 2,
    "Only a narrow lip lifts on a straight edge");
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const tip = nearestEdge(rect, sx * .5, sy * .375);
    const folded = poseAt(tip, .86), depth = folded.depth / .75;
    assert(depth > 1.7 * straightDepth && depth < .19 && folded.angle > hover.angle,
      "Each corner shows a little more backing than the straight sides");
    let last = poseAt(tip - .05, .86).edge;
    for (let i = 1; i <= 100; i++) {
      const t = tip - .05 + i / 1000, p = poseAt(t, .86).edge, contact = edgeAt(rect, t);
      assert(Math.hypot(p.x - contact.x, p.y - contact.y) < 1e-7, "The fold follows the perimeter continuously through a turn");
      assert(Math.acos(Math.min(1, p.nx * last.nx + p.ny * last.ny)) < .06, "The crease direction turns gradually at a corner");
      last = p;
    }
    let previous;
    for (let i = -12; i <= 12; i++) {
      const dx = i * .001;
      const t = nearestEdge(rect, sx * (.45 + dx), sy * (.325 - dx), previous);
      if (previous !== undefined) assert(Math.abs(travel(previous, t)) < .004,
        "A small move across the inside diagonal cannot switch abruptly between the two sides");
      previous = t;
    }
  }
  const raised = poseAt(top, 1.12);
  assert(raised.angle > Math.PI / 2 && raised.angle < Math.PI, "The reverse rolls into view as the lip turns over");
  assert(Math.abs(freeLength(raised, raised.edge) - raised.depth) < 1e-7, "The grip and fold use the same crease");
  const atCorner = poseAt(nearestEdge(rect, .5, .375), 1.12);
  assert(atCorner.edge.nx > .35 && atCorner.edge.ny > .35, "An outside corner peels diagonally");
  const letter = curlProfile(tab, nearestEdge(tab, .23, .04), 1.12, lengths, 1);
  assert(letter.depth < atCorner.depth * .5, "A narrow letter admits less depth at the grip");
  const sidePeak = poseAt(top, 1.34), cornerPeak = poseAt(nearestEdge(rect, .5, .375), 1.34);
  assert(sidePeak.depth > .32 * .75 && cornerPeak.depth > .45 * .75, "A full pull releases a substantial piece of paper");
  assert(sidePeak.radius > 3 * hover.radius && cornerPeak.radius > .075 * .75, "The bend opens into a bigger radius at full pull");
  for (const position of [top, nearestEdge(rect, .5, .375)]) {
    const radii = [.58, .75, 1, 1.18, 1.34].map(lift => poseAt(position, lift).radius);
    assert(radii.every((r, i) => !i || r > radii[i - 1]), "Successive inward pulls broaden the same roll");
  }
  for (const h of [.51, .75, 1.13]) {
    const print = printOutline(null, 100, 100 * h), center = measureOutline(print);
    for (const [x, y] of [[.5, 0], [-.5, 0], [0, h / 2], [.5, h / 2], [-.5, -h / 2]]) {
      const grips = [1, .84, .62, .35, .10, 0].map(r => stickerGrip(print, center, r * x, r * y));
      assert(grips[0].amount > .5 && grips[0].amount < .8);
      for (let i = 1; i <= 3; i++) assert(grips[i].amount > grips[i - 1].amount, "The edge peels further as the hand moves into the print");
      assert(grips[3].amount > 2 * grips[0].amount, "The deep pull is visibly stronger than catching the rim");
      assert.equal(grips[4].amount, 0); assert.equal(grips[5].amount, 0, "The centre is a genuinely flat rest area");
      assert(Math.abs(travel(grips[0].position, grips[3].position)) < .012, "An inward pull carries its original rim through the motion");
    }
  }
  await fs.writeFile(path.join(dir, "art.mjs"), [
    'import { Texture } from "three";',
    'export const boardSurfaceTexture = () => new Texture(), postingTexture = boardSurfaceTexture, noticeboardSign = boardSurfaceTexture, postingGroupLabel = boardSurfaceTexture;',
  ].join("\n"));
  globalThis.document = { body: {} }; globalThis.getComputedStyle = () => ({ getPropertyValue: () => "Arial" });
  const { FieldNoticeboard } = await import(pathToFileURL(path.join(dir, "board.mjs")));
  const jobs = ["project-manager-nyc", "preview-creative-strategist", "preview-designer",
    ...Array.from({ length: 20 }, (_, i) => "new-role-" + i)].map((key, i) =>
    ({ key, title: ["Project Manager", "Creative Strategist", "Designer"][i] ?? "Role " + i,
      team: i === 0 ? "Production" : i === 2 ? "Design" : "Creative",
      employmentType: i === 0 ? "Full time" : null, source: i === 2 || i > 8 && i % 2 ? "partner" : undefined }));
  const resources = [], board = new FieldNoticeboard(jobs, () => .3, -21, -10.5, resources);
  const camera = new THREE.PerspectiveCamera(60, 1, .06, 450);
  const visible = () => [...board.papers].filter(([, p]) => p.visible);
  const formats = [
    { w: 1366, h: 820, vertical: false }, { w: 390, h: 844, touch: true, vertical: true },
    { w: 320, h: 914, vertical: true }, { w: 850, h: 390, vertical: false },
    { w: 1000, h: 1001, vertical: true }, { w: 1024, h: 1024, vertical: true },
    { w: 844, h: 390, touch: true, vertical: true }, { w: 1024, h: 768, touch: true, vertical: false },
    { w: 740, h: 420, vertical: true }, { w: 2560, h: 900, vertical: false },
  ];
  for (const { w, h, touch = false, vertical } of formats) {
    board.resize(w, h, 60, touch); board.setFilter(null); board.update(1, 1, true);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    assert.deepEqual(visible().map(([job]) => job.key), jobs.map(job => job.key));
    assert.equal(board.group.children.length, jobs.length);
    assert.equal(board.corkHeight > board.corkWidth, vertical, `Physical board orientation at ${w}×${h}`);
    const active = board.structures.filter(part => part.visible);
    assert.equal(active.length, 1, "Only one physical board draws");
    assert.deepEqual(active[0].scale.toArray(), [1, 1, 1], "Timber and sign proportions stay native");
    const firstRow = jobs.slice(0, 3).map(job => board.papers.get(job).position);
    if (vertical) {
      assert(firstRow[0].y > firstRow[1].y && firstRow[1].y > firstRow[2].y, "Portrait postings run down the cork");
    } else {
      assert(firstRow[0].x < firstRow[1].x && firstRow[1].x < firstRow[2].x, "Wide postings run across the cork");
    }
    const internal = board.headings.get("pathetic"), partners = board.headings.get("partner");
    assert(internal.visible && partners.visible);
    for (const [job, p] of visible()) {
      const heading = job.source === "partner" ? partners : internal;
      for (const u of [-.5, .5]) for (const v of [-.5, .5]) {
        const local = new THREE.Vector3(u, v, 0).applyMatrix4(p.matrix);
        assert(Math.abs(local.x) < board.corkWidth / 2 && Math.abs(local.y) < board.corkHeight / 2, "Pins and stickers fit inside the frame");
        assert(local.y < heading.position.y - heading.scale.y / 2, "Prints clear their own heading");
        if (!vertical) assert(job.source === "partner" ? local.x > 0 : local.x < 0, "Employers occupy opposite sides");
        if (vertical && job.source !== "partner") assert(local.y > partners.position.y + partners.scale.y / 2, "Internal jobs precede the partner heading");
      }
    }
    for (const sign of [-1, 1]) {
      board.panPixels(sign * 90000, sign * 90000, true); board.update(1, 1, true);
      const end = board.pan.clone(); board.panPixels(sign * 90000, sign * 90000, true);
      assert(end.equals(board.pan), "Continuing to drag against either edge cannot wrap or drift");
    }
    for (const job of jobs) {
      board.centerJob(job); board.update(1, 1, true); board.cameraPosition(camera.position); camera.updateMatrixWorld();
      const point = board.papers.get(job).getWorldPosition(new THREE.Vector3()).project(camera);
      assert(Math.abs(point.x) < 1 && Math.abs(point.y) < 1, "Keyboard focus brings every role into view");
    }
    board.setFilter("Production"); board.update(1, 1, true);
    assert.deepEqual(visible().map(([job]) => job.key), [jobs[0].key]);
    board.cameraPosition(camera.position); camera.updateMatrixWorld();
    const single = board.papers.get(jobs[0]).getWorldPosition(new THREE.Vector3()).project(camera);
    assert(Math.abs(single.y) < .5, "A single filtered role opens in view");
    board.panPixels(5000, 5000, true);
    if (!vertical) assert.equal(board.pan.length(), 0, "A single role stays framed on a wide board");
    board.setFilter("Absent"); assert.equal(visible().length, 0);
    board.setFilter("Design", { source: "partner", query: "  DESiGn  " });
    assert.deepEqual(visible().map(([job]) => job.key), [jobs[2].key]);
    assert(!internal.visible && partners.visible && board.includes(jobs[2]) && !board.includes(jobs[0]));
    board.setFilter("Design", { source: "pathetic", query: "" });
    assert.equal(visible().length, 0); assert(!internal.visible && !partners.visible);
    board.setFilter(null, { source: "pathetic", query: "full MANAG" });
    assert.deepEqual(visible().map(([job]) => job.key), [jobs[0].key], "Search includes both job title and employment type; unclassified jobs default to Pathetic");
    board.setFilter(null); board.update(0, .016, true);
  }
  const rear = board.center.clone().add(new THREE.Vector3(.3, 0, -2));
  const front = board.cameraPosition(new THREE.Vector3());
  for (const [from, to] of [[rear, front], [front, rear]]) {
    const path = board.pathAroundBoard(from, to);
    assert(path && path.getPointAt(0).distanceTo(from) < 1e-6 && path.getPointAt(1).distanceTo(to) < 1e-6);
    assert(path.getSpacedPoints(100).every(point => !board.hitBounds.containsPoint(point)), "The camera clears the timber from either side");
  }
  const step = board.center.clone(); board.constrainWalk(step, front);
  assert(!board.hitBounds.containsPoint(step), "Walking through the frame must stop at the board");
  const empty = new FieldNoticeboard([], () => 0, -21, -10.5, resources);
  empty.resize(390, 844, 60); empty.panPixels(10000, 10000, true); empty.update(1, .016, true);
  assert.equal(empty.pan.length(), 0, "An empty board has no pan");
  const mobile = new FieldNoticeboard(BREAKOUT_JOBS, () => 0, -21, -10.5, resources);
  for (const [w, h, inset] of [[390, 750, 72], [320, 568, 72], [430, 844, 106], [844, 390, 92], [768, 1024, 92]]) {
    mobile.resize(w, h, 60, true, inset);
    camera.aspect = w / h; camera.fov = 60; camera.updateProjectionMatrix();
    for (const team of [null, "Production"]) {
      mobile.setFilter(team); mobile.panPixels(0, 90000, true);
      mobile.cameraPosition(camera.position); camera.updateMatrixWorld();
      const rail = mobile.center.clone().add(new THREE.Vector3(0, -mobile.corkHeight / 2 - .1175, .115)).project(camera);
      assert((1 + rail.y) * h / 2 >= inset - 1, `The lower timber rail clears the controls and safe area at ${w}×${h}`);
    }
    mobile.resize(w, h - 60, 60, true, inset);
    assert.equal(mobile.pan.y, mobile.limits.y, "The bottom stays in reach when the browser toolbar expands");
  }
  const compact = new FieldNoticeboard([...jobs.slice(0, 3), producer], () => 0, -21, -10.5, resources);
  compact.resize(1440, 900, 60);
  camera.fov = 60; camera.aspect = 1440 / 900; camera.updateProjectionMatrix();
  compact.cameraPosition(camera.position); camera.updateMatrixWorld();
  for (const print of compact.papers.values()) {
    for (const x of [-.5, .5]) for (const y of [-.5, .5]) {
      const corner = new THREE.Vector3(x, y, 0).applyMatrix4(print.matrix).add(compact.center).project(camera);
      assert(Math.abs(corner.x) < 1 && Math.abs(corner.y) < .90, "All four stickers fit on the opening desktop board");
    }
  }
  for (const [w, h] of [[320, 914], [390, 844], [768, 1024]]) {
    compact.resize(w, h, 78, true); compact.setFilter(null);
    camera.fov = 78; camera.aspect = w / h; camera.updateProjectionMatrix();
    compact.cameraPosition(camera.position); camera.updateMatrixWorld();
    const y = compact.corkHeight / 2 + .26;
    for (const x of [-.81, .81]) {
      const corner = compact.center.clone().add(new THREE.Vector3(x, y + .15, .03)).project(camera);
      assert(Math.abs(corner.x) < 1 && (1 - corner.y) * h / 2 > 70, "The full printed title opens below the phone nav");
    }
    compact.panPixels(0, 90000, true);
    compact.cameraPosition(camera.position); camera.updateMatrixWorld();
    const last = compact.papers.get(jobs[2]);
    const corner = new THREE.Vector3(.5, -.5, 0).applyMatrix4(last.matrix).add(compact.center).project(camera);
    assert((1 + corner.y) * h / 2 > 54, "The last sticker clears the field controls");
  }
  compact.resize(1920, 1080, 60);
  const hardware = compact.pins;
  assert.equal(hardware.heads.count, 13);
  assert.equal(hardware.needles.count, 13);
  assert.equal(hardware.heads.geometry.type, "LatheGeometry");
  const swatches = new Set(hardware.pins.map((_, i) => {
    const tint = new THREE.Color(); hardware.heads.getColorAt(i, tint); return tint.getHex();
  }));
  assert.equal(swatches.size, 3, "All three office colours use the same hardware geometry");
  for (const pin of hardware.pins) {
    assert(Math.min(pin.u, 1-pin.u) * hardware.width < .26 && Math.min(pin.v, 1-pin.v) * hardware.height < .26,
      "Spare pins start in loose bunches by the corners");
  }
  hardware.place(0, 45, 38);
  const pinHome = [hardware.pins[0].u, hardware.pins[0].v];
  compact.resize(390, 844, 68, true); compact.resize(1920, 1080, 60);
  assert.deepEqual([hardware.pins[0].u, hardware.pins[0].v], pinHome);
  hardware.place(1, -1e7, 1e7);
  assert.deepEqual([hardware.pins[1].u, hardware.pins[1].v], [0, 1], "Dropping outside seats at the cork edge");

  compact.layer = { style: {}, parentElement: { dataset: {}, setAttribute() {}, removeAttribute() {}, matches: () => false }, querySelectorAll: () => [] };
  const partnerPaper = compact.papers.get(jobs[2]), internalPaper = compact.papers.get(jobs[0]);
  const partnerTitle = compact.headings.get("partner"), titleSize = partnerTitle.scale.clone();
  compact.setFilter(null, { source: "partner", query: "" }, true);
  let motion = compact.filterMotion.pause(0);
  motion.seek(.065, false);
  assert(internalPaper.visible && internalPaper.material.opacity > 0 && internalPaper.material.opacity < 1, "Departing prints stay on the cork as they pop away");
  assert(partnerTitle.material.opacity < .5 && partnerTitle.scale.equals(titleSize), "The heading just fades when changing lanes");
  motion.seek(.24, false);
  assert(!internalPaper.visible && partnerTitle.material.opacity === 1 && partnerPaper.visible);
  compact.setFilter(null, { source: "pathetic", query: "" }, true);
  compact.filterMotion.pause(0).seek(.10, false);
  compact.setFilter(null, { source: null, query: "" }, true);
  motion = compact.filterMotion;
  motion.progress(1);
  assert(!compact.filterMotion && [...compact.papers.values(), ...compact.headings.values()].every(p => p.visible && p.material.opacity === 1),
    "Changing filters mid-pop settles on the most recent results");
  assert.deepEqual([hardware.pins[0].u, hardware.pins[0].v], pinHome, "Filtering keeps the user's pins in place");
  compact.setFilter(null, { source: "partner", query: "" }, false);
  assert(!compact.filterMotion && !internalPaper.visible, "Reduced-motion filtering settles immediately");
  compact.layer = null;
  new Set(resources).forEach(r => r.dispose());
  console.log(`Noticeboard passed in ${formats.length} viewport and input combinations, including movable 3D pins, interrupted filter transitions, role URLs and perimeter folds.`);
} finally {
  delete globalThis.document; delete globalThis.getComputedStyle;
  await fs.rm(dir, { recursive: true, force: true });
}
