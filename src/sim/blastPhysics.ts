// Pure blast math: no DOM, no three.js. Engineering approximations (Kinney-Graham
// overpressure, Hopkinson-Cranz scaling), NOT a substitute for a real hazard study.

export const P0 = 101325; // ambient pressure, Pa
export const C0 = 340; // speed of sound, m/s
export const PSI = 6894.757; // Pa per psi

export type ExplosiveId = "blackpowder" | "flash" | "perchlorate" | "tnt" | "compb" | "tritonal" | "torpex" | "h6" | "anfo" | "lpg";
// RE = TNT-equivalence factors, rough mid-range literature values.
export const EXPLOSIVES: Record<ExplosiveId, { label: string; re: number }> = {
  blackpowder: { label: "Black powder", re: 0.4 },
  flash: { label: "Flash powder", re: 0.9 },
  perchlorate: { label: "Perchlorate pyrotechnic mix", re: 0.7 },
  tnt: { label: "TNT", re: 1.0 },
  compb: { label: "Composition B", re: 1.35 },
  tritonal: { label: "Tritonal", re: 1.18 },
  torpex: { label: "Torpex", re: 1.3 },
  h6: { label: "H-6", re: 1.35 },
  anfo: { label: "ANFO / slurry", re: 0.74 },
  lpg: { label: "LPG gas cylinder (propane/butane)", re: 0.4 }, // vapour-cloud burst: ~10x TNT energy per kg, a few % of it as blast (approx)
};

export interface BlastInput {
  neqKg: number;
  explosive: ExplosiveId;
  burstHeightM: number; // 0 = ground burst
}

export const RING_PSI = [
  { psi: 20, label: "Total destruction", color: 0xff2a2a },
  { psi: 5, label: "Structural collapse", color: 0xff9a1f },
  { psi: 1, label: "Window breakage", color: 0xf2e23a },
  { psi: 0.3, label: "Acoustic / light damage", color: 0x4fd1ff },
] as const;

export interface RingMetrics {
  psi: number;
  label: string;
  color: number;
  radiusM: number;
  arrivalS: number;
  windKmh: number;
  splDb: number;
  thermalKJm2: number;
}

export interface BlastResult {
  tntKg: number;
  effKg: number; // with ground reflection
  fireballM: number;
  seismicMl: number;
  crater: { diameterM: number; depthM: number; ejectaM3: number };
  rings: RingMetrics[];
}

export const tntEquivalentKg = (i: BlastInput) => i.neqKg * EXPLOSIVES[i.explosive].re;

/** Ground reflection: ~1.8x for a surface burst, fading to 1 as the burst rises. */
export function effectiveKg(i: BlastInput): number {
  const w = tntEquivalentKg(i);
  return w * (1 + 0.8 * Math.exp(-i.burstHeightM / (2 * Math.cbrt(w))));
}

/** Hopkinson-Cranz scaled distance Z = R / W^(1/3), m/kg^(1/3). */
export const scaledDistance = (rM: number, wKg: number) => rM / Math.cbrt(wKg);

/** Kinney-Graham incident peak overpressure (Pa) at scaled distance Z. */
export function overpressurePa(z: number): number {
  const num = 808 * (1 + (z / 4.5) ** 2);
  const den = Math.sqrt((1 + (z / 0.048) ** 2) * (1 + (z / 0.32) ** 2) * (1 + (z / 1.35) ** 2));
  return (P0 * num) / den;
}

const slant = (groundM: number, h: number) => Math.hypot(groundM, h);

/** Overpressure (Pa) at ground range from the burst point. */
export function overpressureAtGround(i: BlastInput, groundM: number): number {
  const w = effectiveKg(i);
  return overpressurePa(scaledDistance(slant(groundM, i.burstHeightM), w));
}

/** Ground range (m) where overpressure drops to `psi`; 0 if never reached. Bisection. */
export function radiusForPsi(i: BlastInput, psi: number): number {
  const target = psi * PSI;
  if (overpressureAtGround(i, 0) < target) return 0;
  let lo = 0, hi = 1e6;
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2;
    if (overpressureAtGround(i, mid) > target) lo = mid; else hi = mid;
  }
  return lo;
}

