// Quién está en alta mar: personajes (caricaturas en broma) y embarcaciones que
// sustituyen o acompañan a la boya. Todo con primitivas de three.js.
import * as THREE from "three";

const M = (color, rough = 0.7, metal = 0) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });

function textTexture(lines, { w = 1024, h = 160, bg = null, fg = "#fff", font = "700 104px 'Open Sans', Arial, sans-serif" } = {}) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d");
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
  g.textAlign = "center"; g.textBaseline = "middle";
  const rows = Array.isArray(lines) ? lines : [{ text: lines, fg, font }];
  rows.forEach((r, i) => {
    g.fillStyle = r.fg ?? fg; g.font = r.font ?? font;
    g.fillText(r.text, w / 2, r.y ?? h / 2 + 4 + i * 0);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ---------- personas ----------
// De pie, pies en y = 0, mirando a +z. armL/elbowL están en +x (izquierda del personaje).
// Hombro: rotation.x < 0 lleva el brazo hacia delante; rotation.z > 0 levanta el
// izquierdo hacia el lado (el derecho con < 0). Codo: con el brazo hacia delante,
// rotation.z dobla el antebrazo hacia dentro (izquierdo < 0, derecho > 0).
// Con o.face (foto recortada con alfa) la cabeza es un "cabezón" con la cara real.
const UP = new THREE.Vector3(0, 1, 0);
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
function limb(parent, a, b, r0, r1, mat, seg = 14) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, dir.length(), seg), mat);
  m.position.copy(a).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(UP, dir.normalize());
  parent.add(m);
  return m;
}
function ball(parent, p, r, mat, s = [1, 1, 1]) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), mat);
  m.position.copy(p);
  m.scale.set(...s);
  parent.add(m);
  return m;
}
function flat(parent, pts, mat, pos, rotX = -0.13) {
  const sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const m = new THREE.Mesh(new THREE.ShapeGeometry(sh), mat);
  m.position.copy(pos);
  m.rotation.x = rotX;
  parent.add(m);
  return m;
}
const GREEN = new THREE.Color(0x8dbb55), FACE_GREEN = new THREE.Color(0.62, 1, 0.5);

