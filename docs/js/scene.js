// Escena 3D de la boya AGL: mar irregular (32 olas de Gerstner muestreadas de dos
// espectros JONSWAP —mar de fondo con la Hs, Tp y dirección medidas y mar de viento
// estimado—), rizado con la pendiente de Cox–Munk, cielo fotográfico (HDRI de
// Poly Haven, CC0) elegido según nubosidad y hora solar real, y la boya con su fondeo.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { makePerson, buildShip, buildBalsa, buildLiferaft, buildCayuco } from "./avatars.js";

const G = 9.81;
const N_SWELL = 16, N_SEA = 16, N_WAVES = N_SWELL + N_SEA;
const DEG = Math.PI / 180;
const RIPPLE_VAR = 0.02; // varianza de pendiente de tex/ripples.png (scripts/build_assets.py)
export const BUOY_LAT = 43.9001;
export const BUOY_LON = -3.7648;

// ---------- utilidades físicas ----------

// Vector horizontal (x = este, z = sur) hacia el que se propaga algo que
// "viene de" la dirección meteorológica/oceanográfica dada en grados.
function towardVector(fromDeg) {
  const t = fromDeg * DEG;
  return new THREE.Vector2(-Math.sin(t), Math.cos(t));
}

// Posición solar aproximada (NOAA simplificado). Devuelve elevación y acimut (rad).
export function sunPosition(date, lat = BUOY_LAT, lon = BUOY_LON) {
  const rad = DEG;
  const jd = date.getTime() / 86400000 + 2440587.5;
  const n = jd - 2451545.0;
  const L = (280.46 + 0.9856474 * n) % 360;
  const g = ((357.528 + 0.9856003 * n) % 360) * rad;
  const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const eps = (23.439 - 0.0000004 * n) * rad;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const gmst = (18.697374558 + 24.06570982441908 * n) % 24;
  const lst = (gmst * 15 + lon) * rad;
  const ha = lst - ra;
  const phi = lat * rad;
  const el = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(phi) - Math.sin(phi) * Math.cos(ha));
  return { elevation: el, azimuth: (az + 2 * Math.PI) % (2 * Math.PI) };
}

// ---------- espectro del oleaje ----------

// generador pseudoaleatorio con semilla: el muestreo del espectro es siempre el mismo
function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(439001);

// n frecuencias entre lo·fp y hi·fp, estratificadas en log f con un desplazamiento
// aleatorio (así no se repite el patrón), cada una con una desviación direccional
// normal tipificada fija.
function makeBand(n, lo, hi) {
  const dl = Math.log(hi / lo) / n;
  return Array.from({ length: n }, (_, i) => {
    const r = lo * Math.exp((i + 0.15 + 0.7 * rnd()) * dl);
    const g = Math.sqrt(-2 * Math.log(1 - 0.999 * rnd())) * Math.cos(2 * Math.PI * rnd());
    return { r, dl, g: Math.max(-2.2, Math.min(2.2, g)) };
  });
}
// forma JONSWAP en función de r = f/fp
function jonswap(r, gamma) {
  const s = r < 1 ? 0.07 : 0.09;
  return r ** -5 * Math.exp(-1.25 * r ** -4) * gamma ** Math.exp(-((r - 1) ** 2) / (2 * s * s));
}
function bandWeights(band, gamma) {
  const w = band.map((c) => jonswap(c.r, gamma) * c.r * c.dl); // S(f)·Δf, con Δf = f·Δ(ln f)
  const sum = w.reduce((a, b) => a + b, 0);
  return w.map((x) => x / sum);
}
const SWELL = makeBand(N_SWELL, 0.8, 1.9), W_SWELL = bandWeights(SWELL, 5);  // mar de fondo: espectro estrecho
const SEA = makeBand(N_SEA, 0.75, 3.0), W_SEA = bandWeights(SEA, 3.3);       // mar de viento: JONSWAP estándar

// 32 componentes: 16 de mar de fondo (Tp y dirección medidos, dispersión ±12°) y
// 16 de mar de viento (Pierson–Moskowitz con el viento medido: Hs = 0.0214·U²,
// Tp = 0.73·U; dispersión ±24° que se abre en las frecuencias altas). La energía
// total respeta la Hs medida: Hs = 4·sqrt(Σ a²/2). Las frecuencias próximas
// producen grupos de olas y, de vez en cuando, olas mucho mayores que la Hs.
function buildSpectrum(p) {
  const hs = Math.max(p.hs, 0.05);
  const U = Math.max(p.windSpeed, 0.1);
  const tpWs = Math.max(1.5, Math.min(0.73 * U, p.tp));
  const hsWs = Math.min(0.0214 * U * U, 0.85 * hs);
  const fWind = (hsWs / hs) ** 2;
  const fSwell = 1 - fWind;
  const m0 = (hs / 4) ** 2;
  // Escala distorsionada (como en los modelos hidráulicos): con exageración ve,
  // las alturas se multiplican por ve y las longitudes de onda se acortan, para
  // que el mar de fondo largo de un temporal se vea empinado. El periodo se mantiene.
  const ve = p.ve ?? 1;
  const lamPeak = (G * p.tp * p.tp) / (2 * Math.PI);
  const kScale = ve > 1 ? Math.max(1 + (ve - 1) * 0.6, lamPeak / 260) : 1;

  const comps = [];
  SWELL.forEach((c, i) => comps.push({ T: p.tp / c.r, dir: p.waveDir + c.g * 12, E: fSwell * W_SWELL[i] }));
  SEA.forEach((c, i) => comps.push({ T: tpWs / c.r, dir: p.windDir + c.g * 24 * Math.sqrt(Math.max(1, c.r)), E: fWind * W_SEA[i] }));
  let sumKA = 0;
  const out = comps.map((c) => {
    const w = (2 * Math.PI) / c.T;
    const k = ((w * w) / G) * kScale;
    // ninguna componente más empinada que ka = 0.1 (con la escala distorsionada
    // las olas cortas se pasarían y sus crestas se verían como rayas)
    const a = Math.min(ve * Math.sqrt(2 * m0 * c.E), 0.1 / k);
    sumKA += k * a;
    return { k, w, a, q: 0, d: towardVector(c.dir) };
  });
  // "choppiness": las crestas se afilan (más las largas) sin llegar a darse la vuelta
  const Q = Math.min(1, 0.8 / Math.max(sumKA, 1e-6));
  for (const s of out) s.q = Math.min(Q, 0.045 / Math.max(s.k * s.a, 1e-6));
  return out;
}

// ---------- shaders ----------

