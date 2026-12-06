import { drawCockpit, type Instruments } from "./cockpit.ts";

const HPX = 2; // the HUD canvas is drawn at half resolution and upscaled with hard edges (pixel-art look)

export interface HudState extends Pick<Instruments, "minimap"> {
  speedKmh: number; altAsl: number; agl: number; headingDeg: number; pitchDeg: number; rollDeg: number;
  throttle: number; stall: boolean; weapon: string; ammo: number; cam: string; paused: boolean; mouse: boolean;
  assist: boolean; compact: boolean; warn: string; pipper: { x: number; y: number } | null; etaS: number | null; fovDeg: number;
}

const GREEN = "#7dffa0";

/** Full-screen 2D overlay: pitch ladder, heading strip, speed/alt/throttle, weapon + bomb pipper. */
export class FlightHud {
  private c = document.createElement("canvas");
  private g = this.c.getContext("2d")!;

  constructor() {
    this.c.id = "fhud"; this.c.hidden = true;
    document.body.appendChild(this.c);
    addEventListener("resize", () => this.resize());
    this.resize();
  }
  private resize() { this.c.width = Math.ceil(innerWidth / HPX); this.c.height = Math.ceil(innerHeight / HPX); }
  show(v: boolean) { this.c.hidden = !v; }

  draw(s: HudState) {
    const g = this.g, W = innerWidth, H = innerHeight, cx = W / 2, cy = H / 2, pit = s.cam === "COCKPIT";
    g.setTransform(1 / HPX, 0, 0, 1 / HPX, 0, 0); // draw in CSS pixels
    g.clearRect(0, 0, W, H);
    g.strokeStyle = GREEN; g.fillStyle = GREEN; g.lineWidth = 1.5; g.font = "14px ui-monospace, monospace"; g.shadowColor = "#000"; g.shadowBlur = 3;

    // pitch ladder, rotated by roll (matches the cockpit camera exactly)
    const ppd = H / s.fovDeg;
    g.save(); g.translate(cx, cy); g.rotate((-s.rollDeg * Math.PI) / 180); // roll right (right wing down) turns the horizon counter-clockwise
    for (let a = -40; a <= 40; a += 10) {
      const y = (s.pitchDeg - a) * ppd; // nose-relative: higher pitch moves the ladder down
      if (Math.abs(y) > H * 0.45) continue;
      const w = a === 0 ? 170 : 60;
      g.beginPath();
      if (a >= 0) { g.moveTo(-w, y); g.lineTo(-24, y); g.moveTo(24, y); g.lineTo(w, y); }
      else { for (const sd of [-1, 1]) { for (let k = 0; k < 3; k++) { g.moveTo(sd * (24 + k * 12), y); g.lineTo(sd * (32 + k * 12), y); } } }
      g.stroke();
      if (a !== 0) { g.fillText(String(Math.abs(a)), w + 6, y + 5); g.fillText(String(Math.abs(a)), -w - 24, y + 5); }
    }
    g.restore();

    // boresight
    g.beginPath(); g.arc(cx, cy, 5, 0, 7); g.moveTo(cx - 16, cy); g.lineTo(cx - 6, cy); g.moveTo(cx + 6, cy); g.lineTo(cx + 16, cy); g.moveTo(cx, cy - 16); g.lineTo(cx, cy - 6); g.stroke();

    // heading strip
    g.textAlign = "center";
    const hd = s.headingDeg;
    const base = Math.round(hd / 5) * 5;
    for (let d = -45; d <= 45; d += 5) {
      const raw = base + d, deg = ((raw % 360) + 360) % 360, x = cx + (raw - hd) * 8;
      if (Math.abs(x - cx) > 330) continue;
      g.beginPath(); g.moveTo(x, 40); g.lineTo(x, deg % 10 === 0 ? 52 : 46); g.stroke();
      if (deg % 10 === 0) g.fillText(String(deg).padStart(3, "0"), x, 68);
    }
    g.beginPath(); g.moveTo(cx - 6, 34); g.lineTo(cx + 6, 34); g.lineTo(cx, 42); g.closePath(); g.fill();
    g.font = "bold 16px ui-monospace, monospace"; g.fillText(String(Math.round(hd) % 360).padStart(3, "0") + "°", cx, 26);

    if (pit) { this.tail(g, s, W, H); drawCockpit(g, W, H, s); this.hint(g, s, W, H); return; }

    // speed / altitude / throttle
    g.font = "15px ui-monospace, monospace"; g.textAlign = "left";
    const m = s.compact ? 14 : 40;
    g.fillText(`SPD ${Math.round(s.speedKmh)} km/h`, m, cy - 10);
    g.fillText(`MACH ${(s.speedKmh / 3.6 / 340).toFixed(2)}`, m, cy + 10);
    g.textAlign = "right";
    g.fillText(`ALT ${Math.round(s.altAsl)} m`, W - m, cy - 10);
    g.fillText(`AGL ${Math.round(s.agl)} m`, W - m, cy + 10);
    g.strokeRect(W - 60, cy + 40, 14, 120); g.fillRect(W - 60, cy + 160 - 120 * s.throttle, 14, 120 * s.throttle);
    g.textAlign = "center"; g.fillText("THR", W - 53, cy + 180);

    // weapon block
    g.textAlign = "left"; g.font = "15px ui-monospace, monospace";
    const wy = s.compact ? 100 : H - 90, lx = s.compact ? 14 : 40; // touch screens: keep clear of the on-screen stick
    g.fillText(`WPN  ${s.weapon}  ×${s.ammo}`, lx, wy);
    g.fillText(`CAM  ${s.cam}${s.mouse ? "   MOUSE" : ""}${s.assist ? "   ASSIST" : ""}`, lx, wy + 22);
    if (!s.compact) { g.fillStyle = "#cfe"; g.fillText("H: controls   G: assist   Esc: map", lx, wy + 44); g.fillStyle = GREEN; }

    this.tail(g, s, W, H);
    this.hint(g, s, W, H);
  }