export function makePerson(o = {}) {
  const g = new THREE.Group();
  const suitColor = new THREE.Color(o.suit ?? 0x1f2a44);
  const skin = M(o.skin ?? 0xe2b08e, 0.55);
  const suit = M(suitColor, 0.8);
  const lapel = M(suitColor.clone().multiplyScalar(0.7), 0.45);
  const trousers = o.trousers ? M(o.trousers, 0.85) : suit;
  const shirt = M(o.shirt ?? 0xf3f3f0, 0.6);
  const shoeMat = M(0x101010, 0.3, 0.1);
  const hairMat = M(o.hair ?? 0x4a3a2c, 0.95);

  // piernas y zapatos
  for (const s of [-1, 1]) {
    const hip = V3(s * 0.1, 0.93, 0), knee = V3(s * 0.1, 0.5, 0.015), ankle = V3(s * 0.1, 0.09, 0);
    limb(g, hip, knee, 0.095, 0.072, trousers);
    ball(g, knee, 0.071, trousers);
    limb(g, knee, ankle, 0.07, 0.058, trousers);
    const shoe = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), shoeMat);
    shoe.scale.set(0.058, 0.085, 0.15);
    shoe.position.set(s * 0.1, 0.015, 0.04);
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.02, 0.3), shoeMat);
    sole.position.set(s * 0.1, 0.01, 0.04);
    g.add(shoe, sole);
  }
  // tronco: chaqueta torneada (más ancha de hombros que de cintura)
  const prof = [[0, 0.84], [0.16, 0.84], [0.175, 0.9], [0.168, 1.02], [0.178, 1.15], [0.2, 1.3], [0.215, 1.42], [0.205, 1.49], [0.15, 1.54], [0.07, 1.57], [0, 1.575]];
  const torso = new THREE.Mesh(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 36), suit);
  torso.scale.set(1.12, 1, 0.68);
  g.add(torso);
  // pechera: camisa en pico, corbata, solapas, botones y pañuelo
  flat(g, [[-0.075, 0.12], [0.075, 0.12], [0, -0.12]], shirt, V3(0, 1.41, 0.142));
  if (o.tie) {
    const tie = M(o.tie, 0.45);
    flat(g, [[-0.017, 0.095], [0.017, 0.095], [0.027, -0.09], [0, -0.115], [-0.027, -0.09]], tie, V3(0, 1.41, 0.146));
    ball(g, V3(0, 1.512, 0.13), 0.022, tie, [1, 0.8, 0.6]);
  }
  for (const s of [-1, 1]) {
    flat(g, [[0.07 * s, 0.125], [0.13 * s, 0.1], [0.09 * s, 0.0], [0.035 * s, -0.06], [0, -0.125]], lapel, V3(0, 1.41, 0.147 + 0.001 * s));
  }
  for (const y of [1.21, 1.1]) ball(g, V3(0, y, (y > 1.15 ? 0.127 : 0.121)), 0.012, M(0x0d0d0d, 0.3));
  if (o.pocket !== false) flat(g, [[-0.03, 0], [0.03, 0], [0.015, 0.025], [-0.01, 0.03]], shirt, V3(0.13, 1.38, 0.133), -0.05);
  if (o.sash) { // banda en diagonal, rojigualda
    const cols = [o.sash, 0xf1bf00, o.sash];
    cols.forEach((c, i) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.72, 0.012), M(c, 0.45));
      b.position.set((i - 1) * 0.02, 1.22, 0.15);
      b.rotation.set(-0.1, 0, 0.62);
      g.add(b);
    });
    const medal = ball(g, V3(-0.1, 1.08, 0.13), 0.03, M(0xe0b23a, 0.25, 0.9), [1, 1, 0.3]);
    medal.rotation.z = 0.3;
  }
  if (o.vest) { // chaleco salvavidas con bandas reflectantes
    const vp = [[0.185, 1.0], [0.192, 1.12], [0.214, 1.27], [0.236, 1.4], [0.232, 1.47], [0.19, 1.53], [0.12, 1.565]];
    const vest = new THREE.Mesh(new THREE.LatheGeometry(vp.map(([r, y]) => new THREE.Vector2(r, y)), 36), M(o.vest, 0.6));
    vest.scale.set(1.12, 1, 0.72);
    g.add(vest);
    for (const y of [1.12, 1.3]) {
      const r = y < 1.2 ? 0.194 : 0.222;
      const band = new THREE.Mesh(new THREE.TorusGeometry(r, 0.014, 6, 40), M(0xdfe3e6, 0.25, 0.6));
      band.rotation.x = Math.PI / 2;
      band.scale.set(1.12, 0.73, 1);
      band.position.y = y;
      g.add(band);
    }
  }
  // cuello
  limb(g, V3(0, 1.54, 0), V3(0, 1.68, 0.01), 0.058, 0.052, skin);
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.074, 0.05, 20, 1, true), shirt);
  collar.material.side = THREE.DoubleSide;
  collar.position.y = 1.585;
  g.add(collar);

  // cabeza
  const head = new THREE.Group();
  let faceMat = null, crown = null, R, top;
  if (o.face) {
    R = 0.19; const asp = o.faceAspect ?? 1.3;          // cabezón
    head.position.y = 1.62 + R * asp * 0.82;
    const base = new THREE.Mesh(new THREE.SphereGeometry(R, 32, 24), hairMat);
    base.scale.set(1, asp, 0.95);
    head.add(base);
    const tex = new THREE.TextureLoader().load(o.face);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const capGeo = new THREE.SphereGeometry(R * 1.012, 48, 36, Math.PI / 2 - 1.45, 2.9, 0.04, Math.PI - 0.08);
    const pa = capGeo.attributes.position, uv = capGeo.attributes.uv;
    for (let i = 0; i < pa.count; i++) uv.setXY(i, 0.5 + pa.getX(i) / (2 * R * 0.97), 0.5 + pa.getY(i) / (2 * R * 0.97));
    faceMat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.03, roughness: 0.7 });
    const cap = new THREE.Mesh(capGeo, faceMat);
    cap.scale.set(1, asp, 0.95);
    cap.renderOrder = 2;
    head.add(cap);
    top = R * asp;
  } else {
    R = 0.118;
    head.position.y = 1.77;
    const skull = new THREE.Mesh(new THREE.SphereGeometry(R, 28, 20), skin);
    skull.scale.set(0.95, 1.15, 1);
    head.add(skull);
    ball(head, V3(0, -0.075, 0.03), 0.07, skin, [1.05, 0.8, 1.1]);              // mandíbula
    ball(head, V3(0, -0.005, 0.118), 0.022, skin, [0.8, 1.2, 1]);              // nariz
    for (const s of [-1, 1]) {
      ball(head, V3(s * 0.112, 0, 0), 0.026, skin, [0.45, 1.3, 1]);           // orejas
      ball(head, V3(s * 0.04, 0.03, 0.098), 0.016, M(0xf4f1ea, 0.3));          // ojo
      ball(head, V3(s * 0.04, 0.03, 0.112), 0.008, M(0x2a2420, 0.2));          // iris
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.01, 0.012), hairMat);
      brow.position.set(s * 0.042, 0.058, 0.108);
      brow.rotation.z = -s * 0.12;
      head.add(brow);
    }
    const cap = new THREE.Mesh(new THREE.SphereGeometry(R * 1.04, 28, 14, 0, Math.PI * 2, 0, 1.35), hairMat);
    cap.scale.set(0.97, 1.15, 1.03);
    cap.rotation.x = -0.3;
    head.add(cap);
    if (o.beard) {
      const bm = M(o.beard, 0.95);
      ball(head, V3(0, -0.085, 0.045), 0.08, bm, [1.1, 0.85, 0.95]);
      ball(head, V3(0, -0.035, 0.1), 0.03, bm, [1.6, 0.45, 0.7]);           // bigote
    }
    top = R * 1.15;
  }
  if (o.crown) {
    crown = new THREE.Group();
    const gold = M(0xe0b23a, 0.3, 0.9);
    const cr = R * 0.72;
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(cr, cr * 0.93, R * 0.42, 24, 1, true), gold);
    ring.material.side = THREE.DoubleSide;
    crown.add(ring);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(R * 0.08, R * 0.3, 6), gold);
      tip.position.set(Math.cos(a) * cr, R * 0.33, Math.sin(a) * cr);
      const gem = new THREE.Mesh(new THREE.SphereGeometry(R * 0.05, 8, 6), M(i % 2 ? 0xc0182a : 0x1c4fc0, 0.2, 0.3));
      gem.position.set(Math.cos(a) * cr * 1.04, 0, Math.sin(a) * cr * 1.04);
      crown.add(tip, gem);
    }
    ball(crown, V3(0, R * 0.38, 0), R * 0.12, gold);
    crown.position.set(0, top * 0.86, -R * 0.08);
    crown.rotation.x = -0.15;
    head.add(crown);
  }
  g.add(head);

  // brazos con codo y manos con dedos
  const makeArm = (s) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(s * 0.235, 1.47, 0);
    ball(shoulder, V3(0, 0, 0), 0.07, suit);
    limb(shoulder, V3(0, 0, 0), V3(0, -0.3, 0), 0.068, 0.056, suit);
    const elbow = new THREE.Group();
    elbow.position.y = -0.3;
    shoulder.add(elbow);
    ball(elbow, V3(0, 0, 0), 0.056, suit);
    limb(elbow, V3(0, 0, 0), V3(0, -0.255, 0), 0.054, 0.047, suit);
    limb(elbow, V3(0, -0.25, 0), V3(0, -0.272, 0), 0.043, 0.043, shirt);   // puño
    const hand = new THREE.Group();
    hand.position.y = -0.28;
    elbow.add(hand);
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.085, 0.075), skin);
    palm.position.y = -0.045;
    hand.add(palm);
    for (let i = 0; i < 4; i++) {
      const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.0105, 0.05 - Math.abs(i - 1.5) * 0.008, 3, 6), skin);
      f.position.set(0, -0.115, -0.027 + i * 0.018);
      f.rotation.x = 0.12;
      f.rotation.z = -s * 0.25;
      hand.add(f);
    }
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.035, 3, 6), skin);
    thumb.position.set(-s * 0.012, -0.035, 0.045);
    thumb.rotation.x = -0.6;
    hand.add(thumb);
    shoulder.rotation.z = s * 0.07;
    g.add(shoulder);
    return { shoulder, elbow };
  };
  const L = makeArm(1), Rr = makeArm(-1);
  const skinBase = skin.color.clone();
  return {
    group: g, armL: L.shoulder, armR: Rr.shoulder, elbowL: L.elbow, elbowR: Rr.elbow, head, crown, skin, skinBase,
    // mareo: la piel (y la foto) se tiñen de verde
    setSick(k) {
      skin.color.copy(skinBase).lerp(GREEN, k * 0.8);
      if (faceMat) faceMat.color.setRGB(1, 1, 1).lerp(FACE_GREEN, k * 0.75);
    },
  };
}