// Cielo fotográfico: hemisferio superior equirectangular, girado para que el sol de
// la foto coincida con el acimut real; fundido entre dos cielos; de noche, degradado
// procedimental.
const skyChunk = /* glsl */ `
  uniform sampler2D uSkyA; uniform sampler2D uSkyB; uniform float uSkyMix;
  uniform float uRotA; uniform float uRotB; uniform float uSkyDay; uniform vec3 uSkyTint;
  uniform vec3 uNightZenith; uniform vec3 uNightHorizon;
  vec3 skyTexDir(sampler2D t, float rot, vec3 d, float lod) {
    float az = atan(d.x, -d.z);
    float u = fract((az - rot) / 6.2831853);
    float v = asin(clamp(d.y, 0.0, 1.0)) / 1.5707963;
    return textureLod(t, vec2(u, clamp(v, 0.004, 0.996)), lod).rgb;
  }
  vec3 skyColor(vec3 d, float lod) {
    vec3 tex = mix(skyTexDir(uSkyA, uRotA, d, lod), skyTexDir(uSkyB, uRotB, d, lod), uSkyMix) * uSkyTint;
    vec3 night = mix(uNightHorizon, uNightZenith, pow(clamp(d.y, 0.0, 1.0), 0.5));
    return mix(night, tex, uSkyDay);
  }
  vec3 shoulder(vec3 c) { vec3 t = max(c - 0.8, 0.0); return min(c, vec3(0.8)) + 0.2 * (1.0 - exp(-t / 0.2)); }
`;

const oceanVertex = /* glsl */ `
  #define N ${N_WAVES}
  uniform float uK[N]; uniform float uA[N]; uniform float uQ[N];
  uniform vec2 uD[N];  uniform float uPhase[N]; uniform float uSeg;
  varying vec3 vWorld; varying vec3 vNormal; varying float vJac; varying float vHeight;
  void main() {
    vec3 p = position;
    vec2 x0 = p.xz;
    vec3 disp = vec3(0.0);
    vec3 n = vec3(0.0, 1.0, 0.0);
    float jac = 1.0;
    // separación local de la malla (la malla se abre hacia el horizonte): se apagan
    // las olas más cortas que ~5 celdas para evitar el moiré
    float r = max(abs(x0.x), abs(x0.y));
    float u = min(1.0, r / 260.0);
    for (int it = 0; it < 4; it++) { float u4 = u * u * u * u; u -= (260.0 * u + 5740.0 * u4 * u - r) / (260.0 + 28700.0 * u4); }
    u = clamp(u, 0.0, 1.0);
    float spacing = (260.0 + 28700.0 * u * u * u * u) * (2.0 / uSeg);
    for (int i = 0; i < N; i++) {
      float lam = 6.2831853 / uK[i];
      float fade = 1.0 - smoothstep(lam / 6.0, lam / 3.0, spacing);
      float A = uA[i] * fade;
      float th = uK[i] * dot(uD[i], x0) - uPhase[i];
      float s = sin(th), c = cos(th);
      float qa = uQ[i] * A;
      disp.xz += qa * uD[i] * c;
      disp.y  += A * s;
      float ka = uK[i] * A;
      n.xz -= uD[i] * ka * c;
      n.y  -= uQ[i] * ka * s;
      jac  -= uQ[i] * ka * s;
    }
    p += disp;
    vHeight = disp.y;
    vJac = jac;
    vNormal = normalize(n);
    vec4 world = modelMatrix * vec4(p, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const oceanFragment = /* glsl */ `
  uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uSunI; uniform float uSpecW;
  uniform vec3 uFogColor; uniform float uFogDensity;
  uniform vec3 uDeep; uniform vec3 uShallow;
  uniform vec2 uWindDir; uniform float uTime; uniform float uFoam; uniform float uHs;
  uniform sampler2D uRipples; uniform float uRipStr;
  varying vec3 vWorld; varying vec3 vNormal; varying float vJac; varying float vHeight;
  ${skyChunk}

  // Rizado: mapa de normales periódico (FFT de un espectro de ondas cortas) en tres
  // escalas, alineado con el viento y desplazado a la velocidad de fase de cada escala
  vec2 rippleLayer(vec2 q, float tile, float c, float ang) {
    float ca = cos(ang), sa = sin(ang);
    vec2 r = mat2(ca, sa, -sa, ca) * q;
    vec3 n = texture2D(uRipples, (r - vec2(c * uTime, 0.0)) / tile).xyz * 2.0 - 1.0;
    vec2 s = -n.xy / max(n.z, 0.25);
    return mat2(ca, -sa, sa, ca) * s;
  }
  vec2 rippleSlope(vec2 p) {
    vec2 wd = uWindDir, pd = vec2(-wd.y, wd.x);
    vec2 q = vec2(dot(p, wd), dot(p, pd));
    vec2 s = rippleLayer(q, 37.0, 3.6, 0.35) + rippleLayer(q, 9.3, 1.9, -0.5) + rippleLayer(q, 2.35, 0.95, 0.12);
    s *= uRipStr;
    return s.x * wd + s.y * pd;
  }
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }

  void main() {
    vec3 viewVec = cameraPosition - vWorld;
    float dist = length(viewVec);
    vec3 V = viewVec / dist;
    vec2 gs = -vNormal.xz / max(vNormal.y, 0.2);  // pendiente de las olas resueltas por la malla
    vec2 rs = rippleSlope(vWorld.xz);
    vec3 N = normalize(vec3(-(gs.x + rs.x), 1.0, -(gs.y + rs.y)));

    float ndv = max(dot(N, V), 0.0);
    float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
    vec3 R = reflect(-V, N);
    R.y = abs(R.y);
    float lod = clamp(2.0 + log2(1.0 + dist * 0.05), 0.0, 7.0);
    vec3 sky = skyColor(normalize(R), lod);

    // color del agua + luz que atraviesa las crestas
    float crest = clamp(vHeight / max(uHs, 0.3) + 0.4, 0.0, 1.5);
    vec3 water = mix(uDeep, uShallow, 0.35 * crest * clamp(dot(uSunDir, vec3(0, 1, 0)) + 0.3, 0.0, 1.0));
    water *= 0.45 + 0.75 * clamp(uSunI, 0.08, 1.0);

    vec3 col = mix(water, sky, fres);
    // destello del sol (más ancho a lo lejos: rugosidad no resuelta)
    vec3 H = normalize(uSunDir + V);
    float shin = mix(900.0, 120.0, smoothstep(20.0, 800.0, dist));
    float spec = pow(max(dot(N, H), 0.0), shin) * mix(9.0, 2.5, smoothstep(20.0, 800.0, dist));
    col += uSunColor * spec * uSunI * uSpecW;

    // espuma (rompientes): donde la superficie se comprime (Jacobiano bajo) en crestas,
    // escalada con la fracción de cobertura de espuma de Monahan (depende del viento)
    float detailFade = exp(-dist * 0.02);
    float n1 = noise(vWorld.xz * 0.35 + uTime * 0.15) * 0.6 + noise(vWorld.xz * 1.3 - uTime * 0.2) * 0.4;
    float foamMask = smoothstep(0.7, 0.35, vJac) + smoothstep(0.45, 1.0, vHeight / max(uHs, 0.3)) * 0.6;
    // las crestas rotas aparecen a parches (grupos de olas), no en líneas regulares
    float patchN = noise(vWorld.xz * 0.025 + uWindDir * uTime * 0.04) * 0.65 + noise(vWorld.xz * 0.07 - uTime * 0.03) * 0.35;
    float patches = smoothstep(0.75 - 0.35 * clamp(uFoam, 0.0, 1.0), 0.95, patchN);
    float foam = clamp(foamMask * uFoam * (0.55 + n1) * (0.25 + 1.3 * patches), 0.0, 1.0);
    vec3 foamCol = vec3(0.85, 0.88, 0.9) * (0.25 + 0.75 * clamp(uSunI + 0.15, 0.0, 1.0));
    col = mix(col, foamCol, foam * detailFade * 0.9 + foam * 0.1);

    // bruma según humedad
    float fog = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
    col = mix(col, uFogColor, clamp(fog, 0.0, 1.0));
    gl_FragColor = vec4(shoulder(col), 1.0);
    #include <colorspace_fragment>
  }
