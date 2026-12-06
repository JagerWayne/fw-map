import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import raw from "./data/factories.json";
import heightsUrl from "./data/malta-height.bin?url";
import townsUrl from "./data/malta-towns.bin?url";
import {
  arrivalTimeS, BlastInput, BlastResult, computeBlast, EXPLOSIVES, ExplosiveId, overpressureAtGround, raycastHeightfield,
} from "./sim/blastPhysics.ts";
import { BlastPool, Shake, Sound, worldPos } from "./fx.ts";
import { Projectiles } from "./projectiles.ts";
import { warhead, WEAPONS } from "./sim/weapons.ts";
import { createShell, type Mode } from "./ui/shell.ts";
import { HAZE, PixelPass, skyTexture } from "./gfx/pixel.ts";
import { createSea } from "./gfx/water.ts";
import { Clouds } from "./gfx/clouds.ts";
import { createStrike, GROUPS, size } from "./strike.ts";
import type { Ctx, Site } from "./ctx.ts";
import { Debris, MAX_DEBRIS } from "./debris.ts";
import { createFlight } from "./flight/flight.ts";
import { CELL, COLS, LAT0, LAT1, LOCALITIES, LON0, LON1, LOW_QUALITY, nearestLocality, ROWS, Terrain, toXZ, view, WU } from "./terrain.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const TOUCH = matchMedia("(pointer: coarse)").matches;
const shell = createShell();
let mode: Mode = "map";

// ---- data -----------------------------------------------------------------
const sites: Site[] = (raw as { id: string; name: string; locality?: string; lat: number; lon: number }[])
  .filter((r) => r.lat > LAT0 && r.lat < LAT1 && r.lon > LON0 && r.lon < LON1)
  .map((r) => {
    const [x, z] = toXZ(r.lon, r.lat);
    return { id: r.id, name: r.name, locality: r.locality ?? nearestLocality(x, z).name, lat: r.lat, lon: r.lon, x, z };
  });
if (!sites.length) {
  const b = $("banner");
  b.hidden = false;
  b.textContent = "No factory data in src/data/factories.json. Run `npm run extract` (see scripts/extract.mjs). Shift+click the terrain to place a custom site meanwhile.";
}

// ---- scene ----------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); // only beacons render at this res; the scene goes through the low-res pixel pass
const pixel = new PixelPass(renderer);
$("app").appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = skyTexture();
scene.fog = new THREE.Fog(HAZE, 600, 3000); // retuned every frame from camera distance (see loop)
const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 6000);
const mid = toXZ(14.43, 35.93);
camera.position.set(mid[0] * WU, 330, mid[1] * WU + 330);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(mid[0] * WU, 0, mid[1] * WU);
controls.enableDamping = true; controls.maxPolarAngle = 1.45; controls.minDistance = 3; controls.maxDistance = 1800;
controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE }; // one finger pans the map (damped), two pinch-zoom and rotate

scene.add(new THREE.HemisphereLight(0xdff0ff, 0x6a8a50, 1.5));
const sun = new THREE.DirectionalLight(0xfff4dc, 2.6);
sun.position.set(-300, 500, 200);
scene.add(sun);

const hbuf = await (await fetch(heightsUrl)).arrayBuffer(); // 4-byte header (cols, rows) then Int16 metres
const tbuf = await (await fetch(townsUrl)).arrayBuffer(); // 4-byte header then 1 byte per cell, 1 = town (scripts/build-towns.mjs)
const terrain = new Terrain(new Int16Array(hbuf, 4), new Uint8Array(tbuf, 4));
scene.add(terrain.group);
const water = createSea(terrain.seaDist, COLS, ROWS), sea = water.mesh;
const clouds = new Clouds(terrain, LOW_QUALITY ? 18 : 34);
scene.add(clouds.group);
sea.position.set(0, 0.5 * WU * view.ve, 0); // plane centred on the origin; the shader maps world x/z onto the grid
scene.add(sea);

const debris = new Debris(terrain);
scene.add(debris.mesh);
const blast = new BlastPool();
scene.add(blast.group);
const shake = new Shake();
const sound = new Sound();

// ---- markers --------------------------------------------------------------
const markerRoot = new THREE.Group();
pixel.overlay.add(markerRoot); // beacons stay crisp at full resolution, drawn over the pixel image
const pickables: THREE.Object3D[] = [];
const pinMat = new THREE.MeshBasicMaterial({ color: 0xff3b3b });
function addMarker(s: Site) {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 7, 8).translate(0, 3.5, 0), pinMat);
  const head = new THREE.Mesh(new THREE.SphereGeometry(1.3, 16, 12).translate(0, 8, 0), pinMat);
  for (const m of [pole, head]) { m.userData.site = s; pickables.push(m); g.add(m); }
  g.position.set(s.x * WU, terrain.heightAt(s.x, s.z) * WU * view.ve, s.z * WU);
  g.userData.site = s;
  markerRoot.add(g);
}
sites.forEach(addMarker);
// fireworks-factory beacons: hidden unless switched on in Settings (saved)
const showFw = $<HTMLInputElement>("show-fw");
showFw.checked = localStorage.getItem("fw-map.factories") !== "0";
const syncFw = () => markerRoot.children.forEach((m) => { if (m.userData.site) m.visible = showFw.checked; });
showFw.onchange = () => { localStorage.setItem("fw-map.factories", showFw.checked ? "1" : "0"); syncFw(); };
syncFw();
/** Target reticle: one orange ring + pole that moves to the picked place (beacon or any spot). */
const reticle = new THREE.Group();
{
  const m = new THREE.MeshBasicMaterial({ color: 0xffa020 });
  reticle.add(new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.3, 6, 24).rotateX(Math.PI / 2).translate(0, 0.3, 0), m),
    new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 10, 6).translate(0, 5, 0), m));
  reticle.visible = false;
  markerRoot.add(reticle);
}
const placeReticle = () => {
  reticle.visible = !!sel;
  if (sel) reticle.position.set(sel.x * WU, terrain.heightAt(sel.x, sel.z) * WU * view.ve, sel.z * WU);
};

