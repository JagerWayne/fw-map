export type Action =
  | "pitchUp" | "pitchDown" | "rollLeft" | "rollRight" | "yawLeft" | "yawRight"
  | "throttleUp" | "throttleDown" | "airbrake" | "fire" | "nextWeapon" | "prevWeapon"
  | "camera" | "pause" | "reset" | "help" | "mouse" | "invert" | "assist" | "exit";

// First code is the rebindable primary key; the rest are fixed aliases.
const DEFAULTS: Record<Action, string[]> = {
  pitchDown: ["KeyW", "ArrowUp"], pitchUp: ["KeyS", "ArrowDown"],
  rollLeft: ["KeyA", "ArrowLeft"], rollRight: ["KeyD", "ArrowRight"],
  yawLeft: ["KeyQ"], yawRight: ["KeyE"],
  throttleUp: ["ShiftLeft", "KeyX"], throttleDown: ["ControlLeft", "KeyZ"], airbrake: ["KeyB"],
  fire: ["Space"], nextWeapon: ["KeyR"], prevWeapon: ["KeyT"],
  camera: ["KeyC"], pause: ["KeyP"], reset: ["Backspace"], help: ["KeyH"], mouse: ["KeyM"], invert: ["KeyI"], assist: ["KeyG"], exit: ["Escape"],
};
export const ACTIONS: [Action, string][] = [
  ["pitchDown", "Nose down"], ["pitchUp", "Nose up"], ["rollLeft", "Roll left"], ["rollRight", "Roll right"],
  ["yawLeft", "Yaw left"], ["yawRight", "Yaw right"], ["throttleUp", "Throttle up"], ["throttleDown", "Throttle down"],
  ["airbrake", "Air brake"], ["fire", "Drop bomb / fire"], ["nextWeapon", "Next weapon"], ["prevWeapon", "Previous weapon"],
  ["camera", "Camera (chase / cockpit / weapon)"], ["pause", "Pause"], ["reset", "Respawn"], ["help", "Controls help"],
  ["mouse", "Toggle mouse flight"], ["invert", "Invert pitch"], ["assist", "Flight assist on/off"], ["exit", "Back to map"],
];
const KEY = "fw-map.keys.v1";
const dead = (v: number, d = 0.12) => (Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d));
const label = (c: string) => c.replace(/^Key/, "").replace(/^Arrow/, "↔").replace("ShiftLeft", "Shift").replace("ControlLeft", "Ctrl");

export interface FlightInput { pitch: number; roll: number; yaw: number; throttleRate: number; airbrake: boolean }

/** Keyboard + gamepad + optional mouse flight input. Only listens while `enabled`. */
export class Input {
  enabled = false;
  invert = true;
  mouseOn = false;
  /** Easy mode: wings level and nose to the horizon when hands-off, bank limit, auto-throttle near stall, ground avoidance. */
  assist = localStorage.getItem("fw-map.assist") !== "0";
  readonly touch = { pitch: 0, roll: 0, thr: 0, fire: false };
  private touchActive = false;
  private assistBtn?: HTMLElement;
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

  isHeld(a: Action) { return (a === "fire" && this.touch.fire) || this.bindings[a].some((c) => this.held.has(c)); }
  toggleAssist() {
    this.assist = !this.assist; localStorage.setItem("fw-map.assist", this.assist ? "1" : "0");
    this.onChange?.(); this.assistBtn?.classList.toggle("on", this.assist);
  }
  /** Queue a one-shot action (on-screen buttons). */
  tap(a: Action) { if (this.enabled) this.edge.add(a); }
  /** True once per press (keyboard or gamepad button). */
  pressed(a: Action) { return this.edge.delete(a); }
  startRebind(a: Action) { this.rebinding = a; this.onChange?.(); }
  isRebinding(a: Action) { return this.rebinding === a; }
  resetBindings() { this.bindings = JSON.parse(JSON.stringify(DEFAULTS)); localStorage.removeItem(KEY); this.onChange?.(); }
  keyLabel(a: Action) { return label(this.bindings[a][0]); }

