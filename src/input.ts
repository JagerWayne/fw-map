export type Action =
  | "pitchUp" | "pitchDown" | "rollLeft" | "rollRight" | "yawLeft" | "yawRight"
  | "throttleUp" | "throttleDown" | "airbrake" | "fire" | "nextWeapon" | "prevWeapon"
  | "camera" | "pause" | "reset" | "help" | "mouse" | "invert" | "exit";

// First code is the rebindable primary key; the rest are fixed aliases.
const DEFAULTS: Record<Action, string[]> = {
  pitchDown: ["KeyW", "ArrowUp"], pitchUp: ["KeyS", "ArrowDown"],
  rollLeft: ["KeyA", "ArrowLeft"], rollRight: ["KeyD", "ArrowRight"],
  yawLeft: ["KeyQ"], yawRight: ["KeyE"],
  throttleUp: ["ShiftLeft", "KeyX"], throttleDown: ["ControlLeft", "KeyZ"], airbrake: ["KeyB"],
  fire: ["Space"], nextWeapon: ["KeyR"], prevWeapon: ["KeyT"],
  camera: ["KeyC"], pause: ["KeyP"], reset: ["Backspace"], help: ["KeyH"], mouse: ["KeyM"], invert: ["KeyI"], exit: ["Escape"],
};
export const ACTIONS: [Action, string][] = [
  ["pitchDown", "Nose down"], ["pitchUp", "Nose up"], ["rollLeft", "Roll left"], ["rollRight", "Roll right"],
  ["yawLeft", "Yaw left"], ["yawRight", "Yaw right"], ["throttleUp", "Throttle up"], ["throttleDown", "Throttle down"],
  ["airbrake", "Air brake"], ["fire", "Drop bomb / fire"], ["nextWeapon", "Next weapon"], ["prevWeapon", "Previous weapon"],
  ["camera", "Camera (chase / cockpit / weapon)"], ["pause", "Pause"], ["reset", "Respawn"], ["help", "Controls help"],
  ["mouse", "Toggle mouse flight"], ["invert", "Invert pitch"], ["exit", "Back to map"],
];
const KEY = "fw-map.keys.v1";
const dead = (v: number, d = 0.12) => (Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d));
const label = (c: string) => c.replace(/^Key/, "").replace(/^Arrow/, "↔").replace("ShiftLeft", "Shift").replace("ControlLeft", "Ctrl");

export interface FlightInput { pitch: number; roll: number; yaw: number; throttleRate: number; airbrake: boolean }

/** Keyboard + gamepad + optional mouse flight input. Only listens while `enabled`. */
export class Input {
  enabled = false;
  invert = false;
  mouseOn = false;
  bindings: Record<Action, string[]>;
  private held = new Set<string>();
  private edge = new Set<Action>();
  private sm = { pitch: 0, roll: 0, yaw: 0 };
  private mouse = { x: 0, y: 0 };
  private padPrev: boolean[] = [];
  private rebinding: Action | null = null;
  onChange?: () => void;

  constructor() {
    this.bindings = JSON.parse(JSON.stringify(DEFAULTS));
    try { Object.assign(this.bindings, JSON.parse(localStorage.getItem(KEY) ?? "{}")); } catch { /* corrupt storage: keep defaults */ }
    addEventListener("keydown", (e) => this.onKey(e, true));
    addEventListener("keyup", (e) => this.onKey(e, false));
    addEventListener("blur", () => this.held.clear());
    addEventListener("mousemove", (e) => { this.mouse.x = (e.clientX / innerWidth) * 2 - 1; this.mouse.y = (e.clientY / innerHeight) * 2 - 1; });
  }

  private actionsFor(code: string) { return (Object.keys(this.bindings) as Action[]).filter((a) => this.bindings[a].includes(code)); }

  private onKey(e: KeyboardEvent, down: boolean) {
    if (down && this.rebinding) {
      e.preventDefault();
      if (e.code !== "Escape") {
        this.bindings[this.rebinding] = [e.code, ...DEFAULTS[this.rebinding].slice(1)];
        localStorage.setItem(KEY, JSON.stringify(this.bindings));
      }
      this.rebinding = null; this.onChange?.();
      return;
    }
    if (!this.enabled) return;
    const acts = this.actionsFor(e.code);
    if (!acts.length) return;
    if ((e.target as HTMLElement)?.tagName === "INPUT" || (e.target as HTMLElement)?.tagName === "SELECT") return;
    e.preventDefault(); // stop Space/arrows scrolling the page
    if (down) { this.held.add(e.code); if (!e.repeat) acts.forEach((a) => this.edge.add(a)); } else this.held.delete(e.code);
  }