/** Shock arrival time (s) at ground range: integrates dr/U, U from Rankine-Hugoniot. */
export function arrivalTimeS(i: BlastInput, groundM: number): number {
  const w = effectiveKg(i), h = i.burstHeightM;
  const rEnd = slant(groundM, h), n = 400;
  let t = 0;
  for (let k = 0; k < n; k++) {
    const r = ((k + 0.5) / n) * rEnd;
    const ps = overpressurePa(scaledDistance(Math.max(r, 0.01), w));
    t += rEnd / n / (C0 * Math.sqrt(1 + (6 / 7) * (ps / P0)));
  }
  return t;
}

/** Peak particle (blast wind) speed in km/h behind the front. */
export function peakWindKmh(psPa: number): number {
  const x = (5 * psPa) / (7 * P0);
  return ((x * C0) / Math.sqrt(1 + (6 * psPa) / (7 * P0))) * 3.6;
}

export const splDb = (psPa: number) => 20 * Math.log10(Math.max(psPa, 1e-9) / 20e-6);

export const fireballRadiusM = (tntKg: number) => 3.2 * Math.pow(tntKg, 0.33);

// shortcut: 10% of energy as thermal, no atmospheric attenuation; fine for a visual sim.
export function thermalKJm2(distM: number, tntKg: number): number {
  return (0.1 * tntKg * 4184) / (4 * Math.PI * Math.max(distM, 1) ** 2);
}

/** Rough ML for a poorly-coupled surface charge (mb = 4.45 + 0.75 log10 kt, minus 0.8). */
export const seismicMl = (tntKg: number) => Math.max(0, 4.45 + 0.75 * Math.log10(tntKg / 1e6) - 0.8);

/** Apparent crater in limestone: D = 0.9 W^(1/3), d = 0.22 D; vanishes for high airbursts. */
export function crater(i: BlastInput) {
  const w = tntEquivalentKg(i), w13 = Math.cbrt(w);
  const f = Math.max(0, 1 - i.burstHeightM / w13 / 2.5);
  const diameterM = 0.9 * w13 * f, depthM = 0.22 * diameterM;
  // paraboloid V = pi D^2 d / 8, bulked x1.25 when thrown out
  return { diameterM, depthM, ejectaM3: (1.25 * Math.PI * diameterM ** 2 * depthM) / 8 };
}

export function computeBlast(i: BlastInput): BlastResult {
  const tntKg = tntEquivalentKg(i);
  const rings = RING_PSI.map((r) => {
    const radiusM = radiusForPsi(i, r.psi);
    const ps = r.psi * PSI;
    return {
      ...r,
      radiusM,
      arrivalS: arrivalTimeS(i, radiusM),
      windKmh: peakWindKmh(ps),
      splDb: splDb(ps),
      thermalKJm2: thermalKJm2(slant(radiusM, i.burstHeightM), tntKg),
    };
  });
  return {
    tntKg, effKg: effectiveKg(i), fireballM: fireballRadiusM(tntKg),
    seismicMl: seismicMl(tntKg), crater: crater(i), rings,
  };
}

/** March a ray over a heightfield; returns hit point or null. heightAt(x,z) in metres. */
export function raycastHeightfield(
  o: [number, number, number], d: [number, number, number],
  heightAt: (x: number, z: number) => number, maxDist = 80000, step = 25,
): [number, number, number] | null {
  let prevT = 0;
  for (let t = 0; t < maxDist; t += step) {
    const x = o[0] + d[0] * t, y = o[1] + d[1] * t, z = o[2] + d[2] * t;
    if (y <= heightAt(x, z)) {
      // refine by bisection between prevT and t
      let a = prevT, b = t;
      for (let k = 0; k < 12; k++) {
        const m = (a + b) / 2;
        if (o[1] + d[1] * m <= heightAt(o[0] + d[0] * m, o[2] + d[2] * m)) b = m; else a = m;
      }
      return [o[0] + d[0] * b, o[1] + d[1] * b, o[2] + d[2] * b];
    }
    prevT = t;
  }
  return null;
}