  /** Smoothed control demands for this frame; call once per frame while flying. */
  read(dt: number): FlightInput {
    // frame-rate independent smoothing; softer while the touch stick is in use
    const k = 1 - Math.exp(-dt * (this.touchActive ? 5 : 8));
    const ramp = (cur: number, target: number) => cur + (target - cur) * k;
    const axis = (pos: Action, neg: Action) => (this.isHeld(pos) ? 1 : 0) - (this.isHeld(neg) ? 1 : 0);
    let pitch = axis("pitchUp", "pitchDown"), roll = axis("rollRight", "rollLeft"), yaw = axis("yawRight", "yawLeft");
    let thr = axis("throttleUp", "throttleDown") + this.touch.thr;
    pitch += this.touch.pitch; roll += this.touch.roll;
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
    if (this.pressed("assist")) this.toggleAssist();
    const clamp = (v: number) => Math.max(-1, Math.min(1, v));
    this.sm.pitch = ramp(this.sm.pitch, clamp(pitch) * (this.invert ? -1 : 1));
    this.sm.roll = ramp(this.sm.roll, clamp(roll));
    this.sm.yaw = ramp(this.sm.yaw, clamp(yaw));
    return { pitch: this.sm.pitch, roll: this.sm.roll, yaw: this.sm.yaw, throttleRate: clamp(thr), airbrake: air };
  }