`;

const skyVertex = /* glsl */ `
  varying vec3 vDir;
  void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const skyFragment = /* glsl */ `
  uniform float uCloud; uniform float uStars; uniform vec3 uFogColor; uniform float uHaze;
  varying vec3 vDir;
  ${skyChunk}
  float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
  void main() {
    vec3 d = normalize(vDir);
    vec3 col = skyColor(d, 0.0);
    // estrellas cuando es de noche y el cielo está despejado
    vec3 sp = floor(d * 380.0);
    col += vec3(step(0.9975, hash(sp)) * uStars * smoothstep(0.6, 0.2, uCloud) * smoothstep(0.02, 0.2, d.y));
    // bruma pegada al horizonte, para que el cielo se funda con el mar lejano
    col = mix(col, uFogColor, uHaze * (1.0 - smoothstep(0.0, 0.1, d.y)));
    if (d.y < 0.0) col = uFogColor;
    gl_FragColor = vec4(shoulder(col), 1.0);
    #include <colorspace_fragment>
  }
`;

// ---------- modelo de la boya ----------

function cylinderBetween(a, b, r, mat) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const geo = new THREE.CylinderGeometry(r, r, dir.length(), 8);
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(a).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  return m;
}

// Modelo de la AGL según su configuración actual (foto de 2026): disco amarillo
// con paneles solares en cubierta, trípode amarillo con franjas negras, aro negro,
// tubo central y mástil negro con cruceta de sensores.
function buildBuoy() {
  const buoy = new THREE.Group();
  const yellow = new THREE.MeshStandardMaterial({ color: 0xf0b400, roughness: 0.5, metalness: 0.05 });
  const black = new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.6, metalness: 0.2 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x23262a, roughness: 0.9 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x9aa1a8, roughness: 0.35, metalness: 0.75 });
  const panelMat = new THREE.MeshStandardMaterial({ color: 0x141c2c, roughness: 0.2, metalness: 0.5 });
  const white = new THREE.MeshStandardMaterial({ color: 0xe9e9e4, roughness: 0.5 });

  // casco: perfil de revolución (fondo redondeado, costado recto, borde superior)
  const R = 1.15;
  const prof = [[0, -0.55], [0.55, -0.52], [0.95, -0.38], [R, -0.12], [R, 0.22], [R - 0.04, 0.27], [0, 0.27]]
    .map(([x, y]) => new THREE.Vector2(x, y));
  const hull = new THREE.Mesh(new THREE.LatheGeometry(prof, 64), yellow);
  buoy.add(hull);
  const fender = new THREE.Mesh(new THREE.TorusGeometry(R + 0.01, 0.07, 10, 64), rubber);
  fender.rotation.x = Math.PI / 2; fender.position.y = -0.05;
  buoy.add(fender);
  // cubierta: 4 paneles solares enrasados y escotilla central
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.02, 0.32), panelMat);
    p.position.set(Math.cos(a) * 0.68, 0.28, Math.sin(a) * 0.68);
    p.rotation.y = -a;
    buoy.add(p);
  }
  const hatch = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.05, 32), new THREE.MeshStandardMaterial({ color: 0x4a4f55, roughness: 0.6 }));
  hatch.position.y = 0.29;
  buoy.add(hatch);

  // trípode amarillo con franjas negras
  const legTopY = 3.05, legBaseR = 0.82, legTopR = 0.55;
  const legTops = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
    const p1 = new THREE.Vector3(Math.cos(a) * legBaseR, 0.27, Math.sin(a) * legBaseR);
    const p2 = new THREE.Vector3(Math.cos(a) * legTopR, legTopY, Math.sin(a) * legTopR);
    legTops.push(p2);
    buoy.add(cylinderBetween(p1, p2, 0.05, yellow));
    for (const f of [0.08, 0.62, 0.93]) {          // franjas negras
      const q = p1.clone().lerp(p2, f), q2 = p1.clone().lerp(p2, f + 0.05);
      buoy.add(cylinderBetween(q, q2, 0.056, black));
    }
  }
  // aro negro y radios hacia el centro
  for (let i = 0; i < 3; i++) {
    buoy.add(cylinderBetween(legTops[i], legTops[(i + 1) % 3], 0.035, black));
    buoy.add(cylinderBetween(legTops[i], new THREE.Vector3(0, legTopY + 0.12, 0), 0.03, black));
  }
  // tubo central (gris) y mástil negro con caja de electrónica
  buoy.add(cylinderBetween(new THREE.Vector3(0, 0.27, 0), new THREE.Vector3(0, legTopY + 0.15, 0), 0.075, steel));
  buoy.add(cylinderBetween(new THREE.Vector3(0, legTopY, 0), new THREE.Vector3(0, 4.15, 0), 0.055, black));
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.32, 0.2), black);
  box.position.y = 3.55;
  buoy.add(box);

  // cruceta de sensores
  const barY = 4.15;
  buoy.add(cylinderBetween(new THREE.Vector3(-0.5, barY, 0), new THREE.Vector3(0.5, barY, 0), 0.025, black));
  buoy.add(cylinderBetween(new THREE.Vector3(0, barY, -0.3), new THREE.Vector3(0, barY, 0.3), 0.02, black));
  // anemómetro de cazoletas
  const anemo = new THREE.Group();
  anemo.position.set(-0.5, barY + 0.2, 0);
  anemo.add(cylinderBetween(new THREE.Vector3(0, -0.2, 0), new THREE.Vector3(0, 0.02, 0), 0.015, steel));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    anemo.add(cylinderBetween(new THREE.Vector3(0, 0, 0), new THREE.Vector3(Math.cos(a) * 0.14, 0, Math.sin(a) * 0.14), 0.006, steel));
    const cup = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8, 0, Math.PI), white);
    cup.position.set(Math.cos(a) * 0.14, 0, Math.sin(a) * 0.14);
    cup.rotation.y = -a;
    anemo.add(cup);
  }
  buoy.add(anemo);
  // veleta
  const vane = new THREE.Group();
  vane.position.set(0.5, barY + 0.18, 0);
  vane.add(cylinderBetween(new THREE.Vector3(0, -0.18, 0), new THREE.Vector3(0, 0.02, 0), 0.012, steel));
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.12, 0.2), white);
  tail.position.z = 0.16;
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.1, 8), black);
  nose.rotation.x = -Math.PI / 2; nose.position.z = -0.12;
  vane.add(tail, nose);
  buoy.add(vane);
  // sensor de temperatura/humedad (pantalla de platos) y antenas
  for (let k = 0; k < 4; k++) {
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.015, 16), white);
    plate.position.set(0, barY - 0.08 - k * 0.04, 0.3);
    buoy.add(plate);
  }
  buoy.add(cylinderBetween(new THREE.Vector3(0.12, barY, -0.3), new THREE.Vector3(0.12, barY + 0.35, -0.3), 0.012, white));
  buoy.add(cylinderBetween(new THREE.Vector3(-0.12, barY, -0.3), new THREE.Vector3(-0.12, barY + 0.22, -0.3), 0.02, white));

  // linterna (destello amarillo) en lo alto del mástil
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xffe9a0, emissive: 0xffc400, emissiveIntensity: 0 });
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 16), lampMat);
  lamp.position.y = barY + 0.12;
  buoy.add(lamp);
  const lampLight = new THREE.PointLight(0xffc400, 0, 40, 2);
  lampLight.position.y = barY + 0.15;
  buoy.add(lampLight);

  return { buoy, anemo, vane, lampMat, lampLight };
}

