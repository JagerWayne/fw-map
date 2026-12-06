import * as THREE from "three";
import type { Ctx } from "./ctx.ts";
import type { Projectiles } from "./projectiles.ts";
import { raycastHeightfield } from "./sim/blastPhysics.ts";
import { ROCKET_LAUNCH_MS, simulate, solveDrop, solveElevation, weaponById, WEAPONS } from "./sim/weapons.ts";
import { view, WU } from "./terrain.ts";

const rad = (d: number) => (d * Math.PI) / 180;

/** Fire-from-map panel: pick a weapon, arm, click the terrain. Solves the drop point / launch elevation. */
export function createStrike(ctx: Ctx, projectiles: Projectiles) {
  const root = document.createElement("section");
  root.id = "strike";
  root.innerHTML = `
    <div id="st-body">
      <label>Weapon <select id="st-w">${(["bomb", "rocket", "shell"] as const).map((k) => `<optgroup label="${{ shell: "Guns & mortars", rocket: "Rockets & missiles", bomb: "Bombs" }[k]}">${WEAPONS.filter((w) => w.kind === k).map((w) => `<option value="${w.id}">${w.label} · ${w.explosiveKg} kg</option>`).join("")}</optgroup>`).join("")}</select></label>
      <small id="st-note"></small>
      <div id="st-bomb">
        <label>Release altitude (m): <b id="st-alt-v">3000</b><input id="st-alt" type="range" min="300" max="9000" step="100" value="3000"></label>
        <label>Ground speed (m/s): <b id="st-spd-v">180</b><input id="st-spd" type="range" min="80" max="300" step="5" value="180"></label>
        <label>Track heading (°, direction of travel): <b id="st-hdg-v">90</b><input id="st-hdg" type="range" min="0" max="359" value="90"></label>
      </div>
      <div id="st-gun">
        <label>Range (km): <b id="st-rng-v">6</b><input id="st-rng" type="range" min="0.5" max="25" step="0.5" value="6"></label>
        <label>Launcher bearing from target (°): <b id="st-brg-v">270</b><input id="st-brg" type="range" min="0" max="359" value="270"></label>
      </div>
      <details><summary>More options</summary>
      <label>Salvo: <b id="st-n-v">1</b><input id="st-n" type="range" min="1" max="12" value="1"></label>
      <label>Spread (m): <b id="st-sc-v">30</b><input id="st-sc" type="range" min="0" max="200" step="5" value="30"></label>
      <label>Fuze <select id="st-fz"><option value="0">Impact</option><option value="30">Airburst 30 m</option><option value="100">Airburst 100 m</option><option value="300">Airburst 300 m</option></select></label>
      <label>Time <select id="st-ts"><option value="1">×1</option><option value="2">×2</option><option value="4">×4</option></select>
        <input id="st-fol" type="checkbox" checked> follow shot</label>
      </details>
      <div class="row"><button id="st-site">Strike selected site</button><button id="st-ship">Strike nearest ship</button></div>
      <small id="st-msg">In Strike mode, tap the map to fire. Drag still moves the camera.</small>
    </div>`;
  document.getElementById("tab-weapon")!.appendChild(root);
  const TOUCH = matchMedia("(pointer: coarse)").matches;
  const $ = <T extends HTMLElement>(id: string) => root.querySelector<T>("#" + id)!;
  let armed = false;
  let onArmed: (a: boolean) => void = () => {};

  const w = () => weaponById($<HTMLSelectElement>("st-w").value);
  const refresh = () => {
    const weapon = w();
    $("st-bomb").hidden = weapon.kind !== "bomb"; $("st-gun").hidden = weapon.kind === "bomb";
    $("st-note").textContent = weapon.note;
    for (const [id, out] of [["st-alt", "st-alt-v"], ["st-spd", "st-spd-v"], ["st-hdg", "st-hdg-v"], ["st-rng", "st-rng-v"], ["st-brg", "st-brg-v"], ["st-n", "st-n-v"], ["st-sc", "st-sc-v"]]) {
      $(out).textContent = $<HTMLInputElement>(id).value;
    }
    projectiles.timeScale = +$<HTMLSelectElement>("st-ts").value;
  };
  root.addEventListener("input", refresh);
  refresh();
  const say = (m: string) => { $("st-msg").textContent = m; };
  const setArmed = (a: boolean) => {
    if (armed !== a) { armed = a; onArmed(a); }
    ctx.renderer.domElement.style.cursor = a ? "crosshair" : "";
  };
  $("st-site").onclick = () => { const s = ctx.selected(); if (!s) return say("Select a factory beacon first."); ctx.sound.tick(); strikeAt(s.x, s.z); };
  $("st-ship").onclick = () => {
    const t = ctx.controls.target, s = ctx.nearestShip(t.x / WU, t.z / WU);
    if (!s) return say("No ships left. Reset map to bring them back.");
    ctx.sound.tick();
    const tof = strikeAt(s.x, s.z, true); // lead the target: aim where it will be when the round arrives
    if (tof !== undefined) strikeAt(s.x + s.vx * tof, s.z + s.vz * tof);
  };
  addEventListener("keydown", (e) => { if (e.code === "Escape" && armed) setArmed(false); });

  const hf = (x: number, z: number) => ctx.terrain.heightAt(x, z);
  const jitter = (m: number) => (Math.random() + Math.random() - 1) * m; // triangular distribution

  /** Fire at (tx, tz). dry=true only returns the time of flight (s) without launching. */
  function strikeAt(tx: number, tz: number, dry = false): number | undefined {
    const weapon = w(), n = +$<HTMLInputElement>("st-n").value, scatter = +$<HTMLInputElement>("st-sc").value;
    const fuzeAgl = +$<HTMLSelectElement>("st-fz").value, interval = 0.25;
    if (weapon.kind === "bomb") {
      const hd = rad(+$<HTMLInputElement>("st-hdg").value), dir: [number, number] = [Math.sin(hd), -Math.cos(hd)];
      const alt = +$<HTMLInputElement>("st-alt").value, spd = +$<HTMLInputElement>("st-spd").value;
      if (alt <= hf(tx, tz) + 50) return void say("Release altitude is below the target terrain.");
      const rel = solveDrop(weapon, { x: tx, z: tz }, dir, alt, spd, hf);
      if (!rel) return void say("No drop solution.");
      if (dry) return simulate(weapon, { x: rel.x, y: alt, z: rel.z, vx: dir[0] * spd, vy: 0, vz: dir[1] * spd }, hf, { dt: 0.1 })?.t;
      for (let i = 0; i < n; i++) { // a stick laid along the track, centred on the aim point
        const along = -spd * interval * (i - (n - 1) / 2), side = jitter(scatter);
        projectiles.launch(weapon, { x: rel.x + dir[0] * along - dir[1] * side, y: alt, z: rel.z + dir[1] * along + dir[0] * side, vx: dir[0] * spd, vy: 0, vz: dir[1] * spd }, { fuzeAgl });
      }
      say(`${n}× ${weapon.label} released from ${alt} m.`);
    } else {
      const range = +$<HTMLInputElement>("st-rng").value * 1000, b = rad(+$<HTMLInputElement>("st-brg").value);
      const from = { x: tx + Math.sin(b) * range, z: tz - Math.cos(b) * range }, dir: [number, number] = [-Math.sin(b), Math.cos(b)];
      const speed = weapon.muzzleMs ?? ROCKET_LAUNCH_MS;
      const el = solveElevation(weapon, from, dir, range, hf, weapon.muzzleMs);
      if (el === null) return void say(`Out of range at ${range / 1000} km. Try a shorter range.`);
      if (dry) return simulate(weapon, { x: from.x, y: hf(from.x, from.z) + 2, z: from.z, vx: dir[0] * Math.cos(el) * speed, vy: Math.sin(el) * speed, vz: dir[1] * Math.cos(el) * speed }, hf, { dt: 0.05 })?.t;
      for (let i = 0; i < n; i++) {
        const yaw = jitter(scatter / range), pitch = el + jitter(scatter / range) * 0.5, a = Math.atan2(dir[1], dir[0]) + yaw;
        projectiles.launch(weapon, { x: from.x, y: hf(from.x, from.z) + 2, z: from.z, vx: Math.cos(a) * Math.cos(pitch) * speed, vy: Math.sin(pitch) * speed, vz: Math.sin(a) * Math.cos(pitch) * speed }, { delay: i * interval, fuzeAgl });
      }
      say(`${n}× ${weapon.label} fired, elevation ${((el * 180) / Math.PI).toFixed(1)}°.`);
    }
  }

  // aim: click terrain while armed
  const canvas = ctx.renderer.domElement, ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let down = { x: 0, y: 0 };
  canvas.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener("pointerup", (e) => {
    if (!armed || e.button !== 0 || Math.hypot(e.clientX - down.x, e.clientY - down.y) > (TOUCH ? 12 : 5)) return;
    ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, ctx.camera);
    const o = ray.ray.origin, d = ray.ray.direction, dm = new THREE.Vector3(d.x / WU, d.y / (WU * view.ve), d.z / WU).normalize();
    const p = raycastHeightfield([o.x / WU, o.y / (WU * view.ve), o.z / WU], [dm.x, dm.y, dm.z], hf, 120000, 30);
    if (!p) return say("No terrain under the cursor.");
    strikeAt(p[0], p[2]);
  });

  const follow = new THREE.Vector3(), want = new THREE.Vector3(), vdir = new THREE.Vector3(), side = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0), UP_OFF = new THREE.Vector3(0, 0.6, 0), last = new THREE.Vector3();
  // free look: once the user drags during a shot, the camera keeps its own angle and just rides along with the round
  let free = false, tracked: unknown = null;
  ctx.controls.addEventListener("start", () => { if (projectiles.lead) free = true; });
  return {
    get armed() { return armed; },
    setArmed,
    set onArmed(f: (a: boolean) => void) { onArmed = f; },
    get weaponLabel() { return w().label; },
    /** Follow camera: trails the newest round until it lands. */
    update(dt: number) {
      const p = projectiles.lead;
      if (!p || !$<HTMLInputElement>("st-fol").checked) { free = false; tracked = null; return; }
      projectiles.worldPos(p, follow);
      if (p !== tracked) { tracked = p; free = false; last.copy(follow); } // a new shot starts on the chase view
      if (free) { ctx.camera.position.add(last.sub(follow).negate()); ctx.controls.target.copy(follow); last.copy(follow); return; }
      last.copy(follow);
      vdir.set(p.s.vx, p.s.vy * view.ve, p.s.vz).normalize();
      side.crossVectors(vdir, UP).normalize();
      want.copy(follow).addScaledVector(vdir, -2.2).addScaledVector(side, 1.6).add(UP_OFF); // behind and to the side: shows the round in profile
      const k = 1 - Math.exp(-4 * dt);
      ctx.camera.position.lerp(want, k); ctx.controls.target.lerp(follow, k);
    },
  };
}
