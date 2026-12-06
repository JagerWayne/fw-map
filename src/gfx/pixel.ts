import * as THREE from "three";

const KEY = "fw-map.px";
const TOUCH = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;

/** Shared 3-band toon ramp: faces read as flat colour blocks, like the pixel-art reference. */
const RAMP = (() => {
  const t = new THREE.DataTexture(new Uint8Array([90, 170, 255]), 3, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true;
  return t;
})();
export const toon = (color: THREE.ColorRepresentation = 0xffffff, extra: THREE.MeshToonMaterialParameters = {}) =>
  new THREE.MeshToonMaterial({ color, gradientMap: RAMP, ...extra });

/** Vertical sky gradient used as the scene background (screen space). */
export function skyTexture() {
  const c = document.createElement("canvas"); c.width = 2; c.height = 256;
  const g = c.getContext("2d")!, gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, "#4f8fe0"); gr.addColorStop(0.55, "#9cc8f0"); gr.addColorStop(1, "#d8ecf7");
  g.fillStyle = gr; g.fillRect(0, 0, 2, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
export const HAZE = new THREE.Color(0xd8ecf7);

/**
 * Renders the scene into a low-resolution target and upscales it with hard pixel edges, adding
 * dark outlines at depth breaks and a dithered colour posterize. `overlay` draws things that must
 * stay crisp and tappable (beacons) at full resolution on top.
 */
export class PixelPass {
  px = +(localStorage.getItem(KEY) ?? (TOUCH ? 2 : 3));
  readonly overlay = new THREE.Scene();
  private rt: THREE.WebGLRenderTarget;
  private quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private qScene = new THREE.Scene();
  private qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private w = 1; private h = 1;

  constructor(private renderer: THREE.WebGLRenderer) {
    this.rt = new THREE.WebGLRenderTarget(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: new THREE.DepthTexture(1, 1) });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { tColor: { value: this.rt.texture }, tDepth: { value: this.rt.depthTexture }, res: { value: new THREE.Vector2(1, 1) }, near: { value: 0.5 }, far: { value: 6000 } },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tColor; uniform sampler2D tDepth; uniform vec2 res; uniform float near; uniform float far;
        varying vec2 vUv;
        float lin(float d) { float z = d * 2.0 - 1.0; return 2.0 * near * far / (far + near - z * (far - near)); }
        float bayer(vec2 p) { // 4x4 ordered dither, 0..1
          int x = int(mod(p.x, 4.0)), y = int(mod(p.y, 4.0)), i = x + y * 4;
          float m[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
          return m[i] / 16.0;
        }
        void main() {
          vec2 px = 1.0 / res;
          vec4 c = texture2D(tColor, vUv);
          float d = lin(texture2D(tDepth, vUv).r);
          float n = max(max(lin(texture2D(tDepth, vUv + vec2(px.x, 0.)).r), lin(texture2D(tDepth, vUv - vec2(px.x, 0.)).r)),
                        max(lin(texture2D(tDepth, vUv + vec2(0., px.y)).r), lin(texture2D(tDepth, vUv - vec2(0., px.y)).r)));
          gl_FragColor = vec4(c.rgb, 1.0);
          #include <colorspace_fragment>
          vec3 col = gl_FragColor.rgb;
          float L = 9.0; // levels per channel after conversion to display space
          col = floor(col * L + 0.25 + bayer(floor(vUv * res)) * 0.5) / L;
          if ((n - d) / d > 0.07 && d < far * 0.9) col *= 0.32; // outline the nearer side of a depth break
          gl_FragColor = vec4(col, 1.0);
        }`,
    }));
    this.qScene.add(this.quad);
  }

  get height() { return this.h; }
  setPx(px: number) { this.px = px; localStorage.setItem(KEY, String(px)); this.setSize(innerWidth, innerHeight); }
  setSize(cssW: number, cssH: number) {
    this.w = Math.max(1, Math.round(cssW / this.px)); this.h = Math.max(1, Math.round(cssH / this.px));
    this.rt.setSize(this.w, this.h);
    this.quad.material.uniforms.res.value.set(this.w, this.h);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    const r = this.renderer, u = this.quad.material.uniforms;
    u.near.value = camera.near; u.far.value = camera.far;
    r.setRenderTarget(this.rt); r.render(scene, camera);
    r.setRenderTarget(null); r.render(this.qScene, this.qCam);
    if (this.overlay.children.length) { r.autoClear = false; r.clearDepth(); r.render(this.overlay, camera); r.autoClear = true; }
  }
}
