// Escena 3D del gemelo digital: océano (olas de Gerstner sintetizadas a partir
// de Hs, Tp y dirección medidas + mar de viento estimado), cielo según la hora
// solar real, viento y la boya AGL flotando sobre la superficie.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const G = 9.81;
const N_WAVES = 8;
const DEG = Math.PI / 180;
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

// Construye las 8 componentes del mar: 4 de mar de fondo (Tp y dirección
// medidos) + 4 de mar de viento (Pierson–Moskowitz con el viento medido).
// La energía total respeta la Hs medida: Hs = 4·sqrt(Σ a²/2).
function buildSpectrum(p) {
  const hs = Math.max(p.hs, 0.05);
  const U = Math.max(p.windSpeed, 0.1);
  const tpWs = Math.max(1.5, Math.min(0.73 * U, p.tp));          // periodo pico PM
  const hsWs = Math.min(0.0214 * U * U, 0.85 * hs);              // Hs PM totalmente desarrollado
  const fWind = (hsWs / hs) ** 2;
  const fSwell = 1 - fWind;

  const comps = [];
  const swellT = [1.0, 0.88, 1.12, 0.76], swellD = [0, -10, 8, 18], swellW = [0.4, 0.25, 0.2, 0.15];
  const windT = [1.0, 0.8, 0.65, 0.5], windD = [0, 20, -25, 35], windW = [0.4, 0.3, 0.2, 0.1];
  for (let i = 0; i < 4; i++) comps.push({ T: p.tp * swellT[i], dir: p.waveDir + swellD[i], E: fSwell * swellW[i] });
  for (let i = 0; i < 4; i++) comps.push({ T: tpWs * windT[i], dir: p.windDir + windD[i], E: fWind * windW[i] });

  const cMax = 0.9 / N_WAVES; // límite de "choppiness" para que no se den la vuelta las crestas
  // Escala distorsionada (como en los modelos hidráulicos): con exageración ve,
  // las alturas se multiplican por ve y las longitudes de onda se acortan, para
  // que el mar de fondo largo de un temporal se vea empinado. El periodo se mantiene.
  const ve = p.ve ?? 1;
  // con exageración, la longitud de onda de pico dibujada no pasa de ~260 m
  const lamPeak = (G * p.tp * p.tp) / (2 * Math.PI);
  const kScale = ve > 1 ? Math.max(1 + (ve - 1) * 0.6, lamPeak / 260) : 1;
  return comps.map((c) => {
    const w = (2 * Math.PI) / c.T;
    const k = ((w * w) / G) * kScale;
    const a = ve * (hs / 4) * Math.sqrt(2 * c.E);
    const q = a > 1e-4 ? Math.min(1, cMax / (k * a)) : 0;
    return { k, w, a, q, d: towardVector(c.dir) };
  });
}

// ---------- shaders del océano ----------