// ---------- buque oceanográfico tipo Hespérides (A-33) ----------
// Eslora 82,5 m, manga 14,3 m. Proa hacia +x local, estribor hacia +z.
export function buildShip() {
  const g = new THREE.Group();
  const red = M(0xb3221f, 0.55), white = M(0xf0f0ec, 0.5), deckMat = M(0x5d6268, 0.85);
  const dark = M(0x1a2026, 0.25, 0.3), black = M(0x141414, 0.6), orange = M(0xff6a13, 0.5), yellow = M(0xe0a800, 0.5);
  const L = 82.5, B = 14.3, KEEL = -4.6, DECK = 4.2;

  const sh = new THREE.Shape();
  sh.moveTo(-L / 2, -B / 2 + 1.2);
  sh.quadraticCurveTo(-L / 2, -B / 2, -L / 2 + 1.5, -B / 2);
  sh.lineTo(10, -B / 2);
  sh.quadraticCurveTo(33, -B / 2 + 0.4, L / 2, 0);
  sh.quadraticCurveTo(33, B / 2 - 0.4, 10, B / 2);
  sh.lineTo(-L / 2 + 1.5, B / 2);
  sh.quadraticCurveTo(-L / 2, B / 2, -L / 2, B / 2 - 1.2);
  sh.closePath();
  const hullGeo = new THREE.ExtrudeGeometry(sh, { depth: DECK - KEEL, bevelEnabled: false, curveSegments: 18 });
  hullGeo.rotateX(-Math.PI / 2);
  hullGeo.translate(0, KEEL, 0);
  g.add(new THREE.Mesh(hullGeo, red));
  const deckGeo = new THREE.ShapeGeometry(sh, 18);
  deckGeo.rotateX(-Math.PI / 2);
  deckGeo.translate(0, DECK + 0.02, 0);
  g.add(new THREE.Mesh(deckGeo, deckMat));
  // castillo de proa
  const fc = new THREE.Mesh(new THREE.BoxGeometry(16, 1.6, B - 1.2), red);
  fc.position.set(22, DECK + 0.8, 0);
  g.add(fc);

  const box = (w, h, d, x, y, z, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); g.add(m); return m; };
  // superestructura blanca en tres alturas, puente arriba
  box(28, 2.8, 12, 8, DECK + 1.4, 0, white);
  box(20, 2.6, 11.4, 11, DECK + 2.8 + 1.3, 0, white);
  box(9, 2.4, 13.6, 17, DECK + 5.4 + 1.2, 0, white);
  box(0.12, 0.9, 13, 21.56, DECK + 6.75, 0, dark);           // ventanas del puente
  for (const s of [-1, 1]) {
    box(26, 0.45, 0.06, 8, DECK + 1.7, s * 6.03, dark);       // portillos
    box(18, 0.45, 0.06, 11, DECK + 4.4, s * 5.73, dark);
    const boat = new THREE.Mesh(new THREE.CapsuleGeometry(0.9, 4.2, 4, 12), orange);
    boat.rotation.z = Math.PI / 2;
    boat.position.set(2, DECK + 3.4, s * 6.6);
    g.add(boat);
  }
  // chimenea y mástil con radares
  box(5, 5.2, 3.6, 0, DECK + 5.4 + 2.6, 0, white);
  box(5.05, 0.9, 3.65, 0, DECK + 10.5, 0, black);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 9, 10), white);
  mast.position.set(16, DECK + 7.8 + 4.5, 0);
  g.add(mast);
  box(0.4, 0.3, 4.5, 16, DECK + 14, 0, white);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.9, 16, 12), white);
  dome.position.set(16, DECK + 16.6, 0);
  g.add(dome);
  box(0.2, 0.15, 3.4, 16.2, DECK + 15.3, 0, black);
  // pórtico de popa y grúa
  const cyl = (a, b, r, mat) => {
    const dir = new THREE.Vector3().subVectors(b, a);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, dir.length(), 10), mat);
    m.position.copy(a).addScaledVector(dir, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    g.add(m);
  };
  for (const s of [-1, 1]) cyl(new THREE.Vector3(-38.5, DECK, s * 4), new THREE.Vector3(-40.5, DECK + 7.5, s * 4), 0.35, red);
  cyl(new THREE.Vector3(-40.5, DECK + 7.5, -4.3), new THREE.Vector3(-40.5, DECK + 7.5, 4.3), 0.4, red);
  cyl(new THREE.Vector3(-14, DECK, -5), new THREE.Vector3(-14, DECK + 3.5, -5), 0.5, yellow);
  cyl(new THREE.Vector3(-14, DECK + 3.5, -5), new THREE.Vector3(-26, DECK + 7, -3), 0.3, yellow);
  box(6, 2.6, 2.5, -24, DECK + 1.3, 3.2, M(0x2f6eb5, 0.6));   // contenedores laboratorio
  box(6, 2.6, 2.5, -24, DECK + 1.3, -0.2, M(0xe8e8e8, 0.6));
  // nombre y numeral
  const nameTex = textTexture("HESPÉRIDES");
  const numTex = textTexture("A-33", { font: "800 120px 'Open Sans', Arial, sans-serif" });
  for (const s of [-1, 1]) {
    const name = new THREE.Mesh(new THREE.PlaneGeometry(12, 1.9), new THREE.MeshBasicMaterial({ map: nameTex, transparent: true }));
    name.position.set(-2, DECK - 1.5, s * (B / 2 + 0.05));
    if (s < 0) name.rotation.y = Math.PI;
    const num = new THREE.Mesh(new THREE.PlaneGeometry(7, 1.1), new THREE.MeshBasicMaterial({ map: numTex, transparent: true }));
    num.position.set(-28, DECK - 1.6, s * (B / 2 + 0.05));
    if (s < 0) num.rotation.y = Math.PI;
    g.add(name, num);
  }
  return { group: g, L, B };
}