// ---- state ----------------------------------------------------------------
let sel: Site | null = null;
let hudFocus: { site: Site; inp: BlastInput } | null = null; // weapon impact shown in the HUD instead of the selected site
let ringSite: Site | null = null;
let result: BlastResult | null = null;
let detonated = false, removedCols = 0, counting = false, cdTimer = 0;
/** Attack flow: target picked -> act chosen -> ready (floating Detonate / Fire button). */
let act: "explode" | "weapon" | null = null, ready = false;
const ringGroup = new THREE.Group();
scene.add(ringGroup);
const ringVisible = [true, true, true, true];

const el = {
  neqR: $<HTMLInputElement>("neq-r"), neqN: $<HTMLInputElement>("neq-n"), expl: $<HTMLSelectElement>("expl"),
  burst: $<HTMLSelectElement>("burst"), h: $<HTMLInputElement>("h-n"), ws: $<HTMLInputElement>("ws"),
  wd: $<HTMLInputElement>("wd"), dl: $<HTMLInputElement>("dl"), vs: $<HTMLInputElement>("vs"), sk: $<HTMLInputElement>("sk"),
};
for (const [id, v] of Object.entries(EXPLOSIVES)) el.expl.add(new Option(`${v.label} (RE ${v.re})`, id));
el.expl.value = "perchlorate";

const input = (): BlastInput => ({
  neqKg: Math.max(1, +el.neqN.value || 1),
  explosive: el.expl.value as ExplosiveId,
  burstHeightM: el.burst.value === "air" ? Math.max(1, +el.h.value || 1) : 0,
});
/** What the HUD previews for the target: the charge (Explode) or the chosen weapon's warhead (Weapon). */
const predict = (): BlastInput => (act === "weapon" ? { ...warhead(strike.weapon), burstHeightM: strike.fuzeAgl } : input());
const windMs = (): [number, number] => {
  const s = +el.ws.value, d = (+el.wd.value * Math.PI) / 180;
  return [Math.sin(d) * s, -Math.cos(d) * s]; // +z is south
};

// ---- rings ----------------------------------------------------------------
function buildRings() {
  ringGroup.clear();
  if (!ringSite || !result) return;
  result.rings.forEach((r, k) => {
    if (r.radiusM < 1) return;
    const pts: THREE.Vector3[] = [];
    for (let a = 0; a < 160; a++) {
      const t = (a / 160) * Math.PI * 2, x = ringSite!.x + Math.cos(t) * r.radiusM, z = ringSite!.z + Math.sin(t) * r.radiusM;
      pts.push(new THREE.Vector3(x * WU, terrain.heightAt(x, z) * WU * view.ve + 0.4, z * WU));
    }
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 240, Math.max(0.12, r.radiusM * WU * 0.004), 4, true),
      new THREE.MeshBasicMaterial({ color: r.color }),
    );
    tube.visible = ringVisible[k];
    tube.userData.k = k;
    ringGroup.add(tube);
  });
}