  /** On-screen flight controls for touch screens: virtual stick (left), throttle and action buttons (right). */
  buildTouch(): HTMLElement {
    const root = document.createElement("div");
    root.id = "touch"; root.hidden = true;
    root.innerHTML = `<div id="t-stick"><div id="t-knob"></div></div>
      <div id="t-thr" aria-label="Throttle"><i></i></div>
      <div id="t-btns"><button data-hold="fire" class="fire">🔥 FIRE</button>
      <div class="t-mini"><button data-tap="nextWeapon">WPN</button><button data-tap="camera">CAM</button><button data-tap="help">?</button><button data-tap="assist" class="assist">ASSIST</button></div></div>`;
    this.assistBtn = root.querySelector<HTMLElement>(".assist")!; this.assistBtn.classList.toggle("on", this.assist);
    const stick = root.querySelector<HTMLElement>("#t-stick")!, knob = root.querySelector<HTMLElement>("#t-knob")!, R = 60;
    const curve = (v: number) => 0.3 * v + 0.7 * v * v * v; // fine control near centre, full authority at the edge
    let id = -1, ox = 0, oy = 0, cx = 0, cy = 0;
    const set = (dx: number, dy: number) => {
      const m = Math.hypot(dx, dy), k = m > R ? R / m : 1;
      knob.style.transform = `translate(${cx + dx * k}px, ${cy + dy * k}px)`;
      this.touch.roll = curve(dead((dx * k) / R, 0.06)); this.touch.pitch = curve(dead((dy * k) / R, 0.06));
    };
    // floating stick: neutral is wherever the thumb lands, so the first touch never jerks the aircraft
    stick.addEventListener("pointerdown", (e) => {
      if (id !== -1) return; // one finger per control, so steering, throttle and fire work together
      id = e.pointerId; stick.setPointerCapture(id); this.touchActive = true; knob.classList.add("on");
      const r = stick.getBoundingClientRect(); ox = e.clientX; oy = e.clientY; cx = ox - (r.left + r.width / 2); cy = oy - (r.top + r.height / 2); set(0, 0);
    });
    stick.addEventListener("pointermove", (e) => { if (e.pointerId === id) set(e.clientX - ox, e.clientY - oy); });
    const end = (e: PointerEvent) => { if (e.pointerId === id) { id = -1; cx = cy = 0; set(0, 0); this.touchActive = false; knob.classList.remove("on"); } };
    stick.addEventListener("pointerup", end); stick.addEventListener("pointercancel", end);
    // throttle pill: slide up to climb the throttle, down to cut it; springs back to neutral on release
    const thr = root.querySelector<HTMLElement>("#t-thr")!, tk = thr.firstElementChild as HTMLElement;
    let tid = -1;
    const setThr = (y: number) => {
      const r = thr.getBoundingClientRect(), f = Math.min(1, Math.max(0, (r.bottom - y) / r.height)), v = (f - 0.5) * 2;
      this.touch.thr = Math.abs(v) < 0.15 ? 0 : v; tk.style.top = `${(1 - f) * 100}%`;
    };
    thr.addEventListener("pointerdown", (e) => { if (tid !== -1) return; tid = e.pointerId; thr.setPointerCapture(tid); thr.classList.add("on"); setThr(e.clientY); });
    thr.addEventListener("pointermove", (e) => { if (e.pointerId === tid) setThr(e.clientY); });
    const endThr = () => { tid = -1; this.touch.thr = 0; tk.style.top = "50%"; thr.classList.remove("on"); };
    thr.addEventListener("pointerup", endThr); thr.addEventListener("pointercancel", endThr);
    const hold = (name: string, on: boolean) => {
      if (name === "fire") { this.touch.fire = on; if (on) this.tap("fire"); }
    };
    // stuck-input guard for iOS / Android: drop every touch control when the page loses focus
    const dropAll = () => { id = -1; cx = cy = 0; set(0, 0); this.touchActive = false; knob.classList.remove("on"); endThr(); hold("fire", false); };
    addEventListener("blur", dropAll); document.addEventListener("visibilitychange", () => { if (document.hidden) dropAll(); });
    for (const b of root.querySelectorAll<HTMLButtonElement>("button")) {
      if (b.dataset.tap) b.addEventListener("pointerdown", (e) => { e.preventDefault(); this.tap(b.dataset.tap as Action); });
      const h = b.dataset.hold;
      if (h) {
        b.addEventListener("pointerdown", (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); hold(h, true); });
        for (const ev of ["pointerup", "pointercancel"]) b.addEventListener(ev, () => hold(h, false));
      }
    }
    root.addEventListener("contextmenu", (e) => e.preventDefault());
    return root;
  }

  /** Controls reference with click-to-rebind buttons. */
  buildHelp(): HTMLElement {
    const root = document.createElement("section");
    root.id = "help-ov"; root.hidden = true;
    const render = () => {
      root.innerHTML = `<header><h3>Flight controls</h3><button data-act="close">×</button></header>
        <table>${ACTIONS.map(([a, t]) => `<tr><td>${t}</td><td><button data-rebind="${a}">${this.isRebinding(a) ? "press a key…" : this.keyLabel(a)}</button>${DEFAULTS[a].length > 1 ? `<small> / ${DEFAULTS[a].slice(1).map(label).join(" ")}</small>` : ""}</td></tr>`).join("")}</table>
        <p><b>Gamepad:</b> right stick pitch/roll · left stick X yaw, Y throttle · A drop · Y next weapon · LB previous · RB camera · B air brake · Start pause · Back respawn.<br>
        <b>Touch:</b> left stick steers (pull down = nose up) · THR +/− · FIRE · WPN · CAM.<br>
        <b>Assist (G, off):</b> levels the wings when you let go, limits bank, adds throttle near stall and pulls up near the ground.<br>
        <b>Mouse flight (M):</b> mouse position relative to the screen centre steers like a stick. <b>I</b> inverts pitch.</p>
        <div class="row"><button data-act="assist">Assist: ${this.assist ? "ON" : "OFF"}</button><button data-act="reset">Reset to defaults</button></div>`;
    };
    root.addEventListener("click", (e) => {
      const t = e.target as HTMLElement;
      if (t.dataset.rebind) { this.startRebind(t.dataset.rebind as Action); }
      else if (t.dataset.act === "reset") this.resetBindings();
      else if (t.dataset.act === "assist") this.edge.add("assist");
      else if (t.dataset.act === "close") root.hidden = true;
    });
    this.onChange = render;
    render();
    return root;
  }
}