// ---------- balsa de troncos (La Balsa, Vital Alsar, 1970) ----------
// Proa hacia +x local; navega con el viento de popa.
export function buildBalsa() {
  const g = new THREE.Group();
  const logMat = M(0x9a7b55, 0.95), bamboo = M(0xc8b07a, 0.9), thatch = M(0xa88f52, 1);
  const lens = [8.5, 9.5, 10, 10.5, 10, 9.5, 8.5];
  lens.forEach((len, i) => {
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.3, len, 12), logMat);
    log.rotation.z = Math.PI / 2;
    log.position.set(0, 0.05, (i - 3) * 0.62);
    g.add(log);
  });
  for (const x of [-3.2, 0, 3.2]) {
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 4.6, 8), bamboo);
    beam.rotation.x = Math.PI / 2;
    beam.position.set(x, 0.42, 0);
    g.add(beam);
  }
  const deck = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.06, 3.6), bamboo);
  deck.position.set(-0.4, 0.52, 0);
  g.add(deck);
  // cabaña
  const hut = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.5, 2.0), bamboo);
  hut.position.set(-2.1, 1.3, 0);
  g.add(hut);
  for (const s of [-1, 1]) {
    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.08, 1.4), thatch);
    roof.position.set(-2.1, 2.3, s * 0.52);
    roof.rotation.x = s * 0.6;
    g.add(roof);
  }
  // mástil bípode, verga y vela cuadra
  const cyl = (a, b, r, mat) => {
    const dir = new THREE.Vector3().subVectors(b, a);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, dir.length(), 8), mat);
    m.position.copy(a).addScaledVector(dir, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    g.add(m);
  };
  for (const s of [-1, 1]) cyl(new THREE.Vector3(0.6, 0.5, s * 1.5), new THREE.Vector3(0.6, 7.4, 0), 0.09, bamboo);
  cyl(new THREE.Vector3(0.75, 6.9, -2.3), new THREE.Vector3(0.75, 6.9, 2.3), 0.07, bamboo);
  const sailGeo = new THREE.PlaneGeometry(4.3, 4.6, 10, 10);
  const sp = sailGeo.attributes.position;
  for (let i = 0; i < sp.count; i++) { // embolsada hacia proa
    const u = sp.getX(i) / 2.15, v = sp.getY(i) / 2.3;
    sp.setZ(i, 0.7 * (1 - u * u) * (1 - v * v));
  }
  sailGeo.computeVertexNormals();
  sailGeo.rotateY(Math.PI / 2);
  const sailTex = textTexture([{ text: "LA BALSA", fg: "#9b2a1f", font: "800 150px Georgia, serif", y: 512 }], { w: 1024, h: 1024, bg: "#efe2c4" });
  // una textura por cara, para que el letrero no se lea al revés desde popa
  const sailBackTex = sailTex.clone();
  sailBackTex.wrapS = THREE.RepeatWrapping;
  sailBackTex.repeat.x = -1;
  sailBackTex.offset.x = 1;
  for (const [side, map] of [[THREE.FrontSide, sailTex], [THREE.BackSide, sailBackTex]]) {
    const sail = new THREE.Mesh(sailGeo, new THREE.MeshStandardMaterial({ map, roughness: 0.95, side }));
    sail.position.set(0.85, 4.55, 0);
    g.add(sail);
  }
  // espadilla (remo de gobierno)
  cyl(new THREE.Vector3(-4.6, 1.2, 0), new THREE.Vector3(-7.4, -0.5, 0), 0.07, bamboo);
  // Vital, de pie a proa, señalando el horizonte
  const vital = makePerson({ suit: 0xd9c9a3, trousers: 0x3d4b5e, shirt: 0xd9c9a3, pocket: false, hair: 0x2a1f16, beard: 0x2a1f16, skin: 0xc99872 });
  vital.group.position.set(2.6, 0.55, -0.7);
  vital.group.rotation.y = Math.PI / 2;
  vital.armL.rotation.set(-1.5, 0, 0.1);
  vital.elbowR.rotation.x = -0.35;
  g.add(vital.group);
  return { group: g, person: vital };
}

