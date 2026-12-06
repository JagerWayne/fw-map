import * as THREE from "three";
import { view, WU } from "./terrain.ts";

/** Smoke/dust drift is time-lapsed so a few m/s of wind visibly shears the plume within ~30 s. */
const WIND_TIMELAPSE = 12;
const N_CAP = 380, N_STEM = 620, N = N_CAP + N_STEM + 160; // cap puffs, stem puffs, ground dust

/** Expanding shock shell + fireball + flash light + buoyant wind-sheared smoke plume, all in world units. */
export class Blast {
  group = new THREE.Group();
  private shell = new THREE.Mesh(
    new THREE.SphereGeometry(1, 48, 24),
    new THREE.MeshBasicMaterial({ color: 0xffe6b0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
  );
  private ball = new THREE.Mesh(
    new THREE.SphereGeometry(1, 24, 16),
    new THREE.MeshBasicMaterial({ color: 0xffa030, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  private light = new THREE.PointLight(0xffd9a0, 0, 0, 1.5);
  private smoke: THREE.Points;
  private pp = new Float32Array(N * 3); private pv = new Float32Array(N * 3);
  private ps = new Float32Array(N); private pa = new Float32Array(N); private ph = new Float32Array(N);
  private pk = new Float32Array(N); private pseed = new Float32Array(N);
  private pb = new Float32Array(N); private pl = new Float32Array(N); private born = new Uint8Array(N);
  private uScale = { value: 800 }; private uTop = { value: 10 };
  private t = -1;
  private rMax = 1; private fire = 1; private arrival: [number, number][] = [];
  private wind = new THREE.Vector2(); // world units/s at full wind (already time-lapsed)

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pp, 3));
    g.setAttribute("aSize", new THREE.BufferAttribute(this.ps, 1));
    g.setAttribute("aAlpha", new THREE.BufferAttribute(this.pa, 1));
    g.setAttribute("aHeat", new THREE.BufferAttribute(this.ph, 1));
    g.setAttribute("aKind", new THREE.BufferAttribute(this.pk, 1));
    g.setAttribute("aSeed", new THREE.BufferAttribute(this.pseed, 1));
    this.smoke = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uScale: this.uScale, uTop: this.uTop },
      vertexShader: `attribute float aSize; attribute float aAlpha; attribute float aHeat; attribute float aKind; attribute float aSeed;
        uniform float uScale; uniform float uTop;
        varying float vA; varying float vH; varying float vK; varying float vS; varying float vY;
        void main(){ vA=aAlpha; vH=aHeat; vK=aKind; vS=aSeed; vY=clamp(position.y/uTop,0.,1.);
          vec4 mv=modelViewMatrix*vec4(position,1.); gl_PointSize=min(aSize*uScale/-mv.z,500.); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `varying float vA; varying float vH; varying float vK; varying float vS; varying float vY;
        float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
        float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
          return mix(mix(h(i),h(i+vec2(1.,0.)),f.x),mix(h(i+vec2(0.,1.)),h(i+vec2(1.,1.)),f.x),f.y); }
        void main(){
          vec2 c=gl_PointCoord-.5; float d=length(c)*2.;
          float nz=vn(c*5.+vS*40.)*.6+vn(c*11.+vS*13.)*.4;
          float a=smoothstep(1.,.15,d+(nz-.5)*.6)*vA; if(a<.01) discard;
          float lit=clamp(.5-c.y+(nz-.5)*.4,0.,1.);              // lit from above, billowy self-shadow
          vec3 smoke=mix(vec3(.13,.12,.12),vec3(.66,.64,.62),lit*.65+vY*.35);
          vec3 dust=mix(vec3(.38,.31,.22),vec3(.72,.62,.46),lit);
          vec3 col=mix(smoke,dust,vK);
          col=mix(col,vec3(1.,.52,.14)*(1.2-d*.5),vH*(1.-d*.5));    // fire glow fades as the puff cools
          gl_FragColor=vec4(col,a); }`,
    }));
    this.smoke.frustumCulled = false;
    this.group.add(this.shell, this.ball, this.light, this.smoke);
    this.group.visible = false;
  }

  setViewport(h: number, fovDeg: number) { this.uScale.value = h / (2 * Math.tan((fovDeg * Math.PI) / 360)); }

  /**
   * originWorld: ground point. arrival: [radiusM, seconds] samples for the shock front. visual: exaggeration multiplier.
   * windMs: wind velocity (m/s) the plume is carried by (x east, z south).
   */
  start(originWorld: THREE.Vector3, arrival: [number, number][], fireballM: number, visual: number, windMs: [number, number]) {
    this.group.position.copy(originWorld);
    this.arrival = arrival; this.rMax = arrival[arrival.length - 1][0] * WU;
    this.fire = Math.max(fireballM * WU * Math.sqrt(visual), 1.2); // sqrt: plume grows slower than the crater exaggeration
    this.uTop.value = this.fire * 6;
    this.wind.set(windMs[0] * WU * WIND_TIMELAPSE, windMs[1] * WU * WIND_TIMELAPSE);
    for (let i = 0; i < N; i++) {
      this.born[i] = 0; this.pa[i] = 0; this.pseed[i] = Math.random();
      if (i < N_CAP) { this.pk[i] = 0; this.pb[i] = Math.random() * 0.5; }
      else if (i < N_CAP + N_STEM) { this.pk[i] = 0; this.pb[i] = 0.3 + ((i - N_CAP) / N_STEM) * 7; } // stem keeps feeding the column
      else { this.pk[i] = 1; this.pb[i] = Math.random() * 1.2; }
    }
    this.t = 0; this.group.visible = true;
  }

  private spawn(i: number) {
    const f = this.fire, k = i * 3, a = Math.random() * 6.283, u = Math.random();
    this.born[i] = 1; this.ph[i] = 1;
    if (i < N_CAP) { // fireball puffs that become the mushroom cap
      const r = f * 0.7 * Math.cbrt(u), e = Math.acos(2 * Math.random() - 1);
      this.pp.set([Math.cos(a) * Math.sin(e) * r, f * (0.8 + 0.6 * Math.cos(e)), Math.sin(a) * Math.sin(e) * r], k);
      this.pv.set([Math.cos(a) * f * 0.35, f * (1.3 + Math.random() * 1.2), Math.sin(a) * f * 0.35], k);
      this.ps[i] = f * (1.0 + Math.random() * 0.8); this.pl[i] = 32 + Math.random() * 16;
    } else if (i < N_CAP + N_STEM) { // dirty stem drawn up behind the cap
      const r = f * 0.3 * Math.sqrt(u);
      this.pp.set([Math.cos(a) * r, 0.1, Math.sin(a) * r], k);
      this.pv.set([Math.cos(a) * f * 0.1, f * (0.9 + Math.random() * 1.0), Math.sin(a) * f * 0.1], k);
      this.ps[i] = f * (0.5 + Math.random() * 0.5); this.pl[i] = 26 + Math.random() * 14;
    } else { // ground-hugging dust ring thrown out by the shock
      const r = f * 0.5;
      this.pp.set([Math.cos(a) * r, 0.15, Math.sin(a) * r], k);
      const s = f * (1.5 + Math.random() * 2.5);
      this.pv.set([Math.cos(a) * s, f * 0.15 * Math.random(), Math.sin(a) * s], k);
      this.ps[i] = f * (0.6 + Math.random() * 0.5); this.pl[i] = 12 + Math.random() * 8;
    }
  }

  private radiusAt(t: number) {
    const a = this.arrival;
    if (t >= a[a.length - 1][1]) return a[a.length - 1][0];
    for (let i = 1; i < a.length; i++) if (t <= a[i][1]) {
      const f = (t - a[i - 1][1]) / (a[i][1] - a[i - 1][1] || 1);
      return a[i - 1][0] + f * (a[i][0] - a[i - 1][0]);
    }
    return 0;
  }

  update(dt: number) {
    if (this.t < 0) return;
    this.t += dt;
    const t = this.t, tEnd = this.arrival[this.arrival.length - 1][1], f = this.fire, hmax = f * 6;
    const r = this.radiusAt(t) * WU;
    this.shell.scale.set(r, r * 0.6, r);
    (this.shell.material as THREE.MeshBasicMaterial).opacity = t > tEnd ? 0 : 0.18 * (1 - r / (this.rMax * 1.05));
    const fb = Math.min(1, t / 0.6), fade = Math.max(0, 1 - t / 5);
    this.ball.scale.setScalar(f * (0.3 + 0.7 * fb) * (1 + 0.2 * t));
    (this.ball.material as THREE.MeshBasicMaterial).opacity = 0.9 * fade;
    this.light.position.y = f; this.light.distance = f * 30;
    this.light.intensity = 4000 * f * f * Math.exp(-t * 3);

    const drag = Math.exp(-0.45 * dt), dustDrag = Math.exp(-1.3 * dt);
    for (let i = 0; i < N; i++) {
      const age = t - this.pb[i];
      if (age < 0) continue;
      if (!this.born[i]) this.spawn(i);
      const k = i * 3, dust = this.pk[i] > 0.5, seed = this.pseed[i] * 40;
      const y = this.pp[k + 1];
      if (dust) {
        this.pv[k] *= dustDrag; this.pv[k + 2] *= dustDrag; this.pv[k + 1] = Math.max(0, this.pv[k + 1] * dustDrag - 0.05 * f * dt);
      } else {
        // buoyancy fades toward the stabilisation height, then the cloud spreads sideways (anvil)
        this.pv[k + 1] = this.pv[k + 1] * drag + f * 0.55 * Math.max(0, 1 - y / hmax) * dt;
        if (y > hmax * 0.8) {
          const hx = this.pp[k], hz = this.pp[k + 2], hl = Math.hypot(hx, hz) + 1e-3;
          this.pv[k] += (hx / hl) * f * 0.12 * dt; this.pv[k + 2] += (hz / hl) * f * 0.12 * dt;
        }
        // turbulent billowing
        this.pv[k] += Math.sin(t * 0.9 + seed + y * 0.6) * f * 0.3 * dt;
        this.pv[k + 2] += Math.cos(t * 0.8 + seed * 1.7 + y * 0.5) * f * 0.3 * dt;
      }
      // wind shear: the column bends downwind, stronger higher up
      const shear = dust ? 0.5 : 0.3 + 0.7 * Math.min(1, Math.max(0, y) / hmax);
      this.pp[k] += (this.pv[k] + this.wind.x * shear) * dt;
      this.pp[k + 1] += this.pv[k + 1] * dt;
      this.pp[k + 2] += (this.pv[k + 2] + this.wind.y * shear) * dt;
      this.ps[i] = Math.min(this.ps[i] * (1 + (dust ? 0.3 : 0.17) * dt), f * 6);
      this.ph[i] = Math.max(0, 1 - age / (dust ? 0.8 : 3.5));
      const life = this.pl[i], fin = Math.min(1, age / 0.6), fout = Math.min(1, Math.max(0, (life - age) / (life * 0.5)));
      this.pa[i] = (dust ? 0.5 : 0.78) * fin * fout;
    }
    const g = this.smoke.geometry;
    for (const n of ["position", "aSize", "aAlpha", "aHeat", "aKind", "aSeed"]) g.getAttribute(n).needsUpdate = true;
    if (t > 8 + 50) this.clear();
  }

  clear() { this.t = -1; this.group.visible = false; this.light.intensity = 0; }
  get running() { return this.t >= 0; }
}

/** A few Blast instances so salvos and bomb sticks don't cut each other's plumes off (oldest is recycled). */
export class BlastPool {
  group = new THREE.Group();
  private items = Array.from({ length: 4 }, () => new Blast());
  private next = 0;
  constructor() { this.items.forEach((b) => this.group.add(b.group)); }
  setViewport(h: number, fov: number) { this.items.forEach((b) => b.setViewport(h, fov)); }
  start(...a: Parameters<Blast["start"]>) {
    const b = this.items.find((x) => !x.running) ?? this.items[this.next++ % this.items.length];
    b.start(...a);
  }
  update(dt: number) { this.items.forEach((b) => b.update(dt)); }
  clear() { this.items.forEach((b) => b.clear()); }
}

/** Damped-harmonic camera shake events. Offsets are in world units. */
export class Shake {
  private ev: { t0: number; amp: number; f: number; tau: number }[] = [];
  private t = 0;
  off = new THREE.Vector3();

  add(delayS: number, amp: number, freq: number, tau: number) { this.ev.push({ t0: this.t + delayS, amp, f: freq, tau }); }
  clear() { this.ev = []; this.off.set(0, 0, 0); }

  update(dt: number) {
    this.t += dt;
    this.off.set(0, 0, 0);
    this.ev = this.ev.filter((e) => this.t - e.t0 < e.tau * 6);
    for (const e of this.ev) {
      const s = this.t - e.t0;
      if (s < 0) continue;
      const a = e.amp * Math.exp(-s / e.tau), w = 2 * Math.PI * e.f * s;
      this.off.x += a * Math.sin(w); this.off.y += a * Math.sin(w * 1.31 + 1.7) * 0.8; this.off.z += a * Math.sin(w * 0.87 + 3.1);
    }
    if (this.off.length() > 0.6) this.off.setLength(0.6); // cap stacked shakes (world units, 1 = one 40 m cell)
  }
}

export class Sound {
  muted = typeof localStorage !== "undefined" && localStorage.getItem("fw-map.mute") === "1";
  private ctx?: AudioContext;
  private eng?: { f: BiquadFilterNode; g: GainNode };
  private whi?: { f: BiquadFilterNode; g: GainNode };
  private tone?: { o1: OscillatorNode; o2: OscillatorNode; g: GainNode };
  /** Two slightly detuned sines with a fast flutter: the thin falling-bomb whistle. */
  private makeTone() {
    const c = this.ac(), g = c.createGain(), lfo = c.createOscillator(), lg = c.createGain(), o1 = c.createOscillator(), o2 = c.createOscillator();
    g.gain.value = 0; lfo.frequency.value = 11; lg.gain.value = 0.02; lfo.connect(lg).connect(g.gain);
    o1.type = "sine"; o2.type = "triangle"; o1.connect(g); o2.connect(g); g.connect(c.destination);
    o1.start(); o2.start(); lfo.start();
    return { o1, o2, g };
  }
  private ac() { return (this.ctx ??= new AudioContext()); }
  /** Create/resume the context; call from a user gesture (mobile browsers block audio until then). */
  unlock() { const c = this.ac(); if (c.state === "suspended") void c.resume(); }
  setMuted(m: boolean) {
    this.muted = m; localStorage.setItem("fw-map.mute", m ? "1" : "0");
    if (m) { this.engine(0, false); this.whistle(0, 0); }
  }
  tick(high = false) {
    if (this.muted) return;
    const c = this.ac(), o = c.createOscillator(), g = c.createGain();
    o.frequency.value = high ? 1320 : 880; g.gain.setValueAtTime(0.15, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.09);
    o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + 0.1);
  }
  private noise(secs: number, decay: number) {
    const c = this.ac(), len = Math.floor(c.sampleRate * secs), buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (c.sampleRate * decay));
    const s = c.createBufferSource(); s.buffer = buf; return s;
  }
  /** Endless smoothed noise through a filter into a silent gain: base for the engine roar and bomb whoosh. */
  private loop(type: BiquadFilterType, q: number) {
    const c = this.ac(), len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) { b = 0.97 * b + 0.03 * (Math.random() * 2 - 1); d[i] = b * 6; } // brownish: soft, no hiss
    const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = buf; src.loop = true; f.type = type; f.Q.value = q; g.gain.value = 0;
    src.connect(f).connect(g).connect(c.destination); src.start();
    return { f, g };
  }
  /** The sharp N-wave crack of the shock front arriving, on top of the low boom. */
  crack(power: number, delayS: number) {
    if (this.muted) return;
    const c = this.ac(), s = this.noise(0.5, 0.06), f = c.createBiquadFilter(), g = c.createGain();
    f.type = "highpass"; f.frequency.value = 900; g.gain.value = 0.15 + 0.6 * power;
    s.connect(f).connect(g).connect(c.destination); s.start(c.currentTime + delayS);
  }
  /**
   * Full explosion: a sub-bass thump, a mid crunch, the shock crack, the low boom and a rolling echo tail for big blasts.
   * power 0..1 (log yield); delayS is the sound's travel time to the camera.
   */
  impact(power: number, delayS: number) {
    if (this.muted) return;
    const c = this.ac(), t = c.currentTime + delayS, v = 0.9 + Math.random() * 0.2, far = Math.min(1, delayS / 6);
    const o = c.createOscillator(), og = c.createGain();
    o.frequency.setValueAtTime(95 * v, t); o.frequency.exponentialRampToValueAtTime(26, t + 0.7 + power);
    og.gain.setValueAtTime(0.9 * (0.3 + 0.7 * power) * (1 - far * 0.5), t); og.gain.exponentialRampToValueAtTime(0.001, t + 1 + 2.5 * power);
    o.connect(og).connect(c.destination); o.start(t); o.stop(t + 4);
    const cr = this.noise(1.1, 0.25), cf = c.createBiquadFilter(), cg = c.createGain(); // crunch: noise whose filter closes as it decays
    cf.type = "lowpass"; cf.frequency.setValueAtTime(2600 * (1 - far * 0.6), t); cf.frequency.exponentialRampToValueAtTime(180, t + 1.1);
    cg.gain.value = 0.35 + 0.5 * power; cr.connect(cf).connect(cg).connect(c.destination); cr.start(t);
    this.crack(power, delayS); this.boom(power, delayS);
    if (power > 0.35) { // rolling echo: feedback delay off a low-passed copy of the boom
      const src = this.noise(2.2, 0.6), lf = c.createBiquadFilter(), dl = c.createDelay(1), fb = c.createGain(), eg = c.createGain();
      lf.type = "lowpass"; lf.frequency.value = 500; dl.delayTime.value = 0.27; fb.gain.value = 0.5; eg.gain.value = 0.35 * power;
      src.connect(lf).connect(eg).connect(c.destination); lf.connect(dl); dl.connect(fb).connect(dl); dl.connect(eg);
      src.start(t + 0.1);
    }
  }
  boom(power: number, delayS: number) {
    if (this.muted) return;
    const c = this.ac(), s = this.noise(4, 0.9), f = c.createBiquadFilter(), g = c.createGain();
    f.type = "lowpass"; f.frequency.value = 250 + 600 * power; g.gain.value = 0.25 + 0.75 * power;
    s.connect(f).connect(g).connect(c.destination); s.start(c.currentTime + delayS);
  }
  /** Launch sound: motor whoosh for rockets, a flat bang for shells, a soft clunk for released bombs. */
  launch(kind: "bomb" | "rocket" | "shell", kg = 250) {
    if (this.muted) return;
    if (kind === "bomb") return this.release(kg);
    const c = this.ac(), t = c.currentTime, f = c.createBiquadFilter(), g = c.createGain();
    const s = this.noise(kind === "rocket" ? 1.6 : 0.5, kind === "rocket" ? 0.7 : kind === "shell" ? 0.08 : 0.04);
    f.type = kind === "rocket" ? "bandpass" : "lowpass"; f.Q.value = 1.5;
    f.frequency.setValueAtTime(kind === "rocket" ? 500 : kind === "shell" ? 900 : 300, t);
    if (kind === "rocket") f.frequency.exponentialRampToValueAtTime(2500, t + 1.2);
    g.gain.value = kind === "shell" ? 0.5 : kind === "rocket" ? 0.3 : 0.2;
    s.connect(f).connect(g).connect(c.destination); s.start(t);
  }
  /** Bomb leaving the rack: a metallic clunk and click, then a rush of air as it drops away. Heavier bombs sound deeper. */
  private release(kg: number) {
    const c = this.ac(), t = c.currentTime, heavy = Math.min(1, Math.log10(kg + 1) / 4), v = 0.9 + Math.random() * 0.2;
    const o = c.createOscillator(), og = c.createGain();
    o.type = "triangle"; o.frequency.setValueAtTime((190 - 90 * heavy) * v, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.16);
    og.gain.setValueAtTime(0.35, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    o.connect(og).connect(c.destination); o.start(t); o.stop(t + 0.22);
    const k = this.noise(0.05, 0.012), kf = c.createBiquadFilter(), kg2 = c.createGain(); // latch click
    kf.type = "highpass"; kf.frequency.value = 2200; kg2.gain.value = 0.3; k.connect(kf).connect(kg2).connect(c.destination); k.start(t);
    const a = this.noise(0.9, 0.3), af = c.createBiquadFilter(), ag = c.createGain(); // air rush as it falls clear
    af.type = "bandpass"; af.Q.value = 0.8; af.frequency.setValueAtTime(400, t + 0.1); af.frequency.exponentialRampToValueAtTime(1400, t + 0.8);
    ag.gain.setValueAtTime(0, t); ag.gain.linearRampToValueAtTime(0.12, t + 0.2); ag.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
    a.connect(af).connect(ag).connect(c.destination); a.start(t + 0.1);
  }

  /** Continuous jet roar (filtered noise, no buzz); throttle 0..1. on=false fades it out. */
  engine(throttle: number, on = true) {
    if (this.muted && on) return;
    if (!on && !this.eng) return;
    const c = this.ac();
    this.eng ??= this.loop("lowpass", 0.7);
    const { f, g } = this.eng, t = c.currentTime;
    f.frequency.setTargetAtTime(180 + 700 * throttle, t, 0.3);
    g.gain.setTargetAtTime(on ? 0.04 + 0.06 * throttle : 0, t, 0.3);
  }
  /** Falling-bomb whoosh (soft band of air noise): level 0 silences it, pitch in Hz sets the band. */
  whistle(level: number, pitch: number) {
    if (this.muted && level > 0) return;
    if (!level && !this.whi) return;
    const c = this.ac();
    this.tone ??= this.makeTone();
    const f = Math.min(1900, 380 + pitch * 0.55 * (0.55 + 0.7 * level)); // pitch climbs as the bomb closes in (Doppler-like)
    this.tone.o1.frequency.setTargetAtTime(f, c.currentTime, 0.08); this.tone.o2.frequency.setTargetAtTime(f * 1.012, c.currentTime, 0.08);
    this.tone.g.gain.setTargetAtTime(level * 0.07, c.currentTime, level ? 0.08 : 0.03);
    this.whi ??= this.loop("bandpass", 3);
    this.whi.f.frequency.setTargetAtTime(Math.min(900, pitch * 0.5), c.currentTime, 0.1); // half the old tone, capped: no shriek
    this.whi.g.gain.setTargetAtTime(level * 0.25, c.currentTime, 0.1);
  }
}

export const worldPos = (x: number, y: number, z: number, v = new THREE.Vector3()) => v.set(x * WU, y * WU * view.ve, z * WU);