// ---- HUD ------------------------------------------------------------------
const fmt = (n: number, d = 0) => n.toLocaleString(undefined, { maximumFractionDigits: d });
function updateHud() {
  const body = $("hud-body");
  const f = hudFocus ?? (sel ? { site: sel, inp: predict() } : null);
  if (!f) {
    body.innerHTML = "<p>Pick a target on the map to see blast metrics.</p>";
    shell.peek(TOUCH ? "Tap the map to pick a target" : "Click the map to pick a target");
    ringGroup.clear();
    return;
  }
  const s = f.site, inp = f.inp;
  ringSite = s;
  result = computeBlast(inp);
  const r = result, c = r.crater;
  const outer = r.rings.reduce((x, y) => (y.psi < x.psi ? y : x));
  const what = hudFocus ? fmt(inp.neqKg) + " kg" : act === "weapon" ? strike.weaponLabel : act === "explode" ? fmt(inp.neqKg) + " kg" : "pick Explode or Weapon";
  shell.peek(`${detonated ? "💥 " : "🎯 "}${s.name} · ${what}${act || hudFocus ? ` · ${outer.psi} psi to ${fmt(outer.radiusM)} m` : ""}`);
  const rows = r.rings.map((x, k) =>
    `<tr><td><label><input type="checkbox" data-ring="${k}" ${ringVisible[k] ? "checked" : ""}><span class="sw" style="background:#${x.color.toString(16).padStart(6, "0")}"></span>${x.psi} psi</label></td>
     <td>${fmt(x.radiusM)}</td><td>${fmt(x.arrivalS, 1)}</td><td>${fmt(x.windKmh)}</td><td>${fmt(x.splDb)}</td><td>${fmt(x.thermalKJm2, 1)}</td></tr>`).join("");
  const foot = r.rings.map((x) => {
    const f = terrain.footprint(s.x, s.z, x.radiusM);
    const names = LOCALITIES.filter((l) => Math.hypot(l.x - s.x, l.z - s.z) <= x.radiusM).map((l) => l.name);
    return `<tr><td>${x.psi} psi</td><td>${f.urbanKm2.toFixed(2)}</td><td>${f.ruralKm2.toFixed(2)}</td>
      <td style="text-align:left;max-width:170px"><small>${names.length ? names.join(", ") : "none"}</small></td></tr>`;
  }).join("");
  body.innerHTML = `
    <p><b>${s.name}</b> · ${s.locality}<br><small>${s.lat.toFixed(5)}°N ${s.lon.toFixed(5)}°E · ${detonated ? "DETONATED" : "prediction"}</small></p>
    <p><small>TNT-eq ${fmt(r.tntKg)} kg · effective (ground reflection) ${fmt(r.effKg)} kg</small></p>
    <h4>Overpressure zones</h4>
    <table><tr><th>Zone</th><th>R (m)</th><th>Arrival (s)</th><th>Wind (km/h)</th><th>SPL (dB)</th><th>Thermal (kJ/m²)</th></tr>${rows}</table>
    <h4>Crater (true scale)</h4>
    <p>Diameter ${fmt(c.diameterM, 1)} m · depth ${fmt(c.depthM, 1)} m · ejecta ${fmt(c.ejectaM3)} m³</p>
    <h4>Thermal &amp; seismic</h4>
    <p>Fireball radius ${fmt(r.fireballM)} m · seismic ML ≈ ${r.seismicMl.toFixed(1)}</p>
    <h4>Affected footprint (land)</h4>
    <table><tr><th>Zone</th><th>Urban km²</th><th>Rural km²</th><th>Localities inside</th></tr>${foot}</table>
    ${detonated ? `<p>Voxel columns carved: ${removedCols} · debris in flight: ${debris.activeCount} (cap ${MAX_DEBRIS})</p>` : ""}
    <p><small>Kinney-Graham overpressure + Hopkinson-Cranz scaling; coastline, terrain and locality extents are approximate. Not a hazard assessment.</small></p>`;
  buildRings();
}
$("hud-body").addEventListener("change", (e) => {
  const t = e.target as HTMLInputElement;
  if (t.dataset.ring === undefined) return;
  const k = +t.dataset.ring;
  ringVisible[k] = t.checked;
  ringGroup.children.forEach((m) => { if (m.userData.k === k) m.visible = t.checked; });
});

// ---- modal ----------------------------------------------------------------
const sync = () => {
  $("ws-v").textContent = el.ws.value; $("wd-v").textContent = el.wd.value;
  $("vs-v").textContent = el.vs.value; $("sk-v").textContent = el.sk.value;
  localStorage.setItem("fw-map.shake", el.sk.value);
  $("h-row").hidden = el.burst.value !== "air";
  $("re-val").textContent = `RE ${EXPLOSIVES[el.expl.value as ExplosiveId].re}`;
  $("fm-type").textContent = EXPLOSIVES[el.expl.value as ExplosiveId].label;
  for (const b of document.querySelectorAll<HTMLElement>("#cd-chips [data-s]")) b.classList.toggle("on", b.dataset.s === el.dl.value);
  $("fire-x").textContent = +el.dl.value > 0 ? "⏱ Start Countdown" : "💥 Detonate";
  if (sel) { updateHud(); updateAction(); }
};
const slToKg = (v: number) => 50 * Math.pow(1000, v / 1000);
el.neqR.oninput = () => { el.neqN.value = String(Math.round(slToKg(+el.neqR.value))); sync(); };
el.neqN.oninput = () => {
  el.neqR.value = String(Math.max(0, Math.min(1000, (1000 * Math.log(Math.max(1, +el.neqN.value) / 50)) / Math.log(1000))));
  sync();
};
for (const k of ["expl", "burst", "h", "ws", "wd", "dl", "vs", "sk"] as const) el[k].addEventListener("input", sync);
el.sk.value = localStorage.getItem("fw-map.shake") ?? "40";

// quantity − / +: one step of the current order of magnitude (24 -> 34 / 14, 100 -> 200 / 90)
const stepQty = (dir: 1 | -1) => {
  const v = Math.max(1, Math.round(+el.neqN.value || 1)), st = 10 ** Math.floor(Math.log10(dir > 0 ? v : Math.max(1, v - 1)));
  el.neqN.value = String(Math.min(1e6, Math.max(1, v + dir * st))); el.neqN.dispatchEvent(new Event("input"));
};
$("q-minus").onclick = () => stepQty(-1); $("q-plus").onclick = () => stepQty(1);
for (const b of document.querySelectorAll<HTMLElement>("#cd-chips [data-s]")) b.onclick = () => { el.dl.value = b.dataset.s!; sync(); };
for (const b of document.querySelectorAll<HTMLElement>("#qty-presets [data-kg]")) b.onclick = () => { el.neqN.value = b.dataset.kg!; el.neqN.dispatchEvent(new Event("input")); };