// ---------- balsa salvavidas con náufrago ----------
export function buildLiferaft(personOpts) {
  const g = new THREE.Group();
  const orange = M(0xff5a12, 0.6);
  for (const [y, r] of [[0.12, 0.3], [0.62, 0.26]]) {
    const tube = new THREE.Mesh(new THREE.TorusGeometry(1.15, r, 14, 40), orange);
    tube.rotation.x = Math.PI / 2;
    tube.position.y = y;
    g.add(tube);
  }
  const tape = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.27, 4, 40, Math.PI * 2), M(0xe8e8e8, 0.3, 0.2));
  tape.scale.set(1, 1, 0.12);
  tape.rotation.x = Math.PI / 2;
  tape.position.y = 0.88;
  g.add(tape);
  const floor = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 0.06, 32), M(0x2c2c2c, 0.9));
  floor.position.y = -0.02;
  g.add(floor);
  // cartel de socorro en un palo
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.9, 6), M(0x8a6a44, 0.9));
  stick.position.set(0.95, 1.2, 0.45);
  g.add(stick);
  const signTex = textTexture([
    { text: "SOS", fg: "#c0182a", font: "800 230px 'Open Sans', Arial, sans-serif", y: 190 },
    { text: "¿alguien tiene cobertura?", fg: "#2c3e50", font: "600 62px 'Open Sans', Arial, sans-serif", y: 400 },
  ], { w: 1024, h: 512, bg: "#f7f3e8" });
  for (const s of [1, -1]) {
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.55), new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.8 }));
    sign.position.set(0.95, 2.05, 0.45 + s * 0.012);
    if (s < 0) sign.rotation.y = Math.PI;
    g.add(sign);
  }
  const person = makePerson(personOpts);
  person.group.position.set(-0.15, 0.02, 0);
  g.add(person.group);
  return { group: g, person };
}

