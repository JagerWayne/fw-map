import * as THREE from "three";
import type { Ctx } from "../ctx.ts";
import { Input } from "../input.ts";
import type { Projectiles } from "../projectiles.ts";
import { ROCKET_LAUNCH_MS, simulate, weaponById } from "../sim/weapons.ts";
import { CELL, COLS, LAT1, LON0, ROWS, toXZ, view, WU } from "../terrain.ts";
import { Aircraft, STALL_MS, WINGTIP } from "./aircraft.ts";
import { FlightHud } from "./hud.ts";
import { buildMinimap } from "./cockpit.ts";

const LOADOUT: [string, number][] = [["mk82", 12], ["mk81", 12], ["sdb", 8], ["mk83", 4], ["mk84", 2], ["hydra70", 38], ["hellfire", 4], ["maverick", 2], ["grandslam", 1], ["moab", 1], ["b61", 1]];
const MODEL_SCALE = 3; // aircraft model is drawn 3x so it reads from the chase camera
const CAMS = ["CHASE", "COCKPIT", "OVERHEAD", "WEAPON"];
const NORTH = new THREE.Vector3(0, 0, -1);
const PAD = 15000; // soft area limit around the map, m
const AXIS_X = new THREE.Vector3(1, 0, 0), AXIS_Y = new THREE.Vector3(0, 1, 0);

