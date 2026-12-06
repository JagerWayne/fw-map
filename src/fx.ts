import * as THREE from "three";
import { VE, WU } from "./terrain.ts";

/** Expanding shock shell + fireball + flash light + rising smoke puffs, all in world units. */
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
  private N = 400;
  private pp: Float32Array; private pv: Float32Array; private ps: Float32Array; private pa: Float32Array; private ph: Float32Array;
  private uScale = { value: 800 };
  private t = -1;
  private o = new THREE.Vector3();
  private rMax = 1; private fire = 1; private arrival: [number, number][] = [];
  private wind = new THREE.Vector3();

  constructor() {
    this.pp = new Float32Array(this.N * 3); this.pv = new Float32Array(this.N * 3);
    this.ps = new Float32Array(this.N); this.pa = new Float32Array(this.N); this.ph = new Float32Array(this.N);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pp, 3));
    g.setAttribute("aSize", new THREE.BufferAttribute(this.ps, 1));
    g.setAttribute("aAlpha", new THREE.BufferAttribute(this.pa, 1));
    g.setAttribute("aHeat", new THREE.BufferAttribute(this.ph, 1));
    this.smoke = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uScale: this.uScale },
      vertexShader: `attribute float aSize; attribute float aAlpha; attribute float aHeat; uniform float uScale;
        varying float vA; varying float vH;
        void main(){ vA=aAlpha; vH=aHeat; vec4 mv=modelViewMatrix*vec4(position,1.); gl_PointSize=aSize*uScale/-mv.z; gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `varying float vA; varying float vH;
        void main(){ float d=length(gl_PointCoord-.5); float a=smoothstep(.5,.1,d)*vA; if(a<.01) discard;
          gl_FragColor=vec4(mix(vec3(.22),vec3(1.,.55,.15),vH),a); }`,
    }));
    this.smoke.frustumCulled = false;
    this.group.add(this.shell, this.ball, this.light, this.smoke);
    this.group.visible = false;
  }

  setViewport(h: number, fovDeg: number) { this.uScale.value = h / (2 * Math.tan((fovDeg * Math.PI) / 360)); }

  /**
   * originWorld: ground point. arrival: [radiusM, seconds] samples for the shock front. visual: exaggeration multiplier.
   * windMs: wind velocity (m/s) for smoke drift.
   */
  start(originWorld: THREE.Vector3, arrival: [number, number][], fireballM: number, visual: number, windMs: [number, number]) {
    this.o.copy(originWorld); this.group.position.copy(originWorld);
    this.arrival = arrival; this.rMax = arrival[arrival.length - 1][0] * WU;
    this.fire = Math.max(fireballM * WU * visual, 1.2);
    this.wind.set(windMs[0] * WU * 4, 0, windMs[1] * WU * 4); // drift sped up for readability
    for (let i = 0; i < this.N; i++) {
      const a = Math.random() * 6.283, r = Math.random() * this.fire * 0.6;
      this.pp.set([Math.cos(a) * r, Math.random() * this.fire, Math.sin(a) * r], i * 3);
      this.pv.set([Math.cos(a) * 0.4, 1.5 + Math.random() * 3.5, Math.sin(a) * 0.4], i * 3);
      this.ps[i] = this.fire * (0.5 + Math.random() * 0.8); this.pa[i] = 0.9; this.ph[i] = 1;
    }
    this.t = 0; this.group.visible = true;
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
    const t = this.t, tEnd = this.arrival[this.arrival.length - 1][1];
    const r = this.radiusAt(t) * WU;
    this.shell.scale.set(r, r * 0.6, r);
    (this.shell.material as THREE.MeshBasicMaterial).opacity = t > tEnd ? 0 : 0.18 * (1 - r / (this.rMax * 1.05));
    const fb = Math.min(1, t / 0.6), fade = Math.max(0, 1 - t / 5);
    this.ball.scale.setScalar(this.fire * (0.3 + 0.7 * fb) * (1 + 0.2 * t));
    (this.ball.material as THREE.MeshBasicMaterial).opacity = 0.9 * fade;
    this.light.position.y = this.fire; this.light.distance = this.fire * 30;
    this.light.intensity = 4000 * this.fire * this.fire * Math.exp(-t * 3);
    for (let i = 0; i < this.N; i++) {
      const k = i * 3;
      this.pp[k] += (this.pv[k] + this.wind.x) * dt; this.pp[k + 1] += this.pv[k + 1] * dt * (1 + this.fire * 0.15); this.pp[k + 2] += (this.pv[k + 2] + this.wind.z) * dt;
      this.ps[i] *= 1 + 0.25 * dt; this.ph[i] = Math.max(0, this.ph[i] - dt * 0.5); this.pa[i] = Math.max(0, 0.9 - t / 28);
    }
    const g = this.smoke.geometry;
    for (const n of ["position", "aSize", "aAlpha", "aHeat"]) g.getAttribute(n).needsUpdate = true;
    if (t > 30) this.clear();
  }

  clear() { this.t = -1; this.group.visible = false; this.light.intensity = 0; }
  get running() { return this.t >= 0; }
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
  }
}

export class Sound {
  private ctx?: AudioContext;
  private ac() { return (this.ctx ??= new AudioContext()); }
  tick(high = false) {
    const c = this.ac(), o = c.createOscillator(), g = c.createGain();
    o.frequency.value = high ? 1320 : 880; g.gain.setValueAtTime(0.15, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.09);
    o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + 0.1);
  }
  boom(power: number, delayS: number) {
    const c = this.ac(), len = c.sampleRate * 4, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (c.sampleRate * 0.9));
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    f.type = "lowpass"; f.frequency.value = 250 + 600 * power; g.gain.value = 0.25 + 0.75 * power;
    s.buffer = buf; s.connect(f).connect(g).connect(c.destination); s.start(c.currentTime + delayS);
  }
}

export const worldPos = (x: number, y: number, z: number, v = new THREE.Vector3()) => v.set(x * WU, y * WU * VE, z * WU);