const goal = { target: new THREE.Vector3(), pos: new THREE.Vector3(), on: false };
// map pills: zoom and re-centre (same eased goal as double-tap zoom)
const home = { pos: camera.position.clone(), target: controls.target.clone() };
const zoomBy = (k: number) => {
  const off = camera.position.clone().sub(controls.target).multiplyScalar(k);
  off.setLength(Math.min(controls.maxDistance, Math.max(controls.minDistance, off.length())));
  goal.target.copy(controls.target); goal.pos.copy(controls.target).add(off); goal.on = true;
};
$("mc-in").onclick = () => zoomBy(0.6); $("mc-out").onclick = () => zoomBy(1 / 0.6);
$("mc-home").onclick = () => { goal.target.copy(home.target); goal.pos.copy(home.pos); goal.on = true; };
// ---- floating attack menu ---------------------------------------------------
// Opens beside the tapped spot. One screen at a time (root -> explode / weapon -> type list / extra); Back pops, red X closes.
const fmenu = $("fmenu");
let stack = ["root"], anchor = { x: innerWidth / 2, y: innerHeight / 2 };
const PHONE = matchMedia("(max-width: 639px)");
function placeMenu() {
  fmenu.hidden = false;
  fmenu.classList.toggle("dock", PHONE.matches); // phones: docked above the peeked panel (CSS), so the reticle and rings stay visible
  if (PHONE.matches) { fmenu.style.left = fmenu.style.top = ""; return; }
  const r = fmenu.getBoundingClientRect(), top = $("topbar").offsetHeight + 6, gap = 18;
  let x, y;
  if (anchor.x + gap + r.width <= innerWidth - 8 || anchor.x - gap - r.width >= 8) { // beside the tap point, on whichever side fits
    x = anchor.x + gap + r.width <= innerWidth - 8 ? anchor.x + gap : anchor.x - gap - r.width;
    y = anchor.y - r.height / 2;
  } else { // narrow screen: above or below it, whichever has more room
    x = anchor.x - r.width / 2;
    y = anchor.y - top > innerHeight - anchor.y ? anchor.y - gap - r.height : anchor.y + gap;
  }
  x = Math.min(Math.max(8, x), innerWidth - r.width - 8);
  y = Math.min(Math.max(top, y), innerHeight - r.height - 8);
  fmenu.style.left = x + "px"; fmenu.style.top = Math.max(top, y) + "px";
}
function showScreen(name: string) {
  for (const sc of fmenu.querySelectorAll<HTMLElement>(".fm-screen")) sc.hidden = sc.dataset.screen !== name;
  $("fm-back").style.visibility = stack.length > 1 ? "visible" : "hidden";
  if (name === "weapon") { $("fm-weapon").textContent = strike.weaponLabel; $("fm-note").textContent = strike.weapon.note; }
  if (name === "weapons") buildWeaponList();
  placeMenu();
}
function goScreen(name: string) { stack.push(name); showScreen(name); }
function backScreen() {
  if (stack.length > 1) stack.pop();
  showScreen(stack[stack.length - 1]);
}
/** Open the menu on its current screen; phones keep the panel at its one-line peek while it is up. */
function openMenu() { shell.collapse(); showScreen(stack[stack.length - 1]); updateChip(); }
/** Collapsed menu: a chip beside the reticle (Target · quantity, Edit, ✕). */
function updateChip() {
  const chip = $("tchip");
  chip.hidden = !sel || !fmenu.hidden || mode !== "map";
  if (chip.hidden) return;
  $("tc-text").textContent = `Target · ${act === "weapon" ? strike.weaponLabel : act === "explode" ? fmt(input().neqKg) + " kg" : sel!.name}`;
}
const chipPos = new THREE.Vector3();
function placeChip() { // follows the reticle each frame
  const chip = $("tchip");
  if (chip.hidden || !sel) return;
  chipPos.set(sel.x * WU, terrain.heightAt(sel.x, sel.z) * WU * view.ve, sel.z * WU).project(camera);
  const w = chip.offsetWidth, h = chip.offsetHeight, top = $("topbar").offsetHeight + 6;
  const x = Math.min(Math.max(8, (chipPos.x * 0.5 + 0.5) * innerWidth - w / 2), innerWidth - w - 8);
  const y = Math.min(Math.max(top, (-chipPos.y * 0.5 + 0.5) * innerHeight - h - 26), innerHeight - h - 90);
  chip.style.transform = `translate(${x}px, ${y}px)`;
}
// explosive types and weapons as big list buttons (same style as the menu)
for (const [id, v] of Object.entries(EXPLOSIVES)) {
  const b = document.createElement("button"); b.className = "fm-btn"; b.textContent = `${v.label} · RE ${v.re}`;
  b.onclick = () => { el.expl.value = id; sync(); backScreen(); };
  $("fm-types").appendChild(b);
}
function buildWeaponList() {
  const list = $("fm-weapons");
  if (!list.childElementCount) for (const [g, f] of GROUPS) {
    const h = document.createElement("div"); h.className = "fm-group"; h.textContent = g; list.appendChild(h);
    for (const w of WEAPONS.filter(f)) {
      const b = document.createElement("button"); b.className = "fm-btn"; b.dataset.id = w.id; b.textContent = `${w.label} · ${size(w)}`;
      b.onclick = () => { strike.setWeapon(w.id); backScreen(); };
      list.appendChild(b);
    }
  }
  for (const b of list.querySelectorAll<HTMLElement>("[data-id]")) b.classList.toggle("on", b.dataset.id === strike.weapon.id);
}
fmenu.addEventListener("click", (e) => {
  const t = e.target as HTMLElement, go = t.closest<HTMLElement>("[data-go]"), a = t.closest<HTMLElement>("[data-act]");
  if (go) { sound.tick(); goScreen(go.dataset.go!); }
  else if (a) { sound.tick(); act = a.dataset.act as "explode" | "weapon"; stack = ["root", act]; showScreen(act); updateHud(); }
  else if (t.closest(".fm-fire")) { // fire straight away, then collapse the menu into the target chip
    if (!sel || counting) return;
    ready = true; fmenu.hidden = true; updateChip(); updateAction(); updateHud(); strikeNow();
  }
});
$("fm-back").onclick = backScreen;
$("tc-edit").onclick = () => { sound.tick(); stack = act ? ["root", act] : ["root"]; openMenu(); };
$("tc-x").onclick = () => clearTarget();
shell.onSheet = () => { if (!fmenu.hidden) { fmenu.hidden = true; updateChip(); } }; // panel dragged up: menu steps aside, target stays
addEventListener("keydown", (e) => { if (e.key === "Escape" && !fmenu.hidden) { e.preventDefault(); stack.length > 1 ? backScreen() : clearTarget(); } });

