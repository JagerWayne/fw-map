import * as THREE from "three";

/**
 * Stylised sea: stepped colour bands by distance from land (surf, shallow cyan, mid, deep ultramarine)
 * plus twinkling white wave flecks that drift with the wind. Grid units: 1 = one terrain cell.
 */
export function createSea(seaDist: Uint8Array, cols: number, rows: number) {
  const tex = new THREE.DataTexture(seaDist, cols, rows, THREE.RedFormat, THREE.UnsignedByteType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.flipY = false; tex.needsUpdate = true;
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    tDist: { value: null }, grid: { value: new THREE.Vector2(cols, rows) }, time: { value: 0 }, wind: { value: new THREE.Vector2(1, 0) },
  }]);
  uniforms.tDist.value = tex; // set after merge: merge clones textures
  const mat = new THREE.ShaderMaterial({
    uniforms, fog: true,
    vertexShader: /* glsl */ `
      varying vec3 vW;
      #include <fog_pars_vertex>
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz;
        vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDist; uniform vec2 grid; uniform float time; uniform vec2 wind;
      varying vec3 vW;
      #include <fog_pars_fragment>
      float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      vec3 lin(vec3 c) { return pow(c, vec3(2.2)); } // palette is written in display (sRGB) values
      void main() {
        vec2 uv = vW.xz / grid;
        float d = (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) ? 255.0 : texture2D(tDist, uv).r * 255.0;
        d += (h21(floor(vW.xz * 0.5)) - 0.5) * 1.2; // ragged band edges
        vec3 c = d < 1.6 ? vec3(0.78, 0.96, 0.95) : d < 4.0 ? vec3(0.30, 0.84, 0.90) : d < 9.0 ? vec3(0.17, 0.64, 0.88)
               : d < 22.0 ? vec3(0.13, 0.45, 0.82) : vec3(0.11, 0.33, 0.74);
        vec2 p = vW.xz * 0.45 + wind * time * 0.02;
        vec2 cell = floor(p); float r = h21(cell);
        vec2 f = fract(p) - 0.5;
        if (r > 0.9 && sin(time * 2.2 + r * 60.0) > 0.1 && abs(f.y) < 0.09 && abs(f.x) < 0.32) c = vec3(1.0); // wave fleck
        gl_FragColor = vec4(lin(c), 1.0);
        #include <fog_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), mat);
  return {
    mesh,
    update(dt: number, windMs: [number, number]) { uniforms.time.value += dt; uniforms.wind.value.set(windMs[0], windMs[1]); },
  };
}
