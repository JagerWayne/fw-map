import type * as THREE from "three";
import type { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { BlastInput } from "./sim/blastPhysics.ts";
import type { Shake, Sound } from "./fx.ts";
import type { Terrain } from "./terrain.ts";

export interface Site { id: string; name: string; locality: string; lat: number; lon: number; x: number; z: number; custom?: boolean }

/** What main.ts hands to feature modules (strike panel, flight mode). */
export interface Ctx {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  controls: OrbitControls;
  terrain: Terrain;
  sound: Sound;
  shake: Shake;
  windMs(): [number, number];
  visual(): number;
  /** Detonate at ground coords (m). `focus` labels the impact in the metrics HUD (null = use the selected site). */
  detonateAt(x: number, z: number, inp: BlastInput, focus: Site | null): void;
  selected(): Site | null;
  setVE(ve: number): void;
  toast(msg: string): void;
  /** Ground coords of the live ship nearest (x, z), or null when none are left. */
  nearestShip(x: number, z: number): { x: number; z: number; vx: number; vz: number } | null;
}
