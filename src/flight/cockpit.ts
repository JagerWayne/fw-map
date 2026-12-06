/** What the cockpit instruments read. Angles in degrees, speeds km/h, heights m. */
export interface Instruments {
  speedKmh: number; altAsl: number; agl: number; headingDeg: number; pitchDeg: number; rollDeg: number; throttle: number;
  weapon: string; ammo: number; minimap: { canvas: HTMLCanvasElement; u: number; v: number } | null;
}

const PANEL = "#2b3038", LIP = "#5a626d", DARK = "#15191e", ORANGE = "#f07a28", SCREEN = "#0b2614", GREEN = "#5dff7a";

/**
 * Pixel-art cockpit (reference video): window frame with struts, instrument panel with an attitude ball,
 * round gauges, a moving-map radar screen and a weapons screen. Drawn in CSS pixels onto the HUD canvas.
 */
export function drawCockpit(g: CanvasRenderingContext2D, W: number, H: number, s: Instruments) {
  const top = H * 0.64, u = Math.min(W / 100, (H - top) / 36); // u: layout unit that fits portrait and landscape
  g.save();
  g.shadowBlur = 0;

  // window frame: top bar with orange accents, side struts down to the panel
  g.fillStyle = DARK; g.fillRect(0, 0, W, H * 0.045);
  g.fillStyle = ORANGE; g.fillRect(0, H * 0.045 - 3, W * 0.18, 3); g.fillRect(W * 0.82, H * 0.045 - 3, W * 0.18, 3);
  g.fillStyle = PANEL;
  g.beginPath(); g.moveTo(0, 0); g.lineTo(W * 0.07, 0); g.lineTo(W * 0.035, top); g.lineTo(0, top); g.fill();
  g.beginPath(); g.moveTo(W, 0); g.lineTo(W * 0.93, 0); g.lineTo(W * 0.965, top); g.lineTo(W, top); g.fill();

  // panel body with a lit lip and a glare shield
  g.fillStyle = PANEL; g.fillRect(0, top, W, H - top);
  g.fillStyle = LIP; g.fillRect(0, top, W, 3);
  g.fillStyle = DARK; g.fillRect(W * 0.3, top - 6, W * 0.4, 6);
  g.fillStyle = ORANGE; for (let i = 0; i < 6; i++) g.fillRect(W * 0.42 + i * W * 0.028, top + 4, W * 0.018, 3);

  const cy = top + (H - top) * 0.5, cx = W / 2;
  // attitude ball
  const r = Math.min(9 * u, (H - top) * 0.42);
  g.save(); g.beginPath(); g.arc(cx, cy, r, 0, 7); g.clip();
  g.translate(cx, cy); g.rotate((-s.rollDeg * Math.PI) / 180);
  const off = (s.pitchDeg / 45) * r;
  g.fillStyle = "#3d8fe0"; g.fillRect(-r * 2, -r * 3 + off, r * 4, r * 3);
  g.fillStyle = "#a8642c"; g.fillRect(-r * 2, off, r * 4, r * 3);
  g.strokeStyle = "#fff"; g.lineWidth = 2; g.beginPath(); g.moveTo(-r * 2, off); g.lineTo(r * 2, off); g.stroke();
  for (let a = -30; a <= 30; a += 10) if (a) { const y = off - (a / 45) * r; g.beginPath(); g.moveTo(-r * 0.25, y); g.lineTo(r * 0.25, y); g.stroke(); }
  g.restore();
  g.strokeStyle = LIP; g.lineWidth = 4; g.beginPath(); g.arc(cx, cy, r + 2, 0, 7); g.stroke();
  g.strokeStyle = ORANGE; g.lineWidth = 3; g.beginPath(); g.moveTo(cx - r * 0.5, cy); g.lineTo(cx - r * 0.15, cy); g.lineTo(cx, cy + r * 0.12); g.lineTo(cx + r * 0.15, cy); g.lineTo(cx + r * 0.5, cy); g.stroke();

  // round gauges either side of the ball
  const gr = Math.min(4.2 * u, r * 0.48);
  const gauge = (x: number, y: number, frac: number, label: string) => {
    g.fillStyle = DARK; g.beginPath(); g.arc(x, y, gr, 0, 7); g.fill();
    g.strokeStyle = LIP; g.lineWidth = 2; g.stroke();
    g.strokeStyle = "#cfd6dd"; g.lineWidth = 1;
    for (let i = 0; i <= 10; i++) { const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5; g.beginPath(); g.moveTo(x + Math.cos(a) * gr * 0.78, y + Math.sin(a) * gr * 0.78); g.lineTo(x + Math.cos(a) * gr * 0.92, y + Math.sin(a) * gr * 0.92); g.stroke(); }
    const a = Math.PI * 0.75 + Math.max(0, Math.min(1, frac)) * Math.PI * 1.5;
    g.strokeStyle = ORANGE; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * gr * 0.8, y + Math.sin(a) * gr * 0.8); g.stroke();
    g.fillStyle = "#cfd6dd"; g.font = `${Math.max(8, gr * 0.36) | 0}px ui-monospace, monospace`; g.textAlign = "center"; g.fillText(label, x, y + gr * 0.62);
  };
  const gx = r + gr + 2.5 * u;
  gauge(cx - gx, cy - gr * 1.05, s.speedKmh / 1400, "SPD"); gauge(cx - gx, cy + gr * 1.05, s.altAsl / 5000, "ALT");
  gauge(cx + gx, cy - gr * 1.05, s.throttle, "THR"); gauge(cx + gx, cy + gr * 1.05, Math.min(1, s.agl / 1500), "AGL");

  // screens: moving map (left), weapons (right)
  const sw = Math.min(16 * u, (W - 2 * (gx + gr) - 6 * u) / 2 - 2 * u), sh = Math.min(sw, (H - top) * 0.8);
  if (sw > 40) {
    const lx = cx - gx - gr - 2 * u - sw, rx = cx + gx + gr + 2 * u, sy = cy - sh / 2;
    for (const x of [lx, rx]) { g.fillStyle = LIP; g.fillRect(x - 3, sy - 3, sw + 6, sh + 6); g.fillStyle = SCREEN; g.fillRect(x, sy, sw, sh); }
    if (s.minimap) { // heading-up map around the aircraft
      const m = s.minimap, k = 2.2; // zoom: canvas px per screen px
      g.save(); g.beginPath(); g.rect(lx, sy, sw, sh); g.clip();
      g.translate(lx + sw / 2, sy + sh * 0.62); g.rotate((-s.headingDeg * Math.PI) / 180); g.scale(k, k);
      g.imageSmoothingEnabled = false;
      g.drawImage(m.canvas, -m.u * m.canvas.width, -m.v * m.canvas.height);
      g.restore();
      g.fillStyle = GREEN; g.beginPath(); const px = lx + sw / 2, py = sy + sh * 0.62;
      g.moveTo(px, py - 6); g.lineTo(px - 4, py + 4); g.lineTo(px + 4, py + 4); g.fill();
    }
    g.fillStyle = GREEN; g.textAlign = "left"; const fs = Math.max(9, sh * 0.13) | 0; g.font = `bold ${fs}px ui-monospace, monospace`;
    g.fillText(String(Math.round(s.altAsl)).padStart(5, " "), rx + 6, sy + fs + 4);
    g.font = `${(fs * 0.8) | 0}px ui-monospace, monospace`;
    g.fillText(s.weapon.toUpperCase().slice(0, 14), rx + 6, sy + fs * 2.4);
    g.fillText(`x${s.ammo}`, rx + 6, sy + fs * 3.5);
    g.fillText(`${Math.round(s.speedKmh)} KMH`, rx + 6, sy + sh - 6);
  }
  g.restore();
}

/** Green-on-black land mask of the island for the moving map (1 px per `step` cells). */
export function buildMinimap(land: Uint8Array, cols: number, rows: number, step = 3) {
  const c = document.createElement("canvas"); c.width = Math.ceil(cols / step); c.height = Math.ceil(rows / step);
  const g = c.getContext("2d")!, img = g.createImageData(c.width, c.height);
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
    const on = land[Math.min(rows - 1, y * step) * cols + Math.min(cols - 1, x * step)], o = (y * c.width + x) * 4;
    img.data[o] = on ? 60 : 8; img.data[o + 1] = on ? 200 : 38; img.data[o + 2] = on ? 90 : 20; img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}