/** Pick a target; the menu opens at screen point `at` (the tap) on its first screen. */
function select(s: Site, at?: { x: number; y: number }) {
  if (counting) return;
  sel = s; hudFocus = null; ready = false; // act is remembered: later taps reopen straight on Explode / Weapon
  if (mode !== "map") setMode("map");
  $("m-name").textContent = s.name;
  $("m-meta").textContent = `${s.locality} · ${s.lat.toFixed(5)}°N, ${s.lon.toFixed(5)}°E`;
  if (at) anchor = at;
  stack = act ? ["root", act] : ["root"];
  placeReticle(); sync(); updateHud(); openMenu(); updateAction();
  if (PHONE.matches && at) liftTarget(at.y);
}
/** Phones: pan the camera so the reticle sits in the upper viewport, clear of the docked menu. */
function liftTarget(y: number) {
  const want = innerHeight * 0.28;
  if (y <= want || !sel) return;
  const pick = (cy: number) => {
    ndc.set(0, -(cy / innerHeight) * 2 + 1); ray.setFromCamera(ndc, camera);
    const o = ray.ray.origin, d = ray.ray.direction, dm = new THREE.Vector3(d.x / WU, d.y / (WU * view.ve), d.z / WU).normalize();
    return raycastHeightfield([o.x / WU, o.y / (WU * view.ve), o.z / WU], [dm.x, dm.y, dm.z], (x, z) => terrain.heightAt(x, z), 120000, 30);
  };
  const b = pick(want), c = pick(y); // ground under the wanted row and under the tapped row
  if (!b || !c) return;
  const v = new THREE.Vector3((c[0] - b[0]) * WU, 0, (c[2] - b[2]) * WU); // translating the camera by this puts the tapped point where `want` was
  goal.target.copy(controls.target).add(v); goal.pos.copy(camera.position).add(v); goal.on = true;
}
function clearTarget() {
  if (counting) return;
  sel = null; hudFocus = null; act = null; ready = false; fmenu.hidden = true;
  placeReticle(); updateHud(); updateAction();
}
$("m-close").onclick = clearTarget;
/** The floating action button: re-strike the existing target once fired, Abort during the countdown. */
function updateAction() {
  $("go").hidden = counting || !sel || !ready || mode !== "map";
  $("go").textContent = act === "weapon" ? "🚀 Fire" : +el.dl.value > 0 ? "⏱ Start Countdown" : "💥 Detonate";
  $("abort").hidden = !counting;
  updateChip();
}

// ---- detonation -----------------------------------------------------------
function setCounting(on: boolean) {
  counting = on;
  $("count").hidden = !on;
  updateAction();
}
function strikeNow() {
  if (!sel || counting) return;
  sound.tick(); // unlocks audio inside a user gesture
  if (act === "weapon") return strike.fire(sel.x, sel.z);
  let n = +el.dl.value;
  if (n === 0) return explode();
  setCounting(true);
  shell.collapse(); // phones: clear the view for the countdown (Abort is the floating button)
  $("count").textContent = String(n);
  cdTimer = window.setInterval(() => {
    n--;
    if (n > 0) { $("count").textContent = String(n); sound.tick(n <= 3); return; }
    clearInterval(cdTimer);
    setCounting(false);
    explode();
  }, 1000);
}
$("go").onclick = strikeNow;
$("abort").onclick = () => { clearInterval(cdTimer); setCounting(false); };

function explode() {
  if (sel) detonateAt(sel.x, sel.z, input(), null);
}

