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
// De pie, pies en y = 0, mirando a +z. armL está en +x (izquierda del personaje).
// Brazos: rotation.z > 0 levanta el izquierdo hacia el lado (el derecho con < 0);
// rotation.x < 0 los lleva hacia delante.
export function makePerson(o = {}) {
  const g = new THREE.Group();
  const skin = M(o.skin ?? 0xe2b08e, 0.6);
  const suit = M(o.suit ?? 0x1f2a44, 0.75);
  const trousers = o.trousers ? M(o.trousers, 0.8) : suit;
  const hair = M(o.hair ?? 0x4a3a2c, 0.95);
  const shoe = M(0x161616, 0.45);

  for (const s of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.72, 4, 10), trousers);
    leg.position.set(s * 0.1, 0.48, 0);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.26), shoe);
    foot.position.set(s * 0.1, 0.04, 0.05);
    g.add(leg, foot);
  }
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.4, 4, 14), suit);
  torso.scale.set(1.15, 1, 0.72);
  torso.position.y = 1.2;
  g.add(torso);
  if (o.tie) {
    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.12, 0.02), M(0xf4f4f2, 0.6));
    collar.position.set(0, 1.5, 0.128);
    const tie = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.34, 0.02), M(o.tie, 0.5));
    tie.position.set(0, 1.33, 0.138);
    g.add(collar, tie);
  }
  if (o.sash) { // banda en diagonal
    const sash = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.62, 0.02), M(o.sash, 0.5));
    sash.position.set(0, 1.24, 0.14);
    sash.rotation.z = 0.62;
    g.add(sash);
  }
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.12, 12), skin);
  neck.position.y = 1.63;
  const head = new THREE.Group();
  head.position.y = 1.75;
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.115, 24, 18), skin);
  skull.scale.y = 1.12;
  head.add(skull);
  const eyeMat = M(0x111111, 0.3);
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.013, 8, 6), eyeMat);
    eye.position.set(s * 0.042, 0.015, 0.105);
    head.add(eye);
  }
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), skin);
  nose.position.set(0, -0.01, 0.117);
  head.add(nose);
  if (o.hairStyle === "receding") { // entradas: pelo solo por los lados y la nuca
    const band = new THREE.Mesh(new THREE.SphereGeometry(0.123, 24, 12, 0, Math.PI * 2, 0.75, 0.85), hair);
    band.scale.y = 1.12; band.rotation.x = -0.55;
    head.add(band);
  } else {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.123, 24, 12, 0, Math.PI * 2, 0, 1.3), hair);
    cap.scale.y = 1.12; cap.rotation.x = -0.28;
    head.add(cap);
  }
  if (o.beard) {
    const beard = new THREE.Mesh(new THREE.SphereGeometry(0.1, 18, 12), M(o.beard, 0.95));
    beard.scale.set(1.08, 0.85, 0.85);
    beard.position.set(0, -0.06, 0.035);
    head.add(beard);
  }
  if (o.glasses) {
    const fr = M(0x222222, 0.3, 0.4);
    for (const s of [-1, 1]) {
      const lens = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.005, 6, 18), fr);
      lens.position.set(s * 0.045, 0.015, 0.112);
      head.add(lens);
    }
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.006, 0.006), fr);
    bridge.position.set(0, 0.02, 0.114);
    head.add(bridge);
  }
  let crown = null;
  if (o.crown) {
    crown = new THREE.Group();
    const gold = M(0xe0b23a, 0.3, 0.9);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.092, 0.07, 20, 1, true), gold);
    ring.material.side = THREE.DoubleSide;
    crown.add(ring);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.06, 6), gold);
      tip.position.set(Math.cos(a) * 0.095, 0.06, Math.sin(a) * 0.095);
      const gem = new THREE.Mesh(new THREE.SphereGeometry(0.01, 6, 4), M(i % 2 ? 0xc0182a : 0x1c4fc0, 0.2, 0.3));
      gem.position.set(Math.cos(a) * 0.101, 0, Math.sin(a) * 0.101);
      crown.add(tip, gem);
    }
    crown.position.set(0, 0.15, -0.01);
    crown.rotation.x = -0.12;
    head.add(crown);
  }
  g.add(neck, head);

  const arms = [];
  for (const s of [1, -1]) {
    const pivot = new THREE.Group();
    pivot.position.set(s * 0.255, 1.5, 0);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.5, 4, 10), suit);
    arm.position.y = -0.3;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8), skin);
    hand.position.y = -0.62;
    pivot.add(arm, hand);
    g.add(pivot);
    arms.push(pivot);
  }
  return { group: g, armL: arms[0], armR: arms[1], head, crown, skin, skinBase: skin.color.clone() };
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
  const vital = makePerson({ suit: 0xd9c9a3, trousers: 0x3d4b5e, hair: 0x2a1f16, beard: 0x2a1f16, skin: 0xc99872 });
  vital.group.position.set(2.6, 0.55, -0.7);
  vital.group.rotation.y = Math.PI / 2;
  vital.armL.rotation.x = -1.55;
  vital.armL.rotation.z = 0.15;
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
