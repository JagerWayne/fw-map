import * as THREE from "three";
import type { Ctx } from "./ctx.ts";
import type { Projectiles } from "./projectiles.ts";
import { ROCKET_LAUNCH_MS, solveDrop, solveElevation, type Weapon, weaponById, WEAPONS } from "./sim/weapons.ts";
import { view } from "./terrain.ts";

const rad = (d: number) => (d * Math.PI) / 180;
export const size = (w: Weapon) => (w.yieldKt ? (w.yieldKt >= 1000 ? `${w.yieldKt / 1000} Mt` : `${w.yieldKt} kt`) : `${w.explosiveKg} kg`);
export const GROUPS: [string, (w: Weapon) => boolean][] = [
  ["Bombs", (w) => w.kind === "bomb" && !w.yieldKt], ["Missiles & rockets", (w) => w.kind === "rocket"],
  ["Nuclear", (w) => !!w.yieldKt], ["Guns & mortars", (w) => w.kind === "shell"],
];

/** Weapon settings for the floating menu: the munition (picked from a list in main.ts) and its Extra screen; fire() solves the drop point / launch elevation. */
export function createStrike(ctx: Ctx, projectiles: Projectiles) {
  const root = document.createElement("section");
  root.id = "strike";
  root.innerHTML = `
      <select id="st-w" hidden>${GROUPS.map(([g, f]) => `<optgroup label="${g}">${WEAPONS.filter(f).map((w) => `<option value="${w.id}">${w.label} · ${size(w)}</option>`).join("")}</optgroup>`).join("")}</select>
      <div id="st-bomb">
        <div><b id="st-alt-v" hidden>3000</b><input id="st-alt" data-title="Release altitude (m)" type="range" min="300" max="9000" step="100" value="3000"></div>
        <div><b id="st-spd-v" hidden>180</b><input id="st-spd" data-title="Ground speed (m/s)" type="range" min="80" max="300" step="5" value="180"></div>
        <div><b id="st-hdg-v" hidden>90</b><input id="st-hdg" data-title="Track heading (°, direction of travel)" type="range" min="0" max="359" value="90"></div>
      </div>
      <div id="st-gun">
        <div><b id="st-rng-v" hidden>6</b><input id="st-rng" data-title="Range (km)" type="range" min="0.5" max="25" step="0.5" value="6"></div>
        <div><b id="st-brg-v" hidden>270</b><input id="st-brg" data-title="Launcher bearing from target (°)" type="range" min="0" max="359" value="270"></div>
      </div>
      <div><b id="st-n-v" hidden>1</b><input id="st-n" data-title="Salvo" type="range" min="1" max="12" value="1"></div>
      <div><b id="st-sc-v" hidden>30</b><input id="st-sc" data-title="Spread (m)" type="range" min="0" max="200" step="5" value="30"></div>
      <div><select id="st-fz" data-title="Fuze"><option value="0">Impact</option><option value="30">Airburst 30 m</option><option value="100">Airburst 100 m</option><option value="300">Airburst 300 m</option><option value="550">Airburst 550 m (nuclear)</option></select></div>
      <div><select id="st-ts" data-title="Time scale"><option value="1">×1</option><option value="2">×2</option><option value="4">×4</option></select></div>
      <label><input id="st-fol" type="checkbox" checked> Follow shot</label>`;
  document.querySelector('[data-screen="wextra"]')!.appendChild(root);
  const $ = <T extends HTMLElement>(id: string) => root.querySelector<T>("#" + id)!;
  const sel = $<HTMLSelectElement>("st-w"); // main.ts moves this into the Weapon screen (stepper), so keep the reference
  let onChange = () => {};

  const w = () => weaponById(sel.value);
  const refresh = () => {
    const weapon = w();
    $("st-bomb").hidden = weapon.kind !== "bomb"; $("st-gun").hidden = weapon.kind === "bomb";
    for (const [id, out] of [["st-alt", "st-alt-v"], ["st-spd", "st-spd-v"], ["st-hdg", "st-hdg-v"], ["st-rng", "st-rng-v"], ["st-brg", "st-brg-v"], ["st-n", "st-n-v"], ["st-sc", "st-sc-v"]]) {
      $(out).textContent = $<HTMLInputElement>(id).value;
    }
    projectiles.timeScale = +$<HTMLSelectElement>("st-ts").value;
  };
  const changed = () => { refresh(); onChange(); };
  root.addEventListener("input", changed);
  sel.addEventListener("input", () => { // outside root now: also refresh the Weapon screen's note
    const n = document.getElementById("fm-note"); if (n) n.textContent = w().note;
    changed();
  });
  refresh();
  const say = (m: string) => ctx.toast(m); // the panel is usually collapsed when firing, so messages go to the toast

  const hf = (x: number, z: number) => ctx.terrain.heightAt(x, z);
  const jitter = (m: number) => (Math.random() + Math.random() - 1) * m; // triangular distribution

  /** Fire at (tx, tz). */
  function fire(tx: number, tz: number): void {
    const weapon = w(), n = +$<HTMLInputElement>("st-n").value, scatter = +$<HTMLInputElement>("st-sc").value;
    const fuzeAgl = +$<HTMLSelectElement>("st-fz").value, interval = 0.25;
    if (weapon.kind === "bomb") {
      const hd = rad(+$<HTMLInputElement>("st-hdg").value), dir: [number, number] = [Math.sin(hd), -Math.cos(hd)];
      const alt = +$<HTMLInputElement>("st-alt").value, spd = +$<HTMLInputElement>("st-spd").value;
      if (alt <= hf(tx, tz) + 50) return void say("Release altitude is below the target terrain.");
      const rel = solveDrop(weapon, { x: tx, z: tz }, dir, alt, spd, hf);
      if (!rel) return void say("No drop solution.");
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
      if (el === null) return void say(`Out of range at ${range / 1000} km. Change the range under Extra.`);
      for (let i = 0; i < n; i++) {
        const yaw = jitter(scatter / range), pitch = el + jitter(scatter / range) * 0.5, a = Math.atan2(dir[1], dir[0]) + yaw;
        projectiles.launch(weapon, { x: from.x, y: hf(from.x, from.z) + 2, z: from.z, vx: Math.cos(a) * Math.cos(pitch) * speed, vy: Math.sin(pitch) * speed, vz: Math.sin(a) * Math.cos(pitch) * speed }, { delay: i * interval, fuzeAgl });
      }
      say(`${n}× ${weapon.label} fired, elevation ${((el * 180) / Math.PI).toFixed(1)}°.`);
    }
  }

  const follow = new THREE.Vector3(), want = new THREE.Vector3(), vdir = new THREE.Vector3(), side = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0), UP_OFF = new THREE.Vector3(0, 0.6, 0), last = new THREE.Vector3();
  // free look: once the user drags during a shot, the camera keeps its own angle and just rides along with the round
  let free = false, tracked: unknown = null;
  ctx.controls.addEventListener("start", () => { if (projectiles.lead) free = true; });
  return {
    fire,
    get weapon() { return w(); },
    /** Pick a munition by id (from the menu's weapon list). */
    setWeapon(id: string) { sel.value = id; sel.dispatchEvent(new Event("input", { bubbles: true })); },
    get weaponLabel() { return w().label; },
    /** Airburst height chosen under Extra (0 = impact), for the blast prediction. */
    get fuzeAgl() { return +$<HTMLSelectElement>("st-fz").value; },
    set onChange(f: () => void) { onChange = f; },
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