const oceanVertex = /* glsl */ `
  #define N ${N_WAVES}
  uniform float uK[N]; uniform float uA[N]; uniform float uQ[N];
  uniform vec2 uD[N];  uniform float uPhase[N];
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
    float spacing = (260.0 + 28700.0 * u * u * u * u) * (2.0 / 420.0);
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
  uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uSunI;
  uniform vec3 uSkyZenith; uniform vec3 uSkyHorizon; uniform vec3 uFogColor; uniform float uFogDensity;
  uniform vec3 uDeep; uniform vec3 uShallow;
  uniform vec2 uWindDir; uniform float uWind; uniform float uTime; uniform float uFoam; uniform float uHs;
  varying vec3 vWorld; varying vec3 vNormal; varying float vJac; varying float vHeight;

  // Rizado de alta frecuencia (ondas capilares/cortas) alineado con el viento
  vec3 detailNormal(vec2 p) {
    vec2 g = vec2(0.0);
    float amp = 0.018 * clamp(uWind / 8.0, 0.15, 1.6);
    for (int i = 0; i < 6; i++) {
      float fi = float(i);
      float ang = (fi - 2.5) * 0.45;
      vec2 d = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * uWindDir;
      float k = 1.4 * pow(1.55, fi);
      float w = sqrt(9.81 * k);
      float th = k * dot(d, p) - w * uTime + fi * 1.7;
      g += d * (amp / pow(1.35, fi)) * k * cos(th);
    }
    return normalize(vec3(-g.x, 1.0, -g.y));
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
    float detailFade = exp(-dist * 0.035);
    vec3 dn = detailNormal(vWorld.xz);
    vec3 N = normalize(vNormal + vec3(dn.x, 0.0, dn.z) * detailFade);

    float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
    vec3 R = reflect(-V, N);
    float ry = clamp(R.y, 0.0, 1.0);
    vec3 sky = mix(uSkyHorizon, uSkyZenith, pow(ry, 0.6));

    // color del agua + luz que atraviesa las crestas
    float crest = clamp(vHeight / max(uHs, 0.3) + 0.4, 0.0, 1.5);
    vec3 water = mix(uDeep, uShallow, 0.35 * crest * clamp(dot(uSunDir, vec3(0, 1, 0)) + 0.3, 0.0, 1.0));
    water *= 0.35 + 0.65 * clamp(uSunI, 0.08, 1.0);

    vec3 col = mix(water, sky, fres);
    // reflejo especular del sol
    vec3 H = normalize(uSunDir + V);
    float spec = pow(max(dot(N, H), 0.0), 220.0) * uSunI;
    col += uSunColor * spec * 3.0;

    // espuma (rompientes): donde la superficie se comprime (Jacobiano bajo) en crestas,
    // escalada con la fracción de cobertura de espuma de Monahan (depende del viento)
    float n1 = noise(vWorld.xz * 0.35 + uTime * 0.15) * 0.6 + noise(vWorld.xz * 1.3 - uTime * 0.2) * 0.4;
    float foamMask = smoothstep(0.85, 0.45, vJac) + smoothstep(0.35, 0.95, vHeight / max(uHs, 0.3)) * 0.6;
    float foam = clamp(foamMask * uFoam * (0.55 + n1), 0.0, 1.0);
    vec3 foamCol = vec3(0.92, 0.95, 0.97) * (0.3 + 0.7 * clamp(uSunI + 0.15, 0.0, 1.0));
    col = mix(col, foamCol, foam * detailFade * 0.9 + foam * 0.1);

    // niebla/bruma según humedad
    float fog = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
    col = mix(col, uFogColor, clamp(fog, 0.0, 1.0));
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const skyVertex = /* glsl */ `
  varying vec3 vDir;
  void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const skyFragment = /* glsl */ `
  uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uSunDir; uniform vec3 uSunColor;
  uniform float uSunI; uniform float uCloud; uniform float uStars; uniform float uTime;
  varying vec3 vDir;
  float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
  void main() {
    vec3 d = normalize(vDir);
    float h = clamp(d.y, 0.0, 1.0);
    vec3 col = mix(uHorizon, uZenith, pow(h, 0.5));
    float sd = max(dot(d, uSunDir), 0.0);
    col += uSunColor * (pow(sd, 900.0) * 6.0 * (1.0 - uCloud * 0.9) + pow(sd, 8.0) * 0.25 * uSunI);
    // estrellas cuando es de noche y el cielo está despejado
    vec3 sp = floor(d * 380.0);
    float st = step(0.9975, hash(sp)) * uStars * (1.0 - uCloud) * smoothstep(0.02, 0.2, d.y);
    col += vec3(st);
    if (d.y < 0.0) col = uHorizon;
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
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

function hullLabelTexture() {
  const c = document.createElement("canvas");
  c.width = 1024; c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = "#f2b705"; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#1a1a1a"; g.font = "bold 76px system-ui, sans-serif"; g.textBaseline = "middle";
  for (let i = 0; i < 2; i++) g.fillText("IEO · AGL", 80 + i * 512, 68);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function buildBuoy() {
  const buoy = new THREE.Group();
  const yellow = new THREE.MeshStandardMaterial({ color: 0xf2b705, roughness: 0.55, metalness: 0.05 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.8 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xb8bec4, roughness: 0.35, metalness: 0.7 });
  const panelMat = new THREE.MeshStandardMaterial({ color: 0x12213d, roughness: 0.25, metalness: 0.4 });

  // casco (flotador) con rotulación
  const hull = new THREE.Mesh(
    new THREE.CylinderGeometry(1.5, 1.5, 1.0, 48, 1, false),
    [new THREE.MeshStandardMaterial({ map: hullLabelTexture(), roughness: 0.55 }), yellow, yellow]
  );
  hull.position.y = 0.25;
  buoy.add(hull);
  const keel = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 0.5, 1.1, 32), yellow);
  keel.position.y = -0.8;
  buoy.add(keel);
  const fender = new THREE.Mesh(new THREE.TorusGeometry(1.52, 0.13, 10, 48), dark);
  fender.rotation.x = Math.PI / 2; fender.position.y = 0.05;
  buoy.add(fender);
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.4, 0.18, 40), yellow);
  deck.position.y = 0.84;
  buoy.add(deck);

  // torre de celosía
  const topY = 3.7, baseR = 0.95, topR = 0.32;
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const p1 = new THREE.Vector3(Math.cos(a) * baseR, 0.9, Math.sin(a) * baseR);
    const p2 = new THREE.Vector3(Math.cos(a) * topR, topY, Math.sin(a) * topR);
    buoy.add(cylinderBetween(p1, p2, 0.055, yellow));
  }
  for (const [y, r] of [[1.7, 0.73], [2.7, 0.5]]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.035, 6, 24), yellow);
    ring.rotation.x = Math.PI / 2; ring.position.y = y;
    buoy.add(ring);
  }
  // paneles solares
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.55, 0.04), panelMat);
    panel.position.set(Math.cos(a) * 0.72, 2.2, Math.sin(a) * 0.72);
    panel.lookAt(panel.position.x * 3, 2.2 + 0.9, panel.position.z * 3);
    buoy.add(panel);
  }
  // plataforma superior, mástil, marca de tope en X (marca especial)
  const plat = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.08, 24), yellow);
  plat.position.y = topY;
  buoy.add(plat);
  buoy.add(cylinderBetween(new THREE.Vector3(0, topY, 0), new THREE.Vector3(0, 4.95, 0), 0.04, steel));
  const xMark = new THREE.Group();
  for (const s of [1, -1]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.62, 0.06), yellow);
    bar.rotation.z = s * Math.PI / 4;
    xMark.add(bar);
  }
  xMark.position.y = 4.55;
  buoy.add(xMark);

  // linterna (destello amarillo)
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xffe9a0, emissive: 0xffc400, emissiveIntensity: 0 });
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.16, 16), lampMat);
  lamp.position.y = 5.05;
  buoy.add(lamp);
  const lampLight = new THREE.PointLight(0xffc400, 0, 40, 2);
  lampLight.position.y = 5.1;
  buoy.add(lampLight);

  // antena Iridium
  buoy.add(cylinderBetween(new THREE.Vector3(0.3, topY, 0.2), new THREE.Vector3(0.3, topY + 0.45, 0.2), 0.03, new THREE.MeshStandardMaterial({ color: 0xf0f0f0 })));

  // brazo de sensores: anemómetro de cazoletas y veleta
  buoy.add(cylinderBetween(new THREE.Vector3(0, 4.25, 0), new THREE.Vector3(-0.7, 4.25, 0), 0.025, steel));
  const anemo = new THREE.Group();
  anemo.position.set(-0.7, 4.42, 0);
  anemo.add(cylinderBetween(new THREE.Vector3(0, -0.17, 0), new THREE.Vector3(0, 0.02, 0), 0.02, steel));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const arm = cylinderBetween(new THREE.Vector3(0, 0, 0), new THREE.Vector3(Math.cos(a) * 0.18, 0, Math.sin(a) * 0.18), 0.008, steel);
    const cup = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8, 0, Math.PI), dark);
    cup.position.set(Math.cos(a) * 0.18, 0, Math.sin(a) * 0.18);
    cup.rotation.y = -a;
    anemo.add(arm, cup);
  }
  buoy.add(anemo);
  buoy.add(cylinderBetween(new THREE.Vector3(0, 4.05, 0), new THREE.Vector3(0.7, 4.05, 0), 0.025, steel));
  const vane = new THREE.Group();
  vane.position.set(0.7, 4.2, 0);
  vane.add(cylinderBetween(new THREE.Vector3(0, -0.15, 0), new THREE.Vector3(0, 0.02, 0), 0.015, steel));
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.16, 0.26), dark);
  tail.position.z = 0.2;
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.12, 8), dark);
  nose.rotation.x = -Math.PI / 2; nose.position.z = -0.14;
  vane.add(tail, nose);
  buoy.add(vane);

  buoy.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  return { buoy, anemo, vane, lampMat, lampLight };
}

// ---------- escena ----------

const lerp = (a, b, t) => a + (b - a) * t;
function lerpAngle(a, b, t) {
  const d = ((((b - a) % 360) + 540) % 360) - 180;
  return (a + d * t + 360) % 360;
}
const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

export function createScene(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.9;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 20000);
  camera.position.set(-22, 7, 20);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.minDistance = 7;
  controls.maxDistance = 260;
  controls.maxPolarAngle = 88 * DEG;
  controls.target.set(0, 1.5, 0);

  // océano: malla con resolución decreciente hacia el horizonte
  const SEG = 420;
  const geo = new THREE.PlaneGeometry(2, 2, SEG, SEG);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const remap = (u) => Math.sign(u) * (260 * Math.abs(u) + 5740 * Math.abs(u) ** 5);
  for (let i = 0; i < pos.count; i++) pos.setXYZ(i, remap(pos.getX(i)), 0, remap(pos.getZ(i)));
  geo.computeBoundingSphere();
  geo.boundingSphere.radius = 1e5;

  const uniforms = {
    uK: { value: new Array(N_WAVES).fill(0) }, uA: { value: new Array(N_WAVES).fill(0) },
    uQ: { value: new Array(N_WAVES).fill(0) }, uPhase: { value: new Array(N_WAVES).fill(0) },
    uD: { value: Array.from({ length: N_WAVES }, () => new THREE.Vector2(1, 0)) },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color(1, 1, 1) },
    uSunI: { value: 1 }, uSkyZenith: { value: new THREE.Color() }, uSkyHorizon: { value: new THREE.Color() },
    uFogColor: { value: new THREE.Color() }, uFogDensity: { value: 0.001 },
    uDeep: { value: new THREE.Color(0x03222f) }, uShallow: { value: new THREE.Color(0x1f7b84) },
    uWindDir: { value: new THREE.Vector2(1, 0) }, uWind: { value: 5 }, uTime: { value: 0 },
    uFoam: { value: 0 }, uHs: { value: 1 },
  };
  const ocean = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms, vertexShader: oceanVertex, fragmentShader: oceanFragment }));
  ocean.frustumCulled = false;
  scene.add(ocean);

  const skyU = {
    uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() },
    uSunDir: uniforms.uSunDir, uSunColor: uniforms.uSunColor, uSunI: uniforms.uSunI,
    uCloud: { value: 0 }, uStars: { value: 0 }, uTime: uniforms.uTime,
  };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(15000, 32, 16),
    new THREE.ShaderMaterial({ uniforms: skyU, vertexShader: skyVertex, fragmentShader: skyFragment, side: THREE.BackSide, depthWrite: false }));
  scene.add(sky);

  const sun = new THREE.DirectionalLight(0xffffff, 2);
  scene.add(sun);
  const hemi = new THREE.HemisphereLight(0xbfd8ff, 0x0b2530, 0.8);
  scene.add(hemi);

  const { buoy, anemo, vane, lampMat, lampLight } = buildBuoy();
  scene.add(buoy);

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
  const target = { hs: 1, tp: 8, waveDir: 300, windSpeed: 5, windDir: 300, humidity: 80, pressure: 1015, date: new Date(), ve: 2 };
  const cur = { ...target };
  const phases = new Array(N_WAVES).fill(0).map(() => Math.random() * Math.PI * 2);
  let spectrum = buildSpectrum(cur);
  const buoyQuat = new THREE.Quaternion();
  let anemoAngle = 0, time = 0, running = true, lastT = performance.now();

  function surfaceAt(x, z) {
    // posición de la partícula de superficie cuya posición de reposo es (x,z)
    let y = 0, dx = 0, dz = 0;
    for (let i = 0; i < N_WAVES; i++) {
      const s = spectrum[i];
      const th = s.k * (s.d.x * x + s.d.y * z) - phases[i];
      y += s.a * Math.sin(th);
      dx += s.q * s.a * s.d.x * Math.cos(th);
      dz += s.q * s.a * s.d.y * Math.cos(th);
    }
    return { x: x + dx, y, z: z + dz };
  }

  const colors = {
    dayZenith: new THREE.Color(0x2f6eb5), dayHorizon: new THREE.Color(0xa8c8e4),
    overZenith: new THREE.Color(0x6b7782), overHorizon: new THREE.Color(0xa9b1b8),
    stormZenith: new THREE.Color(0x2c333a), stormHorizon: new THREE.Color(0x737c84),
    nightZenith: new THREE.Color(0x040a16), nightHorizon: new THREE.Color(0x15253a),
    duskHorizon: new THREE.Color(0xe58a4e),
    deepCalm: new THREE.Color(0x032a3d), deepStorm: new THREE.Color(0x10262b),
    shallowCalm: new THREE.Color(0x1a7f95), shallowStorm: new THREE.Color(0x4d7774),
  };
  const tmpA = new THREE.Color(), tmpB = new THREE.Color();

  // 0 = mar en calma, 1 = temporal (combina viento y altura de ola)
  const storminess = () => Math.min(1, smooth(8, 20, cur.windSpeed) * 0.6 + smooth(2, 8, cur.hs) * 0.55);

  function updateAtmosphere() {
    const { elevation, azimuth } = sunPosition(cur.date);
    const el = elevation / DEG;
    const sd = new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), -Math.cos(azimuth) * Math.cos(elevation));
    const day = smooth(-7, 6, el);
    const storm = storminess();
    const cloud = Math.min(1, smooth(78, 98, cur.humidity) * 0.7 + smooth(1012, 995, cur.pressure) * 0.5 + storm * 0.5);
    const dusk = (1 - smooth(2, 12, el)) * smooth(-8, 0, el) * (1 - cloud * 0.7);

    tmpA.copy(colors.dayZenith).lerp(colors.overZenith, cloud).lerp(colors.stormZenith, storm * 0.85);
    tmpB.copy(colors.dayHorizon).lerp(colors.overHorizon, cloud).lerp(colors.stormHorizon, storm * 0.85);
    skyU.uZenith.value.copy(colors.nightZenith).lerp(tmpA, day);
    skyU.uHorizon.value.copy(colors.nightHorizon).lerp(tmpB, day).lerp(colors.duskHorizon, dusk * 0.7);
    skyU.uCloud.value = cloud;
    skyU.uStars.value = 1 - smooth(-14, -4, el);

    uniforms.uSunDir.value.copy(el > -2 ? sd : new THREE.Vector3(0.3, 0.6, -0.5).normalize());
    const sunI = Math.max(0.14, day * (1 - 0.5 * cloud) * (1 - 0.35 * storm));
    uniforms.uSunI.value = sunI;
    uniforms.uSunColor.value.setRGB(1, lerp(0.62, 0.96, smooth(0, 15, el)), lerp(0.4, 0.9, smooth(0, 15, el)));
    uniforms.uSkyZenith.value.copy(skyU.uZenith.value);
    uniforms.uSkyHorizon.value.copy(skyU.uHorizon.value);
    uniforms.uFogColor.value.copy(skyU.uHorizon.value);
    // bruma: humedad muy alta y rociones en temporal
    uniforms.uFogDensity.value = lerp(0.00035, 0.0038, smooth(88, 100, cur.humidity)) + storm * 0.0035;
    uniforms.uDeep.value.copy(colors.deepCalm).lerp(colors.deepStorm, storm);
    uniforms.uShallow.value.copy(colors.shallowCalm).lerp(colors.shallowStorm, storm);

    sun.position.copy(uniforms.uSunDir.value).multiplyScalar(100);
    sun.intensity = 2.4 * sunI;
    sun.color.copy(uniforms.uSunColor.value);
    hemi.intensity = 0.25 + 0.9 * day;
    hemi.color.copy(skyU.uZenith.value).lerp(new THREE.Color(1, 1, 1), 0.4);
    renderer.toneMappingExposure = lerp(1.6, 0.9, day);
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

  const up = new THREE.Vector3(0, 1, 0);
  const nrm = new THREE.Vector3();
  const qTarget = new THREE.Quaternion();
  const windVec = new THREE.Vector2();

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
    uniforms.uWind.value = cur.windSpeed;
    uniforms.uTime.value = time;
    uniforms.uHs.value = hsD;
    // fracción de espuma de Monahan & O'Muircheartaigh (1980): W = 3.84e-6 U^3.41
    // ...más la rotura del oleaje grande aunque el viento sea moderado
    const W = 3.84e-6 * Math.pow(cur.windSpeed, 3.41);
    uniforms.uFoam.value = Math.min(1.6, Math.max(Math.sqrt(W) * 11, smooth(2.5, 9, cur.hs) * 1.1));

    const { night } = updateAtmosphere();

    // boya: sigue la partícula de agua (arfada + deriva orbital); la inclinación
    // sale de la pendiente media bajo el casco
    const c = surfaceAt(0, 0);
    const r = 1.6;
    const hx1 = surfaceAt(r, 0).y, hx0 = surfaceAt(-r, 0).y, hz1 = surfaceAt(0, r).y, hz0 = surfaceAt(0, -r).y;
    nrm.set(-(hx1 - hx0) / (2 * r) * 1.3, 1, -(hz1 - hz0) / (2 * r) * 1.3).normalize();
    qTarget.setFromUnitVectors(up, nrm);
    buoyQuat.slerp(qTarget, 1 - Math.exp(-dt / 0.3));
    buoy.quaternion.copy(buoyQuat);
    buoy.position.set(c.x, c.y - 0.15, c.z);

    anemoAngle += dt * Math.min(cur.windSpeed * 2.2, 45);
    anemo.rotation.y = anemoAngle;
    vane.rotation.y = Math.atan2(-windVec.x, -windVec.y) + Math.PI - buoy.rotation.y;

    const flash = night && (time % 5) < 0.5 ? 1 : 0;
    lampMat.emissiveIntensity = flash * 4;
    lampLight.intensity = flash * 30;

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
    const tgt = new THREE.Vector3(buoy.position.x, buoy.position.y * 0.25 + 2, buoy.position.z);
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
    const lowY = 2.5 + hsD * 0.55;
    if (kind === "side") camera.position.set(t.x - wd.y * 30, lowY, t.z + wd.x * 30);
    else if (kind === "front") camera.position.set(t.x + wd.x * 34, lowY + 1, t.z + wd.y * 34);
    else if (kind === "top") camera.position.set(t.x + 0.1, 75 + hsD, t.z + 0.1);
    else if (kind === "far") camera.position.set(t.x - wd.y * 120, 22 + hsD, t.z + wd.x * 120);
  }

  return {
    setConditions(p, instant = false) {
      Object.assign(target, p);
      if (instant) Object.assign(cur, target);
    },
    setExaggeration(v) { target.ve = v; },
    // ángulo (grados) hacia el que mira la cámara, 0 = norte; para rotar la rosa
    cameraHeading() {
      const d = new THREE.Vector3().subVectors(controls.target, camera.position);
      return (Math.atan2(d.x, -d.z) / DEG + 360) % 360;
    },
    view,
  };
}