  private tail(g: CanvasRenderingContext2D, s: HudState, W: number, H: number) {
    const cx = W / 2;
    // bomb / rocket impact pipper
    if (s.pipper) {
      const { x, y } = s.pipper;
      g.strokeStyle = "#ffd24a"; g.fillStyle = "#ffd24a";
      g.beginPath(); g.arc(x, y, 14, 0, 7); g.moveTo(x - 22, y); g.lineTo(x - 14, y); g.moveTo(x + 14, y); g.lineTo(x + 22, y); g.moveTo(x, y - 22); g.lineTo(x, y - 14); g.moveTo(x, y + 14); g.lineTo(x, y + 22); g.stroke();
      if (s.etaS !== null) { g.textAlign = "left"; g.fillText(`${s.etaS.toFixed(1)} s`, x + 26, y + 5); }
    }

    // warnings
    const warn = s.paused ? "PAUSED" : s.stall ? "STALL" : s.warn;
    if (warn) { g.textAlign = "center"; g.font = "bold 28px ui-monospace, monospace"; g.fillStyle = "#ff5a4a"; g.fillText(warn, cx, H * 0.28); }
  }

  /** One-line control hints along the bottom (top in the cockpit), keyboard players only. */
  private hint(g: CanvasRenderingContext2D, s: HudState, W: number, H: number) {
    if (s.compact) return;
    const txt = "W/S PITCH · A/D ROLL · SHIFT/CTRL THROTTLE · SPACE FIRE · R WEAPON · C CAMERA · DRAG LOOK · H HELP";
    const y = s.cam === "COCKPIT" ? H * 0.032 : H - 10;
    g.save(); g.shadowBlur = 0; g.font = "11px ui-monospace, monospace"; g.textAlign = "center";
    const w = g.measureText(txt).width + 16;
    if (s.cam !== "COCKPIT") { g.fillStyle = "#0b1824aa"; g.fillRect(W / 2 - w / 2, y - 12, w, 16); }
    g.fillStyle = "#e8f0f8"; g.fillText(txt, W / 2, y);
    g.restore();
  }
}