// ---------- cayuco (piragua de madera pintada a franjas, con fueraborda) ----------
// Proa hacia +x local, estribor hacia +z. Eslora 14 m, manga 2,6 m.
export function buildCayuco(personOpts) {
  const g = new THREE.Group();
  const L = 14, B = 2.6, NX = 56, NT = 18;
  const half = L / 2;
  const beam = (x) => (B / 2) * Math.max(0.02, 1 - Math.abs(x / half) ** 2.4);
  const sheer = (x) => 0.85 + 0.85 * Math.abs(x / half) ** 4;          // proa y popa levantadas
  const keel = (x) => -0.38 + 0.45 * Math.abs(x / half) ** 3;
  // franjas pintadas (de la regala hacia abajo) y obra viva alquitranada
  const colorAt = (y, top) => {
    const d = y - top;  // negativo hacia abajo
    for (const [lim, c] of [[-0.12, 0x1f5fbf], [-0.24, 0xf2c200], [-0.36, 0xd62e2e], [-0.48, 0x1e9a4b], [-0.62, 0xf3efe6]]) if (d > lim) return new THREE.Color(c);
    return new THREE.Color(y > 0.02 ? 0x2b6fb3 : 0x1b1b1b);
  };
  const pos = [], col = [], idx = [];
  for (let i = 0; i <= NX; i++) {
    const x = -half + (i / NX) * L;
    const b = beam(x), top = sheer(x), bot = keel(x);
    for (let j = 0; j <= NT; j++) {
      const th = -Math.PI / 2 + (j / NT) * Math.PI;
      const y = top - (top - bot) * Math.cos(th) ** 0.8;
      pos.push(x, y, b * Math.sin(th));
      const c = colorAt(y, top);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < NX; i++) for (let j = 0; j < NT; j++) {
    const a = i * (NT + 1) + j, b2 = a + NT + 1;
    idx.push(a, b2, a + 1, b2, b2 + 1, a + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const outside = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.FrontSide }));
  const inside = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x7a5a3a, roughness: 0.95, side: THREE.BackSide }));
  g.add(outside, inside);
  // máscara: el mar no se dibuja dentro del casco (stencil), para que no "entre" el agua
  const plan = [];
  for (let i = 0; i <= 40; i++) { const x = -half + (i / 40) * L; plan.push(new THREE.Vector2(x, beam(x) * 0.97)); }
  for (let i = 40; i >= 0; i--) { const x = -half + (i / 40) * L; plan.push(new THREE.Vector2(x, -beam(x) * 0.97)); }
  const capGeo = new THREE.ShapeGeometry(new THREE.Shape(plan));
  capGeo.rotateX(-Math.PI / 2);
  capGeo.translate(0, 0.84, 0);
  const cap = new THREE.Mesh(capGeo, new THREE.MeshBasicMaterial({
    colorWrite: false, depthWrite: false, side: THREE.DoubleSide,
    stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
  }));
  cap.renderOrder = -10;
  g.add(cap);
  // regala, bancos y fondo
  const wood = M(0x8a6a44, 0.9), darkWood = M(0x5e4128, 0.95);
  for (let k = 0; k < 6; k++) {
    const x = -4.6 + k * 1.9;
    const th = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, beam(x) * 2 - 0.08), wood);
    th.position.set(x, sheer(x) - 0.28, 0);
    g.add(th);
  }
  const floor = new THREE.Mesh(new THREE.BoxGeometry(L * 0.72, 0.04, 1.1), darkWood);
  floor.position.y = -0.27;
  g.add(floor);
  // motor fueraborda en popa, con caña
  const motorX = -half + 1.1;
  const engine = new THREE.Group();
  engine.position.set(motorX, sheer(motorX) + 0.05, 0);
  const cowl = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.55, 0.36), M(0x2b2f36, 0.35, 0.3));
  cowl.position.y = 0.3;
  const capTop = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), M(0x2b2f36, 0.35, 0.3));
  capTop.scale.set(1, 0.5, 0.8);
  capTop.position.y = 0.57;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.3, 10), M(0x3a3f46, 0.4, 0.5));
  shaft.position.set(-0.05, -0.55, 0);
  const tiller = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.85, 8), M(0x111111, 0.5));
  tiller.rotation.z = Math.PI / 2 - 0.25;
  tiller.position.set(0.55, 0.2, 0.12);
  engine.add(cowl, capTop, shaft, tiller);
  g.add(engine);
  // garrafas de combustible
  [[-3.6, 0.35, 0xf2c200], [-3.2, -0.35, 0x1f5fbf], [-2.7, 0.3, 0xf2c200]].forEach(([x, z, c]) => {
    const can = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, 0.22), M(c, 0.5));
    can.position.set(x, -0.04, z);
    can.rotation.y = x;
    g.add(can);
  });
  // banderita a proa
  const bowX = half - 1.0;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.4, 6), wood);
  pole.position.set(bowX, sheer(bowX) + 0.6, 0);
  const fc = document.createElement("canvas"); fc.width = 96; fc.height = 64;
  const fg = fc.getContext("2d");
  fg.fillStyle = "#aa151b"; fg.fillRect(0, 0, 96, 64);
  fg.fillStyle = "#f1bf00"; fg.fillRect(0, 16, 96, 32);
  const ft = new THREE.CanvasTexture(fc); ft.colorSpace = THREE.SRGBColorSpace;
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.4, 6, 1), new THREE.MeshStandardMaterial({ map: ft, side: THREE.DoubleSide, roughness: 0.8 }));
  flag.position.set(bowX - 0.31, sheer(bowX) + 1.1, 0);
  g.add(pole, flag);
  // el patrón, de pie a popa con la mano en la caña
  const person = makePerson(personOpts);
  person.group.position.set(motorX + 1.15, -0.25, 0.05);
  person.group.rotation.y = Math.PI / 2;  // mira a proa
  person.armR.rotation.set(-0.5, 0, -0.25);
  person.elbowR.rotation.x = -0.6;
  person.armL.rotation.z = 0.25;
  g.add(person.group);
  return { group: g, person, flag };
}