// Fondeo en superficie: hilera de flotadores amarillos hasta un flotador blanco
function buildMooringFloats() {
  const yellow = new THREE.MeshStandardMaterial({ color: 0xf2c200, roughness: 0.45 });
  const white = new THREE.MeshStandardMaterial({ color: 0xe8e2cf, roughness: 0.6 });
  const items = [];
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(i === 0 ? 0.32 : 0.26, 20, 14), yellow);
    m.scale.y = 0.8;
    items.push({ mesh: m, dist: 7 + i * 6.5, draft: 0.05 });
  }
  const tailBuoy = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.75, 1.0), white);
  tailBuoy.add(body);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.7, 8), new THREE.MeshStandardMaterial({ color: 0x9aa1a8, metalness: 0.7, roughness: 0.4 }));
  pole.position.set(0.2, 0.7, 0);
  tailBuoy.add(pole);
  items.push({ mesh: tailBuoy, dist: 36, draft: 0.15 });
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(new Array(1 + items.length * 2).fill(0).map(() => new THREE.Vector3())),
    new THREE.LineBasicMaterial({ color: 0x2b2b2b }));
  line.frustumCulled = false;
  return { items, line };
}

// ---------- escena ----------

const lerp = (a, b, t) => a + (b - a) * t;
function lerpAngle(a, b, t) {
  const d = ((((b - a) % 360) + 540) % 360) - 180;
  return (a + d * t + 360) % 360;
}
const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

// Cielo según la elevación solar real y la nubosidad (del modelo; si falta, estimada)
function chooseSky(el, cloud, storm, humidity) {
  if (storm > 0.55) return "storm";
  if (cloud > 0.65) return "overcast";
  if (el < 1) return "dusk";
  if (humidity >= 93 && cloud > 0.3) return "misty";
  if (cloud > 0.3) return "partly";
  return el > 32 ? "clear_hi" : el > 14 ? "clear_mid" : "clear_lo";
}