  isHeld(a: Action) { return this.bindings[a].some((c) => this.held.has(c)); }
  /** True once per press (keyboard or gamepad button). */
  pressed(a: Action) { return this.edge.delete(a); }
  startRebind(a: Action) { this.rebinding = a; this.onChange?.(); }
  isRebinding(a: Action) { return this.rebinding === a; }
  resetBindings() { this.bindings = JSON.parse(JSON.stringify(DEFAULTS)); localStorage.removeItem(KEY); this.onChange?.(); }
  keyLabel(a: Action) { return label(this.bindings[a][0]); }

  /** Smoothed control demands for this frame; call once per frame while flying. */
  read(dt: number): FlightInput {
    // ease toward the demand: 6 units/s pushing out, 10 units/s returning to centre
    const ramp = (cur: number, target: number) => {
      const r = (Math.abs(target) > Math.abs(cur) ? 6 : 10) * dt;
      return cur + Math.max(-r, Math.min(r, target - cur));
    };
    const axis = (pos: Action, neg: Action) => (this.isHeld(pos) ? 1 : 0) - (this.isHeld(neg) ? 1 : 0);
    let pitch = axis("pitchUp", "pitchDown"), roll = axis("rollRight", "rollLeft"), yaw = axis("yawRight", "yawLeft");
    let thr = axis("throttleUp", "throttleDown");
    let air = this.isHeld("airbrake");

    const pad = navigator.getGamepads?.().find((p) => p && p.connected);
    if (pad) {
      const ax = (i: number) => dead(pad.axes[i] ?? 0);
      roll += ax(2); pitch += ax(3); yaw += ax(0); thr += -ax(1);
      const b = pad.buttons.map((x) => x.pressed);
      const press = (i: number, a: Action) => { if (b[i] && !this.padPrev[i]) this.edge.add(a); };
      press(0, "fire"); press(3, "nextWeapon"); press(4, "prevWeapon"); press(5, "camera"); press(9, "pause"); press(8, "reset"); press(12, "throttleUp");
      air = air || !!b[1];
      this.padPrev = b;
    }
    if (this.mouseOn) { roll += dead(this.mouse.x, 0.06); pitch += dead(this.mouse.y, 0.06); }
    if (this.pressed("mouse")) { this.mouseOn = !this.mouseOn; }
    if (this.pressed("invert")) this.invert = !this.invert;
    const clamp = (v: number) => Math.max(-1, Math.min(1, v));
    this.sm.pitch = ramp(this.sm.pitch, clamp(pitch) * (this.invert ? -1 : 1));
    this.sm.roll = ramp(this.sm.roll, clamp(roll));
    this.sm.yaw = ramp(this.sm.yaw, clamp(yaw));
    return { pitch: this.sm.pitch, roll: this.sm.roll, yaw: this.sm.yaw, throttleRate: clamp(thr), airbrake: air };
  }

  /** Controls reference with click-to-rebind buttons. */
  buildHelp(): HTMLElement {
    const root = document.createElement("section");
    root.id = "help-ov"; root.hidden = true;
    const render = () => {
      root.innerHTML = `<header><h3>Flight controls</h3><button data-act="close">×</button></header>
        <table>${ACTIONS.map(([a, t]) => `<tr><td>${t}</td><td><button data-rebind="${a}">${this.isRebinding(a) ? "press a key…" : this.keyLabel(a)}</button>${DEFAULTS[a].length > 1 ? `<small> / ${DEFAULTS[a].slice(1).map(label).join(" ")}</small>` : ""}</td></tr>`).join("")}</table>
        <p><b>Gamepad:</b> right stick pitch/roll · left stick X yaw, Y throttle · A drop · Y next weapon · LB previous · RB camera · B air brake · Start pause · Back respawn.<br>
        <b>Mouse flight (M):</b> mouse position relative to the screen centre steers like a stick. <b>I</b> inverts pitch.</p>
        <div class="row"><button data-act="reset">Reset to defaults</button></div>`;
    };
    root.addEventListener("click", (e) => {
      const t = e.target as HTMLElement;
      if (t.dataset.rebind) { this.startRebind(t.dataset.rebind as Action); }
      else if (t.dataset.act === "reset") this.resetBindings();
      else if (t.dataset.act === "close") root.hidden = true;
    });
    this.onChange = render;
    render();
    return root;
  }
}
