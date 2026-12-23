import type * as THREE from 'three';
import { sceneTime } from '../engine/sceneTime.ts';

const NOISE = `
float h1(float n){ return fract(sin(n * 127.1) * 43758.5453); }
float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p){
  float a = .5, s = 0.;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.; a *= .5; }
  return s;
}
float price(float i){ return .5 + .5 * (vnoise(vec2(i * .21, 3.)) - .5) + .62 * (h1(i) - .5); }
`;

/** Each paints one point on the gun. `q` runs along the barrel and up its side,
 * in metres, `t` is seconds. Colours are linear. */
const PATTERNS: Record<string, string> = {
  woodland: `
    float a = fbm(q * 15.), b = fbm(q * 15. + 31.), c = fbm(q * 19. + 71.);
    color = vec3(.21, .235, .12);
    if (a > .5) color = vec3(.085, .115, .055);
    if (b > .54) color = vec3(.27, .19, .105);
    if (c > .57) color = vec3(.028, .032, .025);
    rough = .86; metal = .04;`,
  weave: `
    vec2 u = q * 135., c = floor(u);
    float over = mod(c.x + c.y * 2., 4.) < 2. ? 1. : 0., f = over > .5 ? fract(u.x) : fract(u.y);
    color = vec3(.021, .024, .029) + mix(.022, .075, over) * sin(f * 3.1416);
    rough = .34; metal = .32;`,
  tiger: `
    float s = sin(q.x * 62. + fbm(q * vec2(9., 24.)) * 8. + q.y * 26.);
    color = mix(vec3(.62, .04, .03), vec3(.012, .01, .012), smoothstep(.05, .3, s));
    color = mix(color, vec3(.95, .3, .06), smoothstep(-.6, -1., s) * .5);
    rough = .38; metal = .3;`,
  lava: `
    vec2 u = q * 21.;
    u += .5 * vec2(fbm(u * .6 + t * .14), fbm(u * .6 - t * .11));
    vec2 g = floor(u), f = fract(u);
    float near = 8., next = 8.;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 o = vec2(x, y), r = o + vec2(h2(g + o), h2(g + o + 41.)) - f;
      float d = dot(r, r);
      if (d < near) { next = near; near = d; } else if (d < next) next = d;
    }
    float crack = 1. - smoothstep(.02, .2, sqrt(next) - sqrt(near)), heat = .62 + .38 * sin(t * 1.6 + fbm(u * .4) * 10.);
    color = mix(vec3(.03, .02, .02) + .03 * h2(g), vec3(.8, .16, .02), crack);
    glow = (vec3(1.5, .3, .03) * crack + vec3(1.1, .75, .2) * pow(crack, 5.)) * heat;
    rough = .82; metal = .05;`,
  plasma: `
    float a = fbm(q * 13. + vec2(t * .55, -t * .2)), b = fbm(q * 20. - vec2(t * .8, 0.) + a * 2.2);
    float arc = pow(1. - abs(2. * b - 1.), 10.);
    color = mix(vec3(.012, .035, .12), vec3(.03, .26, .5), a);
    glow = vec3(.05, .34, .72) * a * a + vec3(.55, 1.4, 1.8) * arc;
    rough = .3; metal = .2;`,
  galaxy: `
    vec2 u = q * 8.;
    float cloud = fbm(u + t * .05), m = fbm(u * 1.8 - t * .035 + cloud * 2.4);
    color = mix(vec3(.012, .008, .05), vec3(.3, .06, .46), smoothstep(.3, .78, cloud));
    color = mix(color, vec3(.03, .28, .62), smoothstep(.46, .78, m) * .8);
    vec2 s = q * 88., c = floor(s);
    float r = h2(c);
    vec2 o = fract(s) - .5 - (vec2(h2(c + 3.), h2(c + 7.)) - .5) * .6;
    float star = step(.84, r) * smoothstep(.17, .0, length(o)) * (.5 + .5 * sin(t * 3. + r * 60.));
    glow = color * .6 + vec3(1.5, 1.4, 1.7) * star;
    rough = .22; metal = .25;`,
  glitch: `
    float k = floor(t * 8.), row = floor(q.y * 64.);
    float slip = (h2(vec2(row, k)) - .5) * step(.7, h2(vec2(row * 1.7, k + 9.))) * .14;
    vec2 u = q + vec2(slip, 0.);
    color = mix(vec3(.018, .02, .034), vec3(.055, .06, .095), h2(floor(u * vec2(36., 58.)) + floor(k * .25)));
    float cyan = step(.88, h2(floor(u * vec2(26., 50.)) + k * .13)), pink = step(.9, h2(floor((u + .012) * vec2(26., 50.)) + k * .17 + 5.));
    glow = vec3(0., .95, 1.1) * cyan + vec3(1.2, .03, .55) * pink + .025 * step(.5, fract(q.y * 150.));
    rough = .4; metal = .2;`,
  gold: `
    float w = fbm(q * 7. + vec2(t * .2, -t * .12)), band = sin(q.x * 15. + q.y * 24. + w * 10. - t * 1.05);
    color = mix(vec3(.5, .22, .015), vec3(1., .66, .13), .5 + .5 * band);
    glow = vec3(1., .66, .2) * pow(.5 + .5 * band, 7.) * .6 + vec3(.09, .045, .005);
    rough = .17; metal = .5;`,
  holo: `
    float hue = q.x * 2.6 + q.y * 5. + dot(n, vec3(.34, .5, .22)) + t * .13;
    vec3 rainbow = .5 + .5 * cos(6.2832 * (hue + vec3(0., .33, .67)));
    color = mix(vec3(.3), rainbow, .75) * .5;
    float scan = .72 + .28 * sin(q.y * 380. + t * 6.), sweep = smoothstep(.94, 1., fract(q.x * .8 - t * .3));
    glow = rainbow * rainbow * .55 * scan + vec3(.7, .9, 1.) * sweep * .6;
    rough = .18; metal = .3;`,
  chart: `
    float s = (q.x + t * .03) / .021, i = floor(s), fx = abs(fract(s) - .5), v = fract(q.y / .066 + .62);
    float open = price(i), shut = price(i + 1.), top = max(open, shut) + .05, low = min(open, shut) - .05;
    float body = step(fx, .36) * step(low, v) * step(v, top);
    float wick = step(fx, .07) * step(low - .05 - .16 * h1(i + 50.), v) * step(v, top + .05 + .16 * h1(i + 9.));
    vec3 tint = shut >= open ? vec3(.04, .85, .4) : vec3(1., .07, .1);
    float grid = max(step(.95, fract(v * 4.)), step(.97, fract(s / 6.)));
    color = vec3(.014, .02, .032) + .03 * grid;
    glow = tint * max(body, wick * .8) + vec3(.012, .02, .03) * grid;
    rough = .42; metal = .15;`,
};