export function createScene(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping; // solo para la boya; mar y cielo llevan su propia curva
  renderer.toneMappingExposure = 0.9;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 20000);
  camera.position.set(-22, 7, 20);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.minDistance = 6;
  controls.maxDistance = 260;
  controls.maxPolarAngle = 88 * DEG;
  controls.target.set(0, 1.5, 0);

  // océano: malla con resolución decreciente hacia el horizonte
  const SEG = Math.min(window.innerWidth, window.innerHeight) < 700 ? 300 : 420; // menos vértices en móvil
  const geo = new THREE.PlaneGeometry(2, 2, SEG, SEG);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const remap = (u) => Math.sign(u) * (260 * Math.abs(u) + 5740 * Math.abs(u) ** 5);
  for (let i = 0; i < pos.count; i++) pos.setXYZ(i, remap(pos.getX(i)), 0, remap(pos.getZ(i)));
  geo.computeBoundingSphere();
  geo.boundingSphere.radius = 1e5;

  const placeholder = new THREE.DataTexture(new Uint8Array([140, 165, 195, 255]), 1, 1);
  placeholder.colorSpace = THREE.SRGBColorSpace;
  placeholder.needsUpdate = true;
  const skyShared = {
    uSkyA: { value: placeholder }, uSkyB: { value: placeholder }, uSkyMix: { value: 0 },
    uRotA: { value: 0 }, uRotB: { value: 0 }, uSkyDay: { value: 1 }, uSkyTint: { value: new THREE.Color(1, 1, 1) },
    uNightZenith: { value: new THREE.Color(0x0b1628) }, uNightHorizon: { value: new THREE.Color(0x2b3d57) },
    uFogColor: { value: new THREE.Color(0.4, 0.45, 0.5) },
  };

  let ripplesReady = false;
  const ripples = new THREE.TextureLoader().load("tex/ripples.png", () => { ripplesReady = true; });
  ripples.wrapS = ripples.wrapT = THREE.RepeatWrapping;
  ripples.anisotropy = renderer.capabilities.getMaxAnisotropy();

  const uniforms = {
    ...skyShared,
    uK: { value: new Array(N_WAVES).fill(0) }, uA: { value: new Array(N_WAVES).fill(0) },
    uQ: { value: new Array(N_WAVES).fill(0) }, uPhase: { value: new Array(N_WAVES).fill(0) },
    uD: { value: Array.from({ length: N_WAVES }, () => new THREE.Vector2(1, 0)) },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color(1, 1, 1) },
    uSunI: { value: 1 }, uSpecW: { value: 1 }, uFogDensity: { value: 0.001 },
    uDeep: { value: new THREE.Color(0x03222f) }, uShallow: { value: new THREE.Color(0x1f7b84) },
    uWindDir: { value: new THREE.Vector2(1, 0) }, uTime: { value: 0 },
    uFoam: { value: 0 }, uHs: { value: 1 },
    uRipples: { value: ripples }, uRipStr: { value: 0 }, uSeg: { value: SEG },
  };
  // el mar no se pinta donde una embarcación ha marcado su interior en el stencil
  const ocean = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms, vertexShader: oceanVertex, fragmentShader: oceanFragment, toneMapped: false,
    stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilWriteMask: 0,
  }));
  ocean.frustumCulled = false;
  scene.add(ocean);

  const skyU = { ...skyShared, uCloud: { value: 0 }, uStars: { value: 0 }, uHaze: { value: 0.5 } };
  const skyMat = new THREE.ShaderMaterial({ uniforms: skyU, vertexShader: skyVertex, fragmentShader: skyFragment, side: THREE.BackSide, depthWrite: false, toneMapped: false });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(15000, 48, 24), skyMat);
  scene.add(sky);

  // entorno (reflejos y luz ambiente de la boya) a partir del mismo cielo
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMat));
  let envRT = null, envKey = "", envT = -10;

  const sun = new THREE.DirectionalLight(0xffffff, 2);
  scene.add(sun);
  const hemi = new THREE.HemisphereLight(0xbfd8ff, 0x0b2530, 0.3);
  scene.add(hemi);

  const { buoy, anemo, vane, lampMat, lampLight } = buildBuoy();
  scene.add(buoy);
  const mooring = buildMooringFloats();
  for (const it of mooring.items) scene.add(it.mesh);
  scene.add(mooring.line);
  const linePos = mooring.line.geometry.attributes.position;

  // ---- quién está en alta mar (caricaturas en broma) ----
  // caras: fotos de Wikimedia Commons (CC BY 2.0, ver créditos en la página)
  let kingAz = 0;
  const king = makePerson({ face: "tex/faces/rey.webp", faceAspect: 1.39, suit: 0x1c2740, tie: 0x2a9d8f, hair: 0x8a8780, crown: true, sash: 0xc0182a, skin: 0xe8b996 });
  king.group.position.set(0, 0.27, 0.5);  // en cubierta, entre dos patas, abrazado al tubo central
  king.group.rotation.y = Math.PI;
  king.armL.rotation.set(-1.3, 0, 0);
  king.armR.rotation.set(-1.3, 0, 0);
  king.elbowL.rotation.z = -1.15;
  king.elbowR.rotation.z = 1.15;
  buoy.add(king.group);
  const ship = buildShip();
  const balsa = buildBalsa();
  const raft = buildLiferaft({ face: "tex/faces/feijoo.webp", faceAspect: 1.21, suit: 0x22304d, hair: 0x9a6a48, tie: 0x7a1f3d, skin: 0xe6b9a0 });
  const cayuco = buildCayuco({ face: "tex/faces/abascal.webp", faceAspect: 1.4, suit: 0x1b1f2a, tie: 0x1a1a1a, vest: 0xff6a13, hair: 0x5a5550, skin: 0xd9a587 });
  scene.add(ship.group, balsa.group, raft.group, cayuco.group);
  // cuerpos flotantes: eslora/manga de muestreo de la superficie, inercia (tau) y rumbo
  const BODIES = {
    agl: { obj: buoy, L: 2.4, B: 2.4, tilt: 1.3, tau: 0.3, draft: 0.05, heading: null, scale: 1, camY: 2 },
    ship: { obj: ship.group, L: 60, B: 13, tilt: 1, tau: 1.8, draft: 0, heading: "waves", scale: 3.4, camY: 9 },
    balsa: { obj: balsa.group, L: 8, B: 4, tilt: 1, tau: 0.6, draft: -0.3, heading: "downwind", scale: 1.25, camY: 2.2 },
    cayuco: { obj: cayuco.group, L: 12, B: 2.4, tilt: 1, tau: 0.5, draft: -0.15, heading: "waves", scale: 1, camY: 1.6 },
    raft: { obj: raft.group, L: 2.3, B: 2.3, tilt: 1.2, tau: 0.25, draft: 0.12, heading: null, scale: 0.85, camY: 1.3 },
  };
  for (const b of Object.values(BODIES)) { b.q = new THREE.Quaternion(); b.yaw = 0; b.heave = 0; b.snap = true; }
  const AVATAR_BODY = { agl: "agl", rey: "agl", ship: "ship", balsa: "balsa", feijoo: "raft", abascal: "cayuco" };
  let avatar = "agl", body = BODIES.agl, camScale = 1;
  const CAM_SCALE = { rey: 0.42, feijoo: 0.36, abascal: 0.5 }; // a los personajes se les ve de cerca
  function setAvatar(kind) {
    if (!AVATAR_BODY[kind]) kind = "agl";
    avatar = kind;
    body = BODIES[AVATAR_BODY[kind]];
    body.snap = true; // se coloca de golpe sobre su ola al elegirlo
    for (const b of Object.values(BODIES)) b.obj.visible = b === body;
    king.group.visible = kind === "rey";
    for (const it of mooring.items) it.mesh.visible = body === BODIES.agl;
    mooring.line.visible = body === BODIES.agl;
    camScale = CAM_SCALE[kind] ?? body.scale;
    controls.minDistance = Math.min(6 * body.scale, 4);
    controls.maxDistance = 260 * Math.max(1, body.scale * 0.8);
    view("side");
  }
  const eul = new THREE.Euler(0, 0, 0, "YZX");
  // Flotación: arfada media bajo el casco, cabeceo y balance según la diferencia de
  // altura entre proa/popa y babor/estribor (un barco largo filtra las olas cortas);
  // el barco se pone proa a la mar y la balsa navega con el viento de popa.
  function floatBody(b, dt) {
    const c = surfaceAt(0, 0);
    if (b.heading) {
      const v = b.heading === "waves" ? towardVector(cur.waveDir).multiplyScalar(-1) : windVec;
      const d = Math.atan2(-v.y, v.x) - b.yaw;
      b.yaw += Math.atan2(Math.sin(d), Math.cos(d)) * (b.snap ? 1 : 1 - Math.exp(-dt / 8));
    }
    const fx = Math.cos(b.yaw), fz = -Math.sin(b.yaw);   // proa (+x local)
    const rx = -fz, rz = fx;                             // estribor (+z local)
    const lf = b.L / 2, bf = b.B / 2;
    // alturas del agua bajo proa, popa y costados, en su posición real (no en reposo)
    const hb = heightAt(c.x + fx * lf, c.z + fz * lf), hs = heightAt(c.x - fx * lf, c.z - fz * lf);
    const hst = heightAt(c.x + rx * bf, c.z + rz * bf), hp = heightAt(c.x - rx * bf, c.z - rz * bf);
    eul.set(Math.atan((hp - hst) / b.B) * b.tilt, b.yaw, Math.atan((hb - hs) / b.L) * b.tilt);
    qTarget.setFromEuler(eul);
    b.q.slerp(qTarget, b.snap ? 1 : 1 - Math.exp(-dt / b.tau));
    if (b.L > 6) b.heave += ((c.y * 2 + hb + hs + hp + hst) / 6 - b.heave) * (b.snap ? 1 : 1 - Math.exp(-dt / (b.tau * 0.5)));
    else b.heave = c.y;
    b.snap = false;
    b.obj.quaternion.copy(b.q);
    b.obj.position.set(c.x, b.heave - b.draft, c.z);
    return c;
  }

  // partículas de viento (estelas)
  const N_STREAK = 320, BOX = 140;
  const streakPos = new Float32Array(N_STREAK * 6);
  const seeds = Array.from({ length: N_STREAK }, () => [(Math.random() - 0.5) * BOX, 0.4 + Math.random() ** 2 * 6, (Math.random() - 0.5) * BOX]);
  const streakGeo = new THREE.BufferGeometry();
  streakGeo.setAttribute("position", new THREE.BufferAttribute(streakPos, 3));
  const streakMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false });
  const streaks = new THREE.LineSegments(streakGeo, streakMat);
  streaks.frustumCulled = false;
  scene.add(streaks);

  // rociones: gotas arrancadas de las crestas cuando el viento es fuerte
  const N_SPRAY = 900;
  const sprayPos = new Float32Array(N_SPRAY * 3).fill(-999);
  const drops = Array.from({ length: N_SPRAY }, () => ({ life: 0, vx: 0, vy: 0, vz: 0 }));
  const sprayGeo = new THREE.BufferGeometry();
  sprayGeo.setAttribute("position", new THREE.BufferAttribute(sprayPos, 3));
  const dotTex = (() => {
    const c = document.createElement("canvas"); c.width = c.height = 32;
    const g = c.getContext("2d"), gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
    return new THREE.CanvasTexture(c);
  })();
  const sprayMat = new THREE.PointsMaterial({ color: 0xeef3f6, map: dotTex, size: 0.55, transparent: true, opacity: 0.85, depthWrite: false });
  const sprayPts = new THREE.Points(sprayGeo, sprayMat);
  sprayPts.frustumCulled = false;
  scene.add(sprayPts);
  let sprayAcc = 0, sprayNext = 0;

  // estado físico (actual -> objetivo con transición suave)
  const target = { hs: 1, tp: 8, waveDir: 300, windSpeed: 5, windDir: 300, humidity: 80, pressure: 1015, cloud: -1, date: new Date(), ve: 2 };
  const cur = { ...target };
  const phases = new Array(N_WAVES).fill(0).map(() => rnd() * Math.PI * 2);
  let spectrum = buildSpectrum(cur);
  let anemoAngle = 0, time = 0, running = true, lastT = performance.now();

  // altura de la superficie en un punto del mundo: las olas de Gerstner desplazan el
  // agua en horizontal, así que se busca la partícula que está ahí (dos iteraciones)
  function heightAt(X, Z) {
    let x = X, z = Z, p;
    for (let k = 0; k < 2; k++) { p = surfaceAt(x, z); x -= p.x - X; z -= p.z - Z; }
    return surfaceAt(x, z).y;
  }
  function surfaceAt(x, z) {
    // posición de la partícula de superficie cuya posición de reposo es (x,z)
    let y = 0, dx = 0, dz = 0;
    for (let i = 0; i < N_WAVES; i++) {
      const s = spectrum[i];
      const th = s.k * (s.d.x * x + s.d.y * z) - phases[i];
      const ct = Math.cos(th);
      y += s.a * Math.sin(th);
      dx += s.q * s.a * s.d.x * ct;
      dz += s.q * s.a * s.d.y * ct;
    }
    return { x: x + dx, y, z: z + dz };
  }

  // ---- cielos fotográficos: carga perezosa, caché pequeña y fundido ----
  let skyMeta = null, skyA = null, skyB = null, skyLoading = null, skyMixT = 0;
  fetch("sky/skies.json").then((r) => r.json()).then((m) => { skyMeta = m; }).catch(() => {});
  const texLoader = new THREE.TextureLoader();
  const skyCache = new Map();
  function loadSky(key, cb) {
    if (skyCache.has(key)) { cb(skyCache.get(key)); return; }
    texLoader.load(skyMeta[key].file, (t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.ClampToEdgeWrapping;
      skyCache.set(key, t);
      for (const [k, tx] of skyCache) {            // como mucho 4 cielos en memoria
        if (skyCache.size <= 4) break;
        if (k !== key && k !== skyA && k !== skyB) { skyCache.delete(k); tx.dispose(); }
      }
      cb(t);
    }, undefined, () => { skyLoading = null; });
  }
  function updateSky(dt, desired) {
    if (!skyMeta) return;
    if (!skyA) {
      if (!skyLoading) {
        skyLoading = desired;
        loadSky(desired, (t) => { skyA = desired; skyShared.uSkyA.value = t; skyShared.uSkyB.value = t; skyLoading = null; });
      }
      return;
    }
    if (skyB) {
      skyMixT = Math.min(1, skyMixT + dt / 2.5);
      skyShared.uSkyMix.value = smooth(0, 1, skyMixT);
      if (skyMixT >= 1) {
        skyA = skyB; skyB = null;
        skyShared.uSkyA.value = skyShared.uSkyB.value;
        skyShared.uSkyMix.value = 0;
      }
      return;
    }
    if (desired !== skyA && !skyLoading) {
      skyLoading = desired;
      loadSky(desired, (t) => { skyLoading = null; skyB = desired; skyShared.uSkyB.value = t; skyMixT = 0; });
    }
  }

  const colors = {
    deepCalm: new THREE.Color(0x032a3d), deepStorm: new THREE.Color(0x10262b),
    shallowCalm: new THREE.Color(0x1a7f95), shallowStorm: new THREE.Color(0x4d7774),
  };
  const tmpA = new THREE.Color(), tmpB = new THREE.Color(), tmpZ = new THREE.Color();
  const DEFAULT_META = { sunU: 0.5, sunEl: 30, sunVisible: false, horizon: [0.45, 0.5, 0.56], zenith: [0.2, 0.3, 0.45] };

  // 0 = mar en calma, 1 = temporal (combina viento y altura de ola)
  const storminess = () => Math.min(1, smooth(8, 20, cur.windSpeed) * 0.6 + smooth(2, 8, cur.hs) * 0.55);

  function updateAtmosphere(dt) {
    const { elevation, azimuth } = sunPosition(cur.date);
    const el = elevation / DEG;
    const day = smooth(-7, 6, el);
    const storm = storminess();
    // nubosidad total del modelo (0–1); sin ella, estimación por humedad, presión y temporal
    const cloud = cur.cloud >= 0 ? cur.cloud
      : Math.min(1, smooth(78, 98, cur.humidity) * 0.7 + smooth(1012, 995, cur.pressure) * 0.5 + storm * 0.5);
    updateSky(dt, chooseSky(el, cloud, storm, cur.humidity));

    const mA = (skyMeta && skyA && skyMeta[skyA]) || DEFAULT_META;
    const mB = (skyMeta && skyB && skyMeta[skyB]) || mA;
    const m = skyShared.uSkyMix.value;
    skyShared.uRotA.value = azimuth - 2 * Math.PI * mA.sunU;
    skyShared.uRotB.value = azimuth - 2 * Math.PI * mB.sunU;
    // si el sol se ve en la foto, la luz y el destello salen de él
    const vis = lerp(mA.sunVisible ? 1 : 0, mB.sunVisible ? 1 : 0, m) * smooth(-1, 3, el);
    const elL = lerp(el, lerp(mA.sunEl, mB.sunEl, m), vis) * DEG;
    const sd = new THREE.Vector3(Math.sin(azimuth) * Math.cos(elL), Math.sin(elL), -Math.cos(azimuth) * Math.cos(elL));
    uniforms.uSunDir.value.copy(el > -4 ? sd : new THREE.Vector3(0.3, 0.6, -0.5).normalize());

    const skyDay = smooth(-13, -4, el);
    const bright = lerp(0.08, 1, smooth(-10, 4, el)) * lerp(1, 0.8, storm);
    skyShared.uSkyDay.value = skyDay;
    skyShared.uSkyTint.value.setScalar(bright);
    skyU.uCloud.value = cloud;
    skyU.uStars.value = 1 - smooth(-14, -4, el);
    skyU.uHaze.value = 0.35 + 0.5 * smooth(85, 100, cur.humidity);
    tmpA.fromArray(mA.horizon).lerp(tmpB.fromArray(mB.horizon), m).multiplyScalar(bright);
    skyShared.uFogColor.value.copy(skyShared.uNightHorizon.value).lerp(tmpA, skyDay);
    tmpZ.fromArray(mA.zenith).lerp(tmpB.fromArray(mB.zenith), m).multiplyScalar(bright);

    const sunI = Math.max(0.14, day * (1 - 0.5 * cloud) * (1 - 0.35 * storm));
    uniforms.uSunI.value = sunI;
    uniforms.uSpecW.value = vis;
    const elDeg = elL / DEG;
    uniforms.uSunColor.value.setRGB(1, lerp(0.62, 0.96, smooth(0, 15, elDeg)), lerp(0.4, 0.9, smooth(0, 15, elDeg)));
    // bruma: humedad muy alta y rociones en temporal
    uniforms.uFogDensity.value = lerp(0.00035, 0.0038, smooth(88, 100, cur.humidity)) + storm * 0.0035;
    uniforms.uDeep.value.copy(colors.deepCalm).lerp(colors.deepStorm, storm);
    uniforms.uShallow.value.copy(colors.shallowCalm).lerp(colors.shallowStorm, storm);

    sun.position.copy(uniforms.uSunDir.value).multiplyScalar(100);
    sun.intensity = 2.4 * sunI * lerp(0.4, 1, vis);
    sun.color.copy(uniforms.uSunColor.value);
    hemi.intensity = 0.1 + 0.25 * day;
    hemi.color.copy(tmpZ);
    renderer.toneMappingExposure = lerp(1.6, 0.9, day);

    // regenerar el entorno de la boya cuando cambia el cielo
    const key = `${skyA}|${skyB ? "x" : ""}|${Math.round(skyDay * 10)}|${Math.round(bright * 10)}|${Math.round(azimuth * 4)}`;
    if (skyA && key !== envKey && time - envT > 1) {
      envKey = key; envT = time;
      const rt = pmrem.fromScene(envScene, 0.02);
      if (envRT) envRT.dispose();
      envRT = rt;
      scene.environment = rt.texture;
    }
    return { night: day < 0.35, storm };
  }

  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(container);
  resize();

  // pausa cuando la escena no está visible
  new IntersectionObserver(([e]) => { running = e.isIntersecting; if (running) { lastT = performance.now(); loop(); } }).observe(container);

  const qTarget = new THREE.Quaternion();
  const windVec = new THREE.Vector2();
  const trail = new THREE.Vector2(1, 0);
  const camLocal = new THREE.Vector3();

  function loop() {
    if (!running) return;
    requestAnimationFrame(loop);
    const now = performance.now();
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    time += dt;

    // transición suave de las condiciones
    const f = 1 - Math.exp(-dt / 0.9);
    for (const k of ["hs", "tp", "windSpeed", "humidity", "pressure", "ve"]) cur[k] = lerp(cur[k], target[k], f);
    cur.cloud = target.cloud >= 0 && cur.cloud >= 0 ? lerp(cur.cloud, target.cloud, f) : target.cloud;
    cur.waveDir = lerpAngle(cur.waveDir, target.waveDir, f);
    cur.windDir = lerpAngle(cur.windDir, target.windDir, f);
    cur.date = new Date(lerp(cur.date.getTime(), target.date.getTime(), f));

    spectrum = buildSpectrum(cur);
    for (let i = 0; i < N_WAVES; i++) {
      const s = spectrum[i];
      phases[i] += s.w * dt;
      uniforms.uK.value[i] = s.k; uniforms.uA.value[i] = s.a; uniforms.uQ.value[i] = s.q;
      uniforms.uD.value[i].copy(s.d); uniforms.uPhase.value[i] = phases[i];
    }
    const hsD = cur.hs * cur.ve; // altura significante tal como se dibuja
    windVec.copy(towardVector(cur.windDir));
    uniforms.uWindDir.value.copy(windVec);
    uniforms.uTime.value = time;
    uniforms.uHs.value = hsD;
    // pendiente cuadrática media del rizado: Cox & Munk (1954), σ² = 0.003 + 5.12e-3·U;
    // la textura aporta la mitad (el resto lo dan las olas resueltas y el filtrado)
    const mss = 0.003 + 0.00512 * cur.windSpeed;
    uniforms.uRipStr.value = ripplesReady ? Math.sqrt((0.5 * mss) / (3 * RIPPLE_VAR)) : 0;
    // fracción de espuma de Monahan & O'Muircheartaigh (1980): W = 3.84e-6 U^3.41
    // ...más la rotura del oleaje grande aunque el viento sea moderado
    const W = 3.84e-6 * Math.pow(cur.windSpeed, 3.41);
    uniforms.uFoam.value = Math.min(1.6, Math.max(Math.sqrt(W) * 11, smooth(2.5, 9, cur.hs) * 1.1));

    const { night } = updateAtmosphere(dt);

    // la boya (o lo que haya en su lugar) sigue la partícula de agua: arfada + deriva orbital
    const c = floatBody(body, dt);

    // los personajes giran la cabeza hacia quien mira (hasta ~110°)
    const lookAtCamera = (pp) => {
      const v = pp.group.worldToLocal(camLocal.copy(camera.position)).sub(pp.head.position);
      const yaw = Math.max(-1.9, Math.min(1.9, Math.atan2(v.x, v.z)));
      pp.head.rotation.y += (yaw - pp.head.rotation.y) * (1 - Math.exp(-dt / 0.4));
    };
    // mareo: con mar y viento, los personajes se ponen verdes
    const sick = Math.min(1, smooth(2, 6.5, cur.hs) + smooth(10, 18, cur.windSpeed) * 0.5);
    if (avatar === "rey") {
      king.setSick(sick);
      // abrazado, de perfil, a la pata del trípode que queda de cara a quien mira
      const cl = buoy.worldToLocal(camLocal.copy(camera.position));
      const camAz = Math.atan2(cl.x, cl.z);
      let best = kingAz, bestD = 9;
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
        const az = Math.atan2(Math.cos(a), Math.sin(a));
        const dd = Math.abs(Math.atan2(Math.sin(az - camAz), Math.cos(az - camAz)));
        if (dd < bestD - 0.15 || (az === kingAz && dd < bestD + 0.15)) { best = az; bestD = dd; }
      }
      kingAz = best;
      const tx = Math.cos(kingAz), tz = -Math.sin(kingAz);
      king.group.position.set(Math.sin(kingAz) * 0.86 + tx * 0.3, 0.27, Math.cos(kingAz) * 0.86 + tz * 0.3);
      king.group.rotation.y = Math.atan2(-tx, -tz);
      lookAtCamera(king);
      king.group.rotation.z = Math.sin(time * 1.3) * 0.04 * (1 + 2 * sick);
      king.crown.rotation.z = Math.sin(time * 2.1) * 0.25 * sick;
      king.head.rotation.x = 0.15 + Math.sin(time * 0.9) * 0.12 * sick;
    } else if (avatar === "abascal") {
      cayuco.person.setSick(sick);
      lookAtCamera(cayuco.person);
      cayuco.flag.rotation.y = Math.sin(time * 6) * 0.25;
    } else if (avatar === "feijoo") {
      const p = raft.person;
      p.setSick(sick);
      lookAtCamera(p);
      p.armL.rotation.z = 2.5 + Math.sin(time * 5) * 0.45;
      p.armR.rotation.z = -(2.5 + Math.sin(time * 5 + 0.7) * 0.45);
      p.elbowL.rotation.z = 0.35 + Math.sin(time * 5 + 1.2) * 0.35;
      p.elbowR.rotation.z = -(0.35 + Math.sin(time * 5 + 1.9) * 0.35);
      p.group.rotation.y = Math.sin(time * 0.35) * 1.3;
    }

    anemoAngle += dt * Math.min(cur.windSpeed * 2.2, 45);
    anemo.rotation.y = anemoAngle;
    vane.rotation.y = Math.atan2(windVec.x, windVec.y) - buoy.rotation.y;

    const flash = night && (time % 5) < 0.5 ? 1 : 0;
    lampMat.emissiveIntensity = flash * 4;
    lampLight.intensity = flash * 30;

    // fondeo: los flotadores se alinean poco a poco a sotavento y cabecean con el mar
    trail.lerp(windVec, 1 - Math.exp(-dt / 25)).normalize();
    if (body === BODIES.agl) {
    linePos.setXYZ(0, c.x + trail.x * 1.1, c.y - 0.1, c.z + trail.y * 1.1);
    let prev = linePos.count ? new THREE.Vector3(linePos.getX(0), linePos.getY(0), linePos.getZ(0)) : null;
    mooring.items.forEach((it, i) => {
      const d = it.dist;
      const lat = Math.sin(time * 0.11 + d * 0.21) * (0.5 + d * 0.06);
      const p = surfaceAt(trail.x * d - trail.y * lat, trail.y * d + trail.x * lat);
      it.mesh.position.set(p.x, p.y - it.draft, p.z);
      it.mesh.rotation.set(Math.sin(time * 0.9 + d) * 0.12, Math.atan2(trail.x, trail.y), Math.cos(time * 0.7 + d) * 0.12);
      // cabo: punto intermedio hundido entre flotadores
      linePos.setXYZ(1 + i * 2, (prev.x + p.x) / 2, (prev.y + p.y) / 2 - 0.6, (prev.z + p.z) / 2);
      linePos.setXYZ(2 + i * 2, p.x, p.y - it.draft, p.z);
      prev.set(p.x, p.y, p.z);
    });
    linePos.needsUpdate = true;
    }

    // estelas de viento: casi invisibles con brisa, densas con temporal
    const U = cur.windSpeed;
    const len = Math.min(5, 0.2 + U * 0.28);
    streakMat.opacity = smooth(4, 16, U) * 0.3 * (night ? 0.4 : 1);
    for (let i = 0; i < N_STREAK; i++) {
      const s = seeds[i];
      s[0] += windVec.x * U * dt * (0.8 + (i % 5) * 0.08);
      s[2] += windVec.y * U * dt * (0.8 + (i % 5) * 0.08);
      if (s[0] > BOX / 2) s[0] -= BOX; if (s[0] < -BOX / 2) s[0] += BOX;
      if (s[2] > BOX / 2) s[2] -= BOX; if (s[2] < -BOX / 2) s[2] += BOX;
      const bx = s[0] + c.x, bz = s[2] + c.z, by = s[1] + hsD * 0.45;
      const o = i * 6;
      streakPos[o] = bx; streakPos[o + 1] = by; streakPos[o + 2] = bz;
      streakPos[o + 3] = bx - windVec.x * len; streakPos[o + 4] = by; streakPos[o + 5] = bz - windVec.y * len;
    }
    streakGeo.attributes.position.needsUpdate = true;

    // rociones desde las crestas (a partir de ~9 m/s)
    sprayAcc += dt * (smooth(8.5, 20, U) * 900 + smooth(4, 10, cur.hs) * 450);
    let tries = 0;
    while (sprayAcc >= 1 && tries++ < 60) {
      const x = c.x + (Math.random() - 0.5) * 120, z = c.z + (Math.random() - 0.5) * 120;
      const p = surfaceAt(x, z);
      if (p.y < 0.3 * hsD) continue;
      sprayAcc -= 1;
      const d = drops[sprayNext], o = sprayNext * 3;
      sprayNext = (sprayNext + 1) % N_SPRAY;
      sprayPos[o] = p.x; sprayPos[o + 1] = p.y + 0.2; sprayPos[o + 2] = p.z;
      const sp = Math.max(U, 5) * (0.45 + Math.random() * 0.4);
      d.vx = windVec.x * sp; d.vz = windVec.y * sp; d.vy = 1.5 + Math.random() * 3.5;
      d.life = 0.9 + Math.random() * 1.6;
    }
    sprayAcc = Math.min(sprayAcc, 5);
    for (let i = 0; i < N_SPRAY; i++) {
      const d = drops[i], o = i * 3;
      if (d.life <= 0) { sprayPos[o + 1] = -999; continue; }
      d.life -= dt; d.vy -= 9.81 * 0.55 * dt;
      sprayPos[o] += d.vx * dt; sprayPos[o + 1] += d.vy * dt; sprayPos[o + 2] += d.vz * dt;
    }
    sprayGeo.attributes.position.needsUpdate = true;
    sprayMat.opacity = 0.85 * (night ? 0.35 : 1);

    // la cámara sigue a la boya en horizontal; en vertical casi nada, para que se
    // vea cómo sube y baja con las olas
    const bp = body.obj.position;
    const tgt = new THREE.Vector3(bp.x, bp.y * 0.25 + body.camY, bp.z);
    const delta = tgt.sub(controls.target).multiplyScalar(1 - Math.exp(-dt / 0.6));
    controls.target.add(delta);
    camera.position.add(delta);
    controls.update();
    // nunca por debajo de la superficie
    const under = surfaceAt(camera.position.x, camera.position.z).y;
    if (camera.position.y < under + 2) camera.position.y = under + 2;
    renderer.render(scene, camera);
  }
  loop();

  function view(kind) {
    const t = controls.target;
    const wd = towardVector(target.waveDir);
    const hsD = Math.max(1, target.hs * target.ve);
    const s = camScale;
    const lowY = (2.5 + hsD * 0.55) * Math.max(1, s * 0.7);
    if (kind === "side") camera.position.set(t.x - wd.y * 30 * s, lowY, t.z + wd.x * 30 * s);
    else if (kind === "front") camera.position.set(t.x + wd.x * 34 * s, lowY + 1, t.z + wd.y * 34 * s);
    else if (kind === "top") camera.position.set(t.x + 0.1, 75 * s + hsD, t.z + 0.1);
    else if (kind === "far") camera.position.set(t.x - wd.y * 120 * s, 22 * s + hsD, t.z + wd.x * 120 * s);
  }

  return {
    setConditions(p, instant = false) {
      Object.assign(target, p);
      if (instant) Object.assign(cur, target);
    },
    setExaggeration(v) { target.ve = v; },
    setAvatar,
    // ángulo (grados) hacia el que mira la cámara, 0 = norte; para rotar la rosa
    cameraHeading() {
      const d = new THREE.Vector3().subVectors(controls.target, camera.position);
      return (Math.atan2(d.x, -d.z) / DEG + 360) % 360;
    },
    view,
  };
}
