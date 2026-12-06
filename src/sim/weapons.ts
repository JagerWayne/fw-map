// Munition catalogue + ballistics. Pure math (metres, seconds). Figures are rounded public numbers
// (explosive fill and mass), listed as approximate; drag/thrust are simplified for a game-grade sim.
import type { ExplosiveId } from "./blastPhysics.ts";

export type WeaponKind = "bomb" | "rocket" | "shell";
export interface Weapon {
  id: string;
  label: string;
  kind: WeaponKind;
  explosiveKg: number; // explosive fill (net explosive quantity)
  explosive: ExplosiveId;
  massKg: number;
  diameterM: number;
  cd: number; // drag coefficient on frontal area
  muzzleMs?: number; // shells: muzzle velocity
  thrustN?: number; // rockets: motor thrust, applied along the velocity vector
  burnS?: number;
  /** Nuclear weapons: yield in kilotons of TNT; the blast uses this instead of explosiveKg. */
  yieldKt?: number;
  note: string;
}

export const WEAPONS: Weapon[] = [
  { id: "shell155", label: "155 mm HE shell", kind: "shell", explosiveKg: 6.6, explosive: "tnt", massKg: 43, diameterM: 0.155, cd: 0.3, muzzleMs: 560, note: "M107-type, ~6.6 kg TNT fill" },
  { id: "hydra70", label: "70 mm rocket", kind: "rocket", explosiveKg: 1.1, explosive: "compb", massKg: 10, diameterM: 0.07, cd: 0.4, thrustN: 6000, burnS: 1.1, note: "Hydra-70 class, ~1 kg fill (approx)" },
  { id: "hellfire", label: "Hellfire-class missile", kind: "rocket", explosiveKg: 3.5, explosive: "compb", massKg: 45, diameterM: 0.178, cd: 0.35, thrustN: 12000, burnS: 1.5, note: "~3-4 kg fill (approx), unguided here" },
  { id: "mortar81", label: "81 mm mortar bomb", kind: "shell", explosiveKg: 0.6, explosive: "compb", massKg: 4.2, diameterM: 0.081, cd: 0.3, muzzleMs: 300, note: "M821-type, ~0.6 kg fill (approx)" },
  { id: "mortar120", label: "120 mm mortar bomb", kind: "shell", explosiveKg: 2.9, explosive: "compb", massKg: 13.5, diameterM: 0.12, cd: 0.3, muzzleMs: 320, note: "~3 kg fill (approx)" },
  { id: "how105", label: "105 mm HE shell", kind: "shell", explosiveKg: 2.1, explosive: "tnt", massKg: 15, diameterM: 0.105, cd: 0.3, muzzleMs: 470, note: "M1-type, ~2.1 kg TNT" },
  { id: "naval127", label: "127 mm naval gun shell", kind: "shell", explosiveKg: 3.6, explosive: "compb", massKg: 32, diameterM: 0.127, cd: 0.3, muzzleMs: 800, note: "5-inch/54-type, ~3.6 kg fill (approx)" },
  { id: "maverick", label: "Maverick-class missile", kind: "rocket", explosiveKg: 20, explosive: "compb", massKg: 210, diameterM: 0.3, cd: 0.35, thrustN: 13000, burnS: 5, note: "~57 kg warhead, ~20 kg explosive (approx), unguided here" },
  { id: "mk81", label: "Mk 81 (250 lb)", kind: "bomb", explosiveKg: 44, explosive: "tritonal", massKg: 118, diameterM: 0.23, cd: 0.35, note: "~44 kg tritonal" },
  { id: "sdb", label: "GBU-39 small-diameter bomb", kind: "bomb", explosiveKg: 17, explosive: "tritonal", massKg: 113, diameterM: 0.19, cd: 0.3, note: "~17 kg fill (approx), unguided here" },
  { id: "mk82", label: "Mk 82 (500 lb)", kind: "bomb", explosiveKg: 87, explosive: "tritonal", massKg: 241, diameterM: 0.273, cd: 0.35, note: "~87 kg tritonal" },
  { id: "mk83", label: "Mk 83 (1,000 lb)", kind: "bomb", explosiveKg: 202, explosive: "tritonal", massKg: 447, diameterM: 0.356, cd: 0.35, note: "~202 kg tritonal" },
  { id: "mk84", label: "Mk 84 (2,000 lb)", kind: "bomb", explosiveKg: 428, explosive: "tritonal", massKg: 925, diameterM: 0.46, cd: 0.35, note: "~428 kg tritonal" },
  { id: "grandslam", label: "Grand Slam (WWII, 22,000 lb)", kind: "bomb", explosiveKg: 5450, explosive: "torpex", massKg: 9979, diameterM: 1.17, cd: 0.3, note: "~5.4 t Torpex" },
  { id: "moab", label: "GBU-43 MOAB-class", kind: "bomb", explosiveKg: 8482, explosive: "h6", massKg: 9800, diameterM: 1.03, cd: 0.4, note: "~8.5 t H-6" },
  { id: "fab500", label: "FAB-500 (500 kg)", kind: "bomb", explosiveKg: 213, explosive: "tnt", massKg: 500, diameterM: 0.4, cd: 0.35, note: "Soviet general-purpose bomb, ~213 kg TNT (approx)" },
  { id: "blu82", label: "BLU-82 Daisy Cutter", kind: "bomb", explosiveKg: 5715, explosive: "anfo", massKg: 6800, diameterM: 1.37, cd: 0.45, note: "~5.7 t GSX slurry (approx)" },
  { id: "brimstone", label: "Brimstone-class missile", kind: "rocket", explosiveKg: 6, explosive: "compb", massKg: 50, diameterM: 0.18, cd: 0.35, thrustN: 9000, burnS: 2.5, note: "~6 kg tandem warhead (approx), unguided here" },
  { id: "harpoon", label: "Harpoon-class anti-ship missile", kind: "rocket", explosiveKg: 100, explosive: "compb", massKg: 690, diameterM: 0.34, cd: 0.3, thrustN: 25000, burnS: 6, note: "~220 kg warhead, ~100 kg explosive (approx)" },
  { id: "tomahawk", label: "Tomahawk-class cruise missile", kind: "rocket", explosiveKg: 200, explosive: "compb", massKg: 1300, diameterM: 0.52, cd: 0.3, thrustN: 30000, burnS: 8, note: "~450 kg warhead (approx); flies a simple boosted arc here" },
  { id: "stormshadow", label: "Storm Shadow-class cruise missile", kind: "rocket", explosiveKg: 200, explosive: "compb", massKg: 1300, diameterM: 0.48, cd: 0.3, thrustN: 30000, burnS: 8, note: "~450 kg BROACH warhead (approx)" },
  { id: "iskander", label: "Iskander-class ballistic missile", kind: "rocket", explosiveKg: 300, explosive: "compb", massKg: 3800, diameterM: 0.92, cd: 0.25, thrustN: 150000, burnS: 8, note: "~480 kg warhead (approx), short-range ballistic" },
  { id: "scud", label: "Scud-class ballistic missile", kind: "rocket", explosiveKg: 800, explosive: "tnt", massKg: 5900, diameterM: 0.88, cd: 0.25, thrustN: 130000, burnS: 10, note: "~985 kg warhead (approx)" },
  { id: "littleboy", label: "Little Boy (15 kt nuclear)", kind: "bomb", explosiveKg: 64, explosive: "tnt", yieldKt: 15, massKg: 4400, diameterM: 0.71, cd: 0.35, note: "Hiroshima, 1945: ~15 kt. Blast and crater only; no fallout or radiation model" },
  { id: "fatman", label: "Fat Man (21 kt nuclear)", kind: "bomb", explosiveKg: 2300, explosive: "compb", yieldKt: 21, massKg: 4670, diameterM: 1.52, cd: 0.5, note: "Nagasaki, 1945: ~21 kt. Blast and crater only; no fallout or radiation model" },
  { id: "b61", label: "B61-class nuclear bomb (50 kt)", kind: "bomb", explosiveKg: 30, explosive: "compb", yieldKt: 50, massKg: 320, diameterM: 0.33, cd: 0.3, note: "Variable-yield tactical bomb, set to 50 kt here. Blast and crater only" },
  { id: "b83", label: "B83-class nuclear bomb (1.2 Mt)", kind: "bomb", explosiveKg: 60, explosive: "compb", yieldKt: 1200, massKg: 1100, diameterM: 0.46, cd: 0.3, note: "Strategic bomb, ~1.2 Mt. Covers most of Malta; blast and crater only" },
];
/** TNT-equivalent blast input for a weapon's warhead (nuclear yield when it has one). */
export const warhead = (w: Weapon): { neqKg: number; explosive: ExplosiveId } => w.yieldKt ? { neqKg: w.yieldKt * 1e6, explosive: "tnt" } : { neqKg: w.explosiveKg, explosive: w.explosive };
export const weaponById = (id: string) => WEAPONS.find((w) => w.id === id)!;