/** Paint a gun. The same shader covers the detailed first-person model and the
 * merged one other players carry; there, `coat` marks which parts take paint. */
export function applySkin(material: THREE.MeshStandardMaterial, id: string | undefined, masked = false): void {
  const pattern = id && PATTERNS[id];
  if (!pattern) return;
  material.customProgramCacheKey = () => `skin-${id}-${masked}`;
  material.onBeforeCompile = shader => {
    shader.uniforms.skinTime = sceneTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        ${masked ? 'attribute float coat;' : ''}
        varying float vCoat; varying vec3 vGun; varying vec3 vFace;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vCoat = ${masked ? 'coat' : '1.'}; vGun = position; vFace = normal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float skinTime; varying float vCoat; varying vec3 vGun; varying vec3 vFace;
        ${NOISE}
        void paint(vec2 q, vec3 n, float t, out vec3 color, out vec3 glow, inout float rough, inout float metal) {
          glow = vec3(0.);
          ${pattern}
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 face = normalize(vFace), skinColor, skinGlow;
        float skinRough = .5, skinMetal = .2;
        vec2 spot = abs(face.y) > .7 ? vGun.zx : abs(face.z) > .7 ? vGun.xy : vGun.zy;
        paint(spot, face, skinTime, skinColor, skinGlow, skinRough, skinMetal);
        // Keep the gun's own light and dark parts, so its shape still reads.
        float relief = mix(.3, 1.2, smoothstep(0., .22, dot(vColor.rgb, vec3(.3, .55, .15))));
        diffuseColor.rgb = mix(diffuseColor.rgb, skinColor * relief, vCoat);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, skinRough, vCoat);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, skinMetal, vCoat);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += skinGlow * vCoat * relief;');
  };
}

export const PAINTED = Object.keys(PATTERNS);
