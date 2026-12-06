/** Wind helpers. Directions are compass bearings in degrees, clockwise from north; "dir" is where the wind blows TOWARD. */
export const fromDeg = (toDeg: number) => (toDeg + 180) % 360;
export const POINTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
export const compass = (deg: number) => POINTS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
/** Which way the camera looks, as a bearing (x east, z south, so north is -z). */
export const cameraBearing = (dx: number, dz: number) => ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
/** Clockwise screen rotation (degrees) of an arrow pointing at `toDeg`, when the camera looks along `camBearing` (screen-up). */
export const roseAngle = (toDeg: number, camBearing: number) => ((toDeg - camBearing + 540) % 360) - 180;
export const kmh = (ms: number) => Math.round(ms * 3.6);

/** Draw a compass dial: ring, N/E/S/W marks (rotated by `north`), and an arrow `arrow` degrees clockwise from screen-up. */
function draw(c: HTMLCanvasElement, north: number, arrow: number, calm: boolean) {
  const g = c.getContext("2d")!, s = c.width, r = s / 2, d = (a: number) => (a * Math.PI) / 180;
  g.clearRect(0, 0, s, s); g.translate(r, r);
  g.strokeStyle = "rgba(79,195,255,.55)"; g.lineWidth = s * 0.02; g.beginPath(); g.arc(0, 0, r * 0.9, 0, 7); g.stroke();
  g.font = `700 ${s * 0.13}px system-ui, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
  [["N", 0], ["E", 90], ["S", 180], ["W", 270]].forEach(([t, a]) => {
    const x = Math.sin(d((a as number) - north)) * r * 0.7, y = -Math.cos(d((a as number) - north)) * r * 0.7;
    g.fillStyle = t === "N" ? "#ff5a1f" : "#cbd5e1"; g.fillText(t as string, x, y);
  });
  if (!calm) {
    g.rotate(d(arrow)); g.fillStyle = "#4fc3ff"; g.strokeStyle = "#4fc3ff"; g.lineWidth = s * 0.05; g.lineCap = "round";
    g.beginPath(); g.moveTo(0, r * 0.3); g.lineTo(0, -r * 0.35); g.stroke();
    g.beginPath(); g.moveTo(0, -r * 0.55); g.lineTo(r * 0.2, -r * 0.25); g.lineTo(-r * 0.2, -r * 0.25); g.closePath(); g.fill();
  } else { g.fillStyle = "#94a3b8"; g.beginPath(); g.arc(0, 0, r * 0.08, 0, 7); g.fill(); }
  g.setTransform(1, 0, 0, 1, 0, 0);
}

/**
 * Wind UI: a compass card (opened from the map pills) with a draggable dial, presets and the existing #ws / #wd controls,
 * plus a small always-on rose in the corner whose arrow stays correct when the map is rotated.
 */
export function createWind() {
  const $ = (id: string) => document.getElementById(id)!;
  const card = $("windcard"), dial = $("w-dial") as HTMLCanvasElement, rose = $("w-rose") as HTMLCanvasElement;
  const ws = $("ws") as HTMLInputElement, wd = $("wd") as HTMLInputElement;
  const dpr = Math.min(devicePixelRatio, 2);
  for (const c of [dial, rose]) { c.width = c.clientWidth * dpr || 120 * dpr; c.height = c.width; }
  const toggle = (on = card.hidden) => { card.hidden = !on; };
  $("mc-wind").onclick = () => toggle(); $("windrose").onclick = () => toggle(); $("w-close").onclick = () => toggle(false);
  for (const b of card.querySelectorAll<HTMLElement>("[data-ws]")) b.onclick = () => { ws.value = b.dataset.ws!; ws.dispatchEvent(new Event("input", { bubbles: true })); };
  // drag the dial arrow: the dial is north-up, so the pointer's bearing is the wind direction
  let drag = -1;
  const aim = (e: PointerEvent) => {
    const r = dial.getBoundingClientRect(), a = Math.atan2(e.clientX - (r.left + r.width / 2), -(e.clientY - (r.top + r.height / 2)));
    wd.value = String(Math.round(((a * 180) / Math.PI + 360) % 360) % 360); wd.dispatchEvent(new Event("input", { bubbles: true }));
  };
  dial.addEventListener("pointerdown", (e) => { drag = e.pointerId; dial.setPointerCapture(drag); aim(e); });
  dial.addEventListener("pointermove", (e) => { if (e.pointerId === drag) aim(e); });
  for (const t of ["pointerup", "pointercancel"]) dial.addEventListener(t, () => { drag = -1; });
  let key = "";
  return {
    /** Call each frame with the camera's bearing; redraws only when something changed. */
    update(camBearing: number) {
      const s = +ws.value, to = +wd.value, k = `${s}|${to}|${Math.round(camBearing)}|${card.hidden}`;
      if (k === key) return; key = k;
      draw(rose, camBearing, roseAngle(to, camBearing), s === 0);
      $("w-rose-v").textContent = s ? `${s} m/s` : "calm";
      if (!card.hidden) {
        draw(dial, 0, to, s === 0);
        $("w-from").textContent = s ? `FROM ${Math.round(fromDeg(to))}° ${compass(fromDeg(to))} → TO ${to}° ${compass(to)}` : "CALM";
        $("w-speed").textContent = `${s} m/s · ${kmh(s)} km/h`;
      }
    },
  };
}