/** Shared by the site modal, the weapons panel and flight mode. */
function detonateAt(cx: number, cz: number, inp: BlastInput, focus: Site | null) {
  const res = computeBlast(inp), visual = +el.vs.value;
  const w13 = Math.cbrt(res.tntKg);
  const rv = res.crater.diameterM > 0 ? Math.max((res.crater.diameterM / 2) * visual, CELL * 0.9) : 0;
  const scorch = Math.max(rv * 2.5, res.rings[0].radiusM);
  const seeds = scorch > 0 ? terrain.carve(cx, cz, rv, rv * 0.3, scorch) : [];
  removedCols += seeds.length;
  const [wx, wz] = windMs();
  debris.wind = { x: wx, z: wz };
  debris.launch(seeds, cx, cz, w13);
  detonated = true;
  result = res;
  hudFocus = focus ? { site: focus, inp } : null;

  const origin = worldPos(cx, terrain.heightAt(cx, cz) + inp.burstHeightM, cz);
  const rMax = (res.rings[3].radiusM || 100) * 1.15;
  const samples: [number, number][] = [];
  for (let k = 0; k <= 40; k++) { const r = (rMax * k) / 40; samples.push([r, arrivalTimeS(inp, r)]); }
  blast.start(origin, samples, res.fireballM, visual, [wx, wz]);

  // camera shake + flash scaled by overpressure at the camera
  const cm = new THREE.Vector3(camera.position.x / WU - cx, camera.position.y / (WU * view.ve), camera.position.z / WU - cz);
  const dCam = Math.max(cm.length(), 1), psKPa = overpressureAtGround(inp, dCam) / 1000;
  const trauma = Math.min(1, psKPa / 40) ** 0.7;
  const sk = (+el.sk.value / 100) * (flight.active ? 0.5 : 1); // user setting; flight halves it
  shake.add(dCam / 3000, 0.5 * trauma * sk, 9, 0.9 + w13 * 0.03);
  shake.add(arrivalTimeS(inp, dCam), 1.0 * trauma * sk, 4.5, 0.6);
  const f = $("flash");
  f.style.transition = "none"; f.style.opacity = String(Math.min(0.9, 0.15 + trauma));
  requestAnimationFrame(() => { f.style.transition = "opacity 1.2s"; f.style.opacity = "0"; });
  sound.boom(Math.min(1, Math.log10(res.tntKg + 1) / 5), Math.min(6, dCam / 340));
  shell.collapse(); // phones: keep the blast in view; the summary line shows the headline numbers
  updateHud();
}

$("reset").onclick = () => {
  clearInterval(cdTimer); setCounting(false);
  terrain.reset(); debris.clear(); blast.clear(); shake.clear(); projectiles.clear();
  detonated = false; removedCols = 0;
  updateHud();
};