/** Flight mode: aircraft, cameras, weapon release, crash/respawn. Active only between enter() and exit(). */
export function createFlight(ctx: Ctx, projectiles: Projectiles) {
  const ac = new Aircraft();
  ac.model.scale.setScalar(WU * MODEL_SCALE); ac.model.visible = false;
  ctx.scene.add(ac.model);
  const input = new Input(), hud = new FlightHud(), help = input.buildHelp();
  const touch = input.buildTouch();
  document.body.append(help, touch);
  const TOUCH = matchMedia("(pointer: coarse)").matches;
  let onExit = () => {};
  const MAP_STEP = 3, minimap = buildMinimap(ctx.terrain.land, COLS, ROWS, MAP_STEP);
  // white wingtip vapour trails (pixel-art reference): a ring buffer of tip positions per wing
  const TRAIL_N = 90, trails = [-1, 1].map(() => {
    const pos = new Float32Array(TRAIL_N * 3), g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setDrawRange(0, 0);
    const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, fog: false }));
    line.frustumCulled = false; line.visible = false; ctx.scene.add(line);
    return { pos, line, n: 0 };
  });
  let trailT = 0;
  const tip = new THREE.Vector3();
  function updateTrails(dt: number) {
    const on = active && !crashed && camMode !== 1;
    for (const t of trails) t.line.visible = on && t.n > 1;
    if (!on) { for (const t of trails) t.n = 0; return; }
    if ((trailT -= dt) > 0) return;
    trailT = 0.035;
    trails.forEach((t, s) => {
      tip.set(WINGTIP.x * (s ? 1 : -1), WINGTIP.y, WINGTIP.z).multiplyScalar(MODEL_SCALE).applyQuaternion(ac.q).add(ac.pos).multiplyScalar(WU);
      if (t.n === TRAIL_N) t.pos.copyWithin(0, 3); else t.n++;
      t.pos.set([tip.x, tip.y, tip.z], (t.n - 1) * 3);
      t.line.geometry.setDrawRange(0, t.n); t.line.geometry.getAttribute("position").needsUpdate = true;
    });
  }

  let active = false, paused = false, crashed = false, crashT = 0, camMode = 0, wi = 0, cooldown = 0, side = 1, frame = 0, warnT = 0;
  let ammo: Record<string, number> = Object.fromEntries(LOADOUT);
  let saved = { pos: new THREE.Vector3(), target: new THREE.Vector3() };
  let pipper: { x: number; y: number } | null = null, eta: number | null = null;
  const hf = (x: number, z: number) => ctx.terrain.heightAt(x, z);
  const camPos = new THREE.Vector3(), tmp = new THREE.Vector3(), lookAt = new THREE.Vector3();

  // free look: drag the open screen to orbit the camera around the aircraft, pinch to zoom, double-tap to recentre
  const look = { yaw: 0, pitch: 0, zoom: 1, idle: 0 };
  const ptrs = new Map<number, { x: number; y: number }>();
  let pinch0 = 0, zoom0 = 1, lastTap = 0;
  const canvas = ctx.renderer.domElement;
  const spread = () => { const [a, b] = [...ptrs.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  canvas.addEventListener("pointerdown", (e) => {
    if (!active) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); canvas.setPointerCapture(e.pointerId);
    if (ptrs.size === 2) { pinch0 = spread(); zoom0 = look.zoom; }
    const now = performance.now();
    if (ptrs.size === 1 && now - lastTap < 300) { look.yaw = look.pitch = 0; look.zoom = 1; }
    lastTap = now;
  });
  canvas.addEventListener("pointermove", (e) => {
    const p = ptrs.get(e.pointerId);
    if (!active || !p) return;
    if (ptrs.size === 1) {
      look.yaw -= (e.clientX - p.x) * 0.006;
      look.pitch = THREE.MathUtils.clamp(look.pitch + (e.clientY - p.y) * 0.006, -1.2, 1.2);
      look.idle = 0;
    }
    p.x = e.clientX; p.y = e.clientY;
    if (ptrs.size === 2 && pinch0 > 0) look.zoom = THREE.MathUtils.clamp((zoom0 * pinch0) / spread(), 0.4, 3);
  });
  for (const ev of ["pointerup", "pointercancel"] as const) canvas.addEventListener(ev, (e) => ptrs.delete(e.pointerId));
  const rotQ = new THREE.Quaternion(), rotQ2 = new THREE.Quaternion();

  function respawn() {
    const [x, z] = toXZ(14.25, 35.83);
    ac.reset(new THREE.Vector3(x, 1200, z), 55, 150);
    ammo = Object.fromEntries(LOADOUT);
    crashed = false; ac.model.visible = camMode !== 1;
    camPos.copy(ac.pos).multiplyScalar(WU);
  }

  function enter() {
    if (active) return;
    active = true; paused = false;
    saved = { pos: ctx.camera.position.clone(), target: ctx.controls.target.clone() };
    ctx.controls.enabled = false;
    ctx.setVE(1);
    ctx.camera.near = 0.15; ctx.camera.updateProjectionMatrix();
    input.enabled = true; hud.show(true); touch.hidden = !TOUCH;
    document.body.classList.add("flying");
    look.yaw = look.pitch = 0; look.zoom = 1;
    respawn();
    ctx.toast(TOUCH ? "Left stick steers · FIRE drops · ? for help" : "W/S pitch · A/D roll · Space fire · H for all controls");
  }

  function exit() {
    if (!active) return;
    ctx.sound.engine(0, false);
    active = false; input.enabled = false; help.hidden = true; hud.show(false); touch.hidden = true;
    for (const t of trails) { t.n = 0; t.line.visible = false; }
    ctx.setVE(2);
    ctx.controls.enabled = true;
    ctx.camera.near = 0.5; ctx.camera.up.set(0, 1, 0); ctx.camera.updateProjectionMatrix();
    ctx.camera.position.copy(saved.pos); ctx.controls.target.copy(saved.target); ctx.controls.update();
    ac.model.visible = false;
    document.body.classList.remove("flying");
    onExit();
  }
  document.getElementById("fly-exit")!.onclick = () => exit();

  function crash() {
    crashed = true; crashT = 3.5; ac.model.visible = false;
    const x = ac.pos.x, z = ac.pos.z;
    ctx.detonateAt(x, z, { neqKg: 200, explosive: "tnt", burstHeightM: 0 },
      { id: "crash", name: "Aircraft crash", locality: "", lat: LAT1 - z / 110_950, lon: LON0 + x / 90_100, x, z });
    ctx.toast("Crashed. Respawning…");
  }

  function release() {
    const [id] = LOADOUT[wi], w = weaponById(id);
    if (ammo[id] <= 0) return ctx.toast(`${w.label}: out of stores`);
    const f = ac.forward, u = ac.up, r = ac.right;
    side = -side;
    if (w.kind === "bomb") {
      const p = ac.pos.clone().addScaledVector(u, -3).addScaledVector(r, side * 1.2);
      projectiles.launch(w, { x: p.x, y: p.y, z: p.z, vx: f.x * ac.speed, vy: f.y * ac.speed, vz: f.z * ac.speed });
    } else {
      const p = ac.pos.clone().addScaledVector(f, 3).addScaledVector(r, side * 2.5).addScaledVector(u, -0.8), v = ac.speed + ROCKET_LAUNCH_MS;
      projectiles.launch(w, { x: p.x, y: p.y, z: p.z, vx: f.x * v, vy: f.y * v, vz: f.z * v });
    }
    ammo[id]--;
    cooldown = w.kind === "bomb" ? 0.22 : 0.1;
  }

  /** Easy-mode helpers layered on the pilot's demands. */
  function assist(cmd: { pitch: number; roll: number; throttleRate: number }) {
    const roll = ac.rollDeg, agl = ac.pos.y - hf(ac.pos.x, ac.pos.z), C = THREE.MathUtils.clamp;
    // auto-level fades out smoothly as the stick moves (full help at centre, none past 30%), so there is no snap
    const hr = C(1 - Math.abs(cmd.roll) / 0.3, 0, 1), hp = C(1 - Math.abs(cmd.pitch) / 0.3, 0, 1) * C((35 - Math.abs(roll)) / 15, 0, 1);
    cmd.roll += (C(-roll / 25, -0.7, 0.7) - cmd.roll) * hr; // wings level
    if (Math.abs(roll) > 65 && Math.sign(cmd.roll) === Math.sign(roll)) cmd.roll = 0; // bank limit
    cmd.pitch += (C(-ac.pitchDeg / 15, -0.5, 0.5) - cmd.pitch) * hp; // back to the horizon
    if (ac.speed < STALL_MS + 18) cmd.throttleRate = 1;
    if (agl < 120 && ac.forward.y < 0) cmd.pitch = Math.max(cmd.pitch, 0.8); // ground avoidance (ignores stick)
  }

  function updateCamera(dt: number) {
    const f = ac.forward, u = ac.up, k = 1 - Math.exp(-9 * dt);
    ac.model.visible = !crashed && camMode !== 1;
    ac.model.position.copy(ac.pos).multiplyScalar(WU); ac.model.quaternion.copy(ac.q);
    if (camMode === 1 && !crashed) { // cockpit: camera sits in the nose, aligned with the aircraft
      ctx.camera.position.copy(ac.pos).addScaledVector(f, 9).addScaledVector(u, 1.8).multiplyScalar(WU);
      ctx.camera.quaternion.copy(ac.q).multiply(rotQ.setFromAxisAngle(AXIS_Y, look.yaw)).multiply(rotQ2.setFromAxisAngle(AXIS_X, -look.pitch));
      return;
    }
    const lead = camMode === 3 ? projectiles.lead : undefined;
    if (lead) {
      projectiles.worldPos(lead, lookAt);
      tmp.set(lead.s.vx, lead.s.vy, lead.s.vz).normalize();
      camPos.lerp(tmp.multiplyScalar(-120 * WU).add(lookAt).add(new THREE.Vector3(0, 30 * WU, 0)), k);
    } else if (camMode === 2 && !crashed) { // overhead: look straight down on the jet, north up
      camPos.lerp(tmp.copy(ac.pos).add(new THREE.Vector3(0, 700 * look.zoom, 0)).multiplyScalar(WU), k);
      lookAt.copy(ac.pos).multiplyScalar(WU);
      ctx.camera.up.lerp(NORTH, 1 - Math.exp(-4 * dt)).normalize();
    } else if (!crashed) {
      const off = tmp.copy(f).multiplyScalar(-130).addScaledVector(u, 35).multiplyScalar(look.zoom)
        .applyAxisAngle(ac.right, look.pitch).applyAxisAngle(u, look.yaw);
      camPos.lerp(off.add(ac.pos).multiplyScalar(WU), k);
      const ahead = 120 * Math.max(0, Math.cos(look.yaw)) * Math.max(0, Math.cos(look.pitch)); // looking around: aim at the aircraft
      lookAt.copy(ac.pos).addScaledVector(f, ahead).multiplyScalar(WU);
      ctx.camera.up.lerp(u, 1 - Math.exp(-4 * dt)).normalize(); // frame-rate independent horizon follow
    }
    ctx.camera.position.copy(camPos);
    ctx.camera.lookAt(lookAt);
  }

  function updatePipper() {
    const w = weaponById(LOADOUT[wi][0]), f = ac.forward;
    const start = w.kind === "bomb" ? ac.pos : ac.pos.clone().addScaledVector(f, 3), v = ac.speed + (w.kind === "bomb" ? 0 : ROCKET_LAUNCH_MS);
    const hit = simulate(w, { x: start.x, y: start.y, z: start.z, vx: f.x * v, vy: f.y * v, vz: f.z * v }, hf, { dt: 0.2, tMax: 120 });
    pipper = null; eta = null;
    if (!hit) return;
    const p = tmp.set(hit.x * WU, hit.y * WU * view.ve, hit.z * WU).project(ctx.camera);
    if (p.z < 1) { pipper = { x: (p.x * 0.5 + 0.5) * innerWidth, y: (-p.y * 0.5 + 0.5) * innerHeight }; eta = hit.t; }
  }

  return {
    get active() { return active; },
    get assist() { return input.assist; },
    toggleAssist() { input.toggleAssist(); },
    showHelp() { help.hidden = false; },
    set onExit(f: () => void) { onExit = f; },
    get paused() { return paused; },
    enter, exit,
    update(dt: number) {
      const cmd = input.read(dt); // also feeds gamepad button edges
      if (input.pressed("exit")) { if (!help.hidden) help.hidden = true; else return exit(); }
      if (input.pressed("help")) help.hidden = !help.hidden;
      if (input.pressed("pause")) paused = !paused;
      if (input.pressed("camera")) camMode = (camMode + 1) % CAMS.length;
      if (input.pressed("nextWeapon")) wi = (wi + 1) % LOADOUT.length;
      if (input.pressed("prevWeapon")) wi = (wi + LOADOUT.length - 1) % LOADOUT.length;
      if (input.pressed("reset")) respawn();
      const fireEdge = input.pressed("fire");

      if (!paused) {
        if (crashed) { crashT -= dt; if (crashT <= 0) respawn(); }
        else {
          if (input.assist) assist(cmd);
          ac.update(dt, cmd);
          ac.pos.x = THREE.MathUtils.clamp(ac.pos.x, -PAD, COLS * CELL + PAD); ac.pos.z = THREE.MathUtils.clamp(ac.pos.z, -PAD, ROWS * CELL + PAD);
          if (ac.pos.y <= hf(ac.pos.x, ac.pos.z) + 4 || ac.pos.y <= 3) crash();
          cooldown -= dt;
          if ((fireEdge || (input.isHeld("fire") && weaponById(LOADOUT[wi][0]).kind === "rocket")) && cooldown <= 0) release();
        }
      }
      ctx.sound.engine(ac.throttle, !paused && !crashed);
      if (!paused && !crashed && (ac.stalled || (ac.pos.y - hf(ac.pos.x, ac.pos.z) < 150 && ac.forward.y < -0.05)) && (warnT -= dt) <= 0) { ctx.sound.tick(true); warnT = 0.5; }
      updateTrails(paused ? 0 : dt);
      if (!ptrs.size && (look.idle += dt) > 1.5) { const e = Math.exp(-2 * dt); look.yaw *= e; look.pitch *= e; } // drift back behind the tail
      updateCamera(dt);
      if (frame++ % 2 === 0 && !crashed) updatePipper();
      const [wid] = LOADOUT[wi], gh = hf(ac.pos.x, ac.pos.z);
      const outside = ac.pos.x < 0 || ac.pos.z < 0 || ac.pos.x > COLS * CELL || ac.pos.z > ROWS * CELL;
      hud.draw({
        speedKmh: ac.speed * 3.6, altAsl: ac.pos.y, agl: ac.pos.y - gh, headingDeg: ac.headingDeg, pitchDeg: ac.pitchDeg, rollDeg: ac.rollDeg,
        throttle: ac.throttle, stall: ac.stalled && !crashed, weapon: weaponById(wid).label, ammo: ammo[wid], cam: CAMS[camMode],
        paused, mouse: input.mouseOn, minimap: { canvas: minimap, u: ac.pos.x / (COLS * CELL), v: ac.pos.z / (ROWS * CELL) }, assist: input.assist, compact: TOUCH, pipper: crashed ? null : pipper, etaS: eta, fovDeg: ctx.camera.fov,
        warn: crashed ? "CRASHED" : ac.pos.y - gh < 150 && ac.forward.y < -0.05 ? "PULL UP" : outside ? "LEAVING AREA" : "",
      });
    },
  };
}