const G = 9.81;
export const ROCKET_LAUNCH_MS = 30;
export interface Shot { x: number; y: number; z: number; vx: number; vy: number; vz: number }
export interface Impact { x: number; y: number; z: number; t: number; speed: number; airburst: boolean }
export type HeightFn = (x: number, z: number) => number;

const rho = (y: number) => 1.225 * Math.exp(-Math.max(y, 0) / 8500);

/** Advance one Euler step in place; thrust acts along the velocity vector during the burn. */
export function stepShot(w: Weapon, s: Shot, t: number, dt: number) {
  const sp = Math.hypot(s.vx, s.vy, s.vz) || 1e-6;
  const area = (Math.PI * w.diameterM ** 2) / 4;
  const k = (0.5 * rho(s.y) * w.cd * area * sp) / w.massKg; // drag decel per unit velocity
  const thrust = w.thrustN && w.burnS && t < w.burnS ? w.thrustN / w.massKg / sp : 0;
  s.vx += (thrust - k) * s.vx * dt;
  s.vy += ((thrust - k) * s.vy - G) * dt;
  s.vz += (thrust - k) * s.vz * dt;
  s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
}

/**
 * Fly a shot until it meets the heightfield (or the proximity fuze fires). Returns null if it never lands in tMax.
 * `path`, if given, is filled with sampled positions for drawing a trajectory.
 */