// ---- picking --------------------------------------------------------------
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let down = { x: 0, y: 0 };
function setRay(e: PointerEvent | MouseEvent) {
  ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
}
const hitSite = () => (showFw.checked ? ray.intersectObjects(pickables, false)[0]?.object.userData.site as Site | undefined : undefined); // hidden beacons can't be tapped
const canvas = renderer.domElement, pointers = new Set<number>();
let multi = false, grab: number | null = null; // multi: a 2nd finger touched during this gesture (never a tap); grab: pointer dragging the reticle
const GRAB_PX = 28;
/** Ground point under a screen position, in world metres. */
function groundAt(cx: number, cy: number) {
  ndc.set((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1); ray.setFromCamera(ndc, camera);
  const o = ray.ray.origin, d = ray.ray.direction, dm = new THREE.Vector3(d.x / WU, d.y / (WU * view.ve), d.z / WU).normalize();
  return raycastHeightfield([o.x / WU, o.y / (WU * view.ve), o.z / WU], [dm.x, dm.y, dm.z], (x, z) => terrain.heightAt(x, z), 120000, 30);
}
/** Move the selected target (clamped to the map) and refresh HUD and rings live. */
function moveTarget(x: number, z: number) {
  if (!sel) return;
  x = Math.min(Math.max(x, 0), COLS * CELL); z = Math.min(Math.max(z, 0), ROWS * CELL);
  const lon = LON0 + x / 90_100, lat = LAT1 - z / 110_950;
  sel = { ...sel, x, z, lon, lat, locality: nearestLocality(x, z).name };
  $("m-meta").textContent = `${sel.locality} · ${lat.toFixed(5)}°N, ${lon.toFixed(5)}°E`;
  placeReticle(); updateHud();
}
const endGrab = () => { grab = null; canvas.style.cursor = ""; };
const resetPointers = () => { pointers.clear(); multi = false; endGrab(); controls.enabled = true; };
canvas.style.touchAction = "none"; // browser pan / zoom / pull-to-refresh never hijack map drags
canvas.addEventListener("pointerdown", (e) => {
  pointers.add(e.pointerId);
  if (pointers.size > 1) { multi = true; if (grab !== null) endGrab(); controls.enabled = true; return; } // 2nd finger: orbit controls take pinch / rotate
  multi = false; down = { x: e.clientX, y: e.clientY };
  if (e.pointerType !== "touch" || !sel || flight.active || counting) return;
  chipPos.set(sel.x * WU, terrain.heightAt(sel.x, sel.z) * WU * view.ve, sel.z * WU).project(camera);
  if (Math.hypot((chipPos.x * 0.5 + 0.5) * innerWidth - e.clientX, (-chipPos.y * 0.5 + 0.5) * innerHeight - e.clientY) > GRAB_PX) return;
  grab = e.pointerId; controls.enabled = false; canvas.setPointerCapture(e.pointerId); canvas.style.cursor = "grabbing";
  e.stopImmediatePropagation(); // keep OrbitControls out of it
}, true);
canvas.addEventListener("pointermove", (e) => {
  if (e.pointerId !== grab || Math.hypot(e.clientX - down.x, e.clientY - down.y) < 8 * Math.min(devicePixelRatio, 2)) return;
  const p = groundAt(e.clientX, e.clientY);
  if (p) moveTarget(p[0], p[2]);
});
const release = (e: PointerEvent) => {
  pointers.delete(e.pointerId);
  if (e.pointerId === grab) { endGrab(); controls.enabled = true; fmenu.hidden && updateChip(); }
  if (!pointers.size && e.type === "pointercancel") multi = false;
};
canvas.addEventListener("pointercancel", release); canvas.addEventListener("lostpointercapture", (e) => { if (e.pointerId === grab) release(e); });
addEventListener("blur", resetPointers); document.addEventListener("visibilitychange", () => { if (document.hidden) resetPointers(); });
let lastTap = { t: 0, x: 0, y: 0 };
/** Fly the orbit camera toward the terrain under (x, y), halving the distance. */
function zoomTo(e: PointerEvent | MouseEvent) {
  setRay(e);
  const o = ray.ray.origin, d = ray.ray.direction;
  const dm = new THREE.Vector3(d.x / WU, d.y / (WU * view.ve), d.z / WU).normalize();
  const p = raycastHeightfield([o.x / WU, o.y / (WU * view.ve), o.z / WU], [dm.x, dm.y, dm.z], (x, z) => terrain.heightAt(x, z), 120000, 30);
  if (!p) return;
  goal.target.set(p[0] * WU, p[1] * WU * view.ve, p[2] * WU);
  const off = camera.position.clone().sub(controls.target).multiplyScalar(0.5);
  if (off.length() < controls.minDistance) off.setLength(controls.minDistance);
  goal.pos.copy(goal.target).add(off); goal.on = true;
}
renderer.domElement.addEventListener("dblclick", (e) => { if (!TOUCH && !flight.active) zoomTo(e); });
renderer.domElement.addEventListener("pointerup", (e) => {
  const wasGrab = e.pointerId === grab, wasMulti = multi;
  release(e);
  if (wasGrab || wasMulti || pointers.size) return; // reticle drags, pinches and uneven finger lifts are never taps
  if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > (TOUCH ? 12 : 5) || e.button !== 0 || flight.active) return;
  const now = performance.now();
  if (TOUCH && now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) { lastTap.t = 0; return zoomTo(e); }
  lastTap = { t: now, x: e.clientX, y: e.clientY };
  setRay(e);
  const s = hitSite();
  if (s) return select(s, { x: e.clientX, y: e.clientY });
  const o = ray.ray.origin, d = ray.ray.direction;
  const dm = new THREE.Vector3(d.x / WU, d.y / (WU * view.ve), d.z / WU).normalize();
  const p = raycastHeightfield([o.x / WU, o.y / (WU * view.ve), o.z / WU], [dm.x, dm.y, dm.z], (x, z) => terrain.heightAt(x, z), 120000, 30);
  if (!p) return;
  const lon = LON0 + p[0] / 90_100, lat = LAT1 - p[2] / 110_950, land = terrain.isLand(p[0], p[2]);
  select({ id: `custom-${Date.now()}`, name: land ? "Target" : "Sea target", locality: nearestLocality(p[0], p[2]).name, lat, lon, x: p[0], z: p[2], custom: true }, { x: e.clientX, y: e.clientY });
});
const tip = $("tip");
renderer.domElement.addEventListener("pointermove", (e) => {
  setRay(e);
  const s = hitSite();
  tip.hidden = !s;
  if (s) { tip.textContent = `${s.name} · ${s.locality}`; tip.style.left = e.clientX + "px"; tip.style.top = e.clientY + "px"; }
  renderer.domElement.style.cursor = s ? "pointer" : "";
});

// ---- weapons + flight -------------------------------------------------------
const toastEl = document.createElement("div");
toastEl.id = "toast"; toastEl.hidden = true; document.body.appendChild(toastEl);
let toastT = 0;
const ctx: Ctx = {
  scene, camera, renderer, controls, terrain, sound, shake,
  windMs, visual: () => +el.vs.value, detonateAt, selected: () => sel,
  toast(m) { toastEl.textContent = m; toastEl.hidden = false; clearTimeout(toastT); toastT = window.setTimeout(() => (toastEl.hidden = true), 3500); },
  setVE(ve) {
    terrain.setVE(ve);
    sea.position.y = 0.5 * WU * view.ve;
    markerRoot.children.forEach((m) => { if (m.userData.site) m.position.y = terrain.heightAt(m.userData.site.x, m.userData.site.z) * WU * view.ve; });
    placeReticle();
    updateHud();
  },
};
const projectiles = new Projectiles(terrain, camera, (w, hit) => {
  const [lon, lat] = [LON0 + hit.x / 90_100, LAT1 - hit.z / 110_950];
  detonateAt(hit.x, hit.z, { ...warhead(w), burstHeightM: hit.aglM },
    { id: "impact", name: w.label + " impact", locality: nearestLocality(hit.x, hit.z).name, lat, lon, x: hit.x, z: hit.z });
});
scene.add(projectiles.group);
projectiles.onLaunch = (w) => sound.launch(w.kind);
const strike = createStrike(ctx, projectiles);
strike.onChange = updateHud;
const flight = createFlight(ctx, projectiles);

// ---- loop -----------------------------------------------------------------
function resize() {
  renderer.setSize(innerWidth, innerHeight);
  pixel.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  blast.setViewport(pixel.height, camera.fov); // smoke point sizes are in render-target pixels
}
addEventListener("resize", resize);
// quality: Low = 80 m voxel columns (see terrain.ts). The grid is fixed at load, so toggling reloads the page.
const qBtn = $("quality");
qBtn.textContent = "Quality: " + (LOW_QUALITY ? "Low (80 m)" : "High (40 m)");
qBtn.onclick = () => { localStorage.setItem("fw-map.lowq", LOW_QUALITY ? "0" : "1"); location.reload(); };
resize();
const mBtn = $("mute");
const showMute = () => (mBtn.textContent = sound.muted ? "🔇" : "🔊");
showMute();
mBtn.onclick = () => { sound.unlock(); sound.setMuted(!sound.muted); showMute(); };
addEventListener("pointerdown", () => sound.unlock(), { once: true });

const clock = new THREE.Clock();
let frames = 0, acc = 0;
const fpsEl = $("fps");
function loop() {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (goal.on && !flight.active) {
    controls.target.lerp(goal.target, 0.06); camera.position.lerp(goal.pos, 0.06);
    if (camera.position.distanceTo(goal.pos) < 0.5) goal.on = false;
  }
  if (!flight.active) controls.update();
  const sdt = flight.active && flight.paused ? 0 : dt; // pausing flight freezes the whole sim
  const bomb = projectiles.list.find((p) => p.w.kind === "bomb" && p.delay <= 0 && p.s.vy < -20);
  if (bomb && !sdt) sound.whistle(0, 0);
  else if (bomb) { const d = camera.position.distanceTo(projectiles.worldPos(bomb)); sound.whistle(Math.max(0, 1 - d / 400), 600 + 2 * Math.hypot(bomb.s.vx, bomb.s.vy, bomb.s.vz)); }
  else sound.whistle(0, 0);
  water.update(sdt, windMs()); clouds.update(sdt, windMs());
  debris.update(sdt); blast.update(sdt); shake.update(dt); projectiles.update(sdt);
  if (flight.active) flight.update(dt); else strike.update(dt);
  // marker size follows camera distance so beacons stay clickable when zoomed out
  const sc = Math.min(4, Math.max(0.6, camera.position.distanceTo(controls.target) / 120));
  markerRoot.children.forEach((m) => m.scale.setScalar(m === reticle && grab !== null ? sc * 1.5 : sc));
  placeChip();
  markerRoot.visible = !flight.active; // overlay ignores scene depth, so beacons would show through terrain in flight
  camera.position.add(shake.off);
  // haze: far enough to keep the map clear, close enough in flight to soften the horizon
  const fogD = flight.active ? 25 : camera.position.distanceTo(controls.target);
  const fog = scene.fog as THREE.Fog; fog.near = flight.active ? 200 : fogD * 1.8; fog.far = flight.active ? 1100 : fogD * 5 + 400;
  pixel.render(scene, camera);
  camera.position.sub(shake.off);
  frames++; acc += dt;
  if (acc >= 0.5) { fpsEl.textContent = `${Math.round(frames / acc)} fps`; frames = 0; acc = 0; }
  requestAnimationFrame(loop);
}
$("help").textContent = TOUCH
  ? "Map: drag to orbit · pinch to zoom · two fingers to pan · double-tap to zoom in · tap anywhere to pick a target. Flight: left stick steers, drag the screen to look around, pinch to zoom, double-tap to recentre."
  : "Map: drag to orbit · right-drag to pan · wheel to zoom · double-click to zoom in · click anywhere to pick a target. Flight: H for keys, drag to look around.";

// ---- modes --------------------------------------------------------------------
function setMode(m: Mode) {
  if (m === mode && m !== "map") return;
  if (m === "fly") { mode = m; shell.setMode(m); updateAction(); flight.enter(); return; }
  if (flight.active) flight.exit();
  mode = m; shell.setMode(m);
  updateAction(); updateHud();
}
shell.onMode = (m) => { sound.unlock(); sound.tick(); setMode(m); };
flight.onExit = () => { mode = "map"; shell.setMode("map"); updateAction(); };
const aBtn = $("assist-btn"), showAssist = () => (aBtn.textContent = `Flight assist: ${flight.assist ? "ON" : "OFF"}`);
showAssist();
aBtn.onclick = () => { flight.toggleAssist(); showAssist(); };
$("keys-btn").onclick = () => flight.showHelp();
const pxIn = $<HTMLInputElement>("px");
pxIn.value = String(pixel.px); $("px-v").textContent = pxIn.value;
pxIn.oninput = () => { pixel.setPx(+pxIn.value); $("px-v").textContent = pxIn.value; resize(); };
if (!localStorage.getItem("fw-map.seen")) {
  localStorage.setItem("fw-map.seen", "1");
  setTimeout(() => ctx.toast(TOUCH ? "Tap anywhere to pick a target · Fly to pilot" : "Click anywhere to pick a target · Fly to pilot"), 800);
}
sync();
updateHud();
loop();