export function simulate(
  w: Weapon, start: Shot, heightAt: HeightFn, opts: { dt?: number; tMax?: number; fuzeAgl?: number; path?: number[][] } = {},
): Impact | null {
  const dt = opts.dt ?? 0.05, tMax = opts.tMax ?? 400, s = { ...start };
  let t = 0, n = 0;
  while (t < tMax) {
    const px = s.x, py = s.y, pz = s.z;
    stepShot(w, s, t, dt); t += dt;
    if (opts.path && n++ % 10 === 0) opts.path.push([s.x, s.y, s.z]);
    const gh = heightAt(s.x, s.z), speed = Math.hypot(s.vx, s.vy, s.vz);
    if (opts.fuzeAgl && s.vy < 0 && s.y - gh <= opts.fuzeAgl) return { x: s.x, y: s.y, z: s.z, t, speed, airburst: true };
    if (s.y <= gh) { // interpolate the crossing
      const d0 = py - heightAt(px, pz), d1 = s.y - gh;
      const f = d0 / (d0 - d1 || 1);
      const x = px + (s.x - px) * f, z = pz + (s.z - pz) * f;
      return { x, y: heightAt(x, z), z, t, speed, airburst: false };
    }
  }
  return null;
}

/** Elevation (rad) for a ground launcher so the shot lands `rangeM` away along `dir` (low trajectory), or null. */
export function solveElevation(w: Weapon, from: { x: number; z: number }, dir: [number, number], rangeM: number, heightAt: HeightFn, speed = w.muzzleMs ?? 0) {
  const range = (el: number) => {
    const sp = w.kind === "shell" ? speed : ROCKET_LAUNCH_MS; // rockets leave the rail slowly, then accelerate under thrust
    const h0 = heightAt(from.x, from.z) + 2;
    const hit = simulate(w, { x: from.x, y: h0, z: from.z, vx: dir[0] * Math.cos(el) * sp, vy: Math.sin(el) * sp, vz: dir[1] * Math.cos(el) * sp }, heightAt, { dt: 0.05 });
    return hit ? Math.hypot(hit.x - from.x, hit.z - from.z) : -1;
  };
  let prev = range(0.003), prevEl = 0.003;
  for (let el = 0.01; el < 1.48; el += 0.0087) {
    const r = range(el);
    if (prev < rangeM && r >= rangeM) { // bracket found: bisect
      let a = prevEl, b = el;
      for (let k = 0; k < 18; k++) { const m = (a + b) / 2; if (range(m) < rangeM) a = m; else b = m; }
      return (a + b) / 2;
    }
    prev = r; prevEl = el;
  }
  return null;
}

/** Release point (metres) so a free-fall bomb released at `altAsl` with ground speed `speed` lands on the target. */
export function solveDrop(w: Weapon, target: { x: number; z: number }, dir: [number, number], altAsl: number, speed: number, heightAt: HeightFn) {
  let rx = target.x - dir[0] * speed * 20, rz = target.z - dir[1] * speed * 20;
  for (let i = 0; i < 6; i++) {
    const hit = simulate(w, { x: rx, y: altAsl, z: rz, vx: dir[0] * speed, vy: 0, vz: dir[1] * speed }, heightAt, { dt: 0.1 });
    if (!hit) return null;
    rx += target.x - hit.x; rz += target.z - hit.z;
  }
  return { x: rx, z: rz };
}
