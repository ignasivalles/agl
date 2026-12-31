import { createScene, sunPosition } from "./scene.js?v=5";
import { t as T, applyStatic, setLang } from "./i18n.js?v=4";
import { loadForecast, archiveSky, FC_KEYS } from "./forecast.js?v=5";

// ---------------- utilidades ----------------
const $ = (s, el = document) => el.querySelector(s);
const HOUR = 3600e3;
const STALE_MS = 3 * HOUR;
const num = (v, d = 1) => (v == null || Number.isNaN(v) ? "—" : v.toLocaleString(T("locale"), { minimumFractionDigits: d, maximumFractionDigits: d }));
let fDay, fHM, fShort, fYear;
function makeFormats() {
  const L = T("locale"), o = { timeZone: "UTC" };
  fDay = new Intl.DateTimeFormat(L, { ...o, weekday: "short", day: "numeric", month: "short" });
  fHM = new Intl.DateTimeFormat(L, { ...o, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  fShort = new Intl.DateTimeFormat(L, { ...o, day: "numeric", month: "short" });
  fYear = new Intl.DateTimeFormat(L, { ...o, day: "numeric", month: "short", year: "numeric" });
}
makeFormats();
applyStatic();
const when = (ms) => `${fDay.format(ms)} · ${fHM.format(ms)} UTC`;
const cardinal = (deg) => (deg == null ? "—" : T("compass")[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16]);
const BEAUFORT = [0.3, 1.6, 3.4, 5.5, 8.0, 10.8, 13.9, 17.2, 20.8, 24.5, 28.5, 32.7, Infinity];
// límites de cada fuerza Beaufort en nudos (para el rótulo de la escala)
const BF_KN = [0, 1, 4, 7, 11, 17, 22, 28, 34, 41, 48, 56, 64];
const beaufort = (u) => BEAUFORT.findIndex((lim) => u < lim);
const DOUGLAS = [0.001, 0.1, 0.5, 1.25, 2.5, 4, 6, 9, 14, Infinity];
const dgName = (k) => T("douglas")[k];
const douglas = (h) => DOUGLAS.findIndex((lim) => h < lim);
const doy = (ms) => { const d = new Date(ms); return Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5); };
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

async function getJSON(url) {
  const r = await fetch(`${url}?v=${Math.floor(Date.now() / 60000)}`);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
}

// ---------------- estado ----------------
const state = { data: null, obsTimes: [], times: [], nObs: 0, fc: null, fcMap: null, clim: null, latest: null, rangeH: 168, view: [], sel: -1, live: true, year: "", ve: 2 };
const lastObs = () => state.nObs - 1;
const isFuture = (i) => i >= state.nObs;
const fcVal = (k, i) => state.fc?.[k]?.[i] ?? null;

// Une observaciones y previsión: los tiempos de la boya y, detrás, las horas futuras del
// modelo (solo en la vista reciente). state.fc[k][i] es el valor del modelo en state.times[i].
function mergeForecast() {
  state.times = state.obsTimes.slice();
  state.nObs = state.times.length;
  state.fc = null;
  if (state.year || !state.fcMap || !state.nObs) return;
  const last = state.times[state.nObs - 1];
  const future = [...state.fcMap.keys()].filter((t) => t > last).sort((a, b) => a - b);
  state.times.push(...future);
  state.fc = {};
  for (const k of FC_KEYS) state.fc[k] = state.times.map((t) => state.fcMap.get(t)?.[k] ?? null);
}
// cielo del modelo (nubosidad y humedad): la humedad de la boya marca casi siempre ~100 %
// (sensor saturado), así que solo se usa si no hay modelo
function skyAt(t) {
  const r = state.fcMap?.get(t);
  if (r?.cloud != null) return { cloud: r.cloud, rh: r.humidity };
  return archiveSky(t, () => { if (state.sel >= 0) applySelection(); });
}

const C = { wave: "#1f77b4", wind: "#ff7f0e", air: "#d62728", text: "#2c3e50" };
const CHARTS = [
  { id: "waves", host: "charts", title: "c.waves", unit: "m", zero: true, clim: "hm0", arrows: { key: "wave_dir", color: C.wave },
    series: [{ key: "hm0", label: "Hs", color: C.wave }, { key: "hmax", label: "Hmax", color: C.wave, dash: true }] },
  { id: "wind", host: "charts", title: "c.wind", unit: "m/s", zero: true, clim: "wind_speed", arrows: { key: "wind_dir", color: C.wind },
    series: [{ key: "wind_speed", label: "s.speed", color: C.wind }] },
  { id: "pressure", host: "charts", title: "c.pressure", unit: "hPa", clim: "pressure", series: [{ key: "pressure", label: "s.pressure", color: C.text }] },
  { id: "airt", host: "charts", title: "c.airt", unit: "°C", clim: "air_temp", series: [{ key: "air_temp", label: "s.air", color: C.air }] },
  { id: "tp", host: "chartsMore", title: "c.tp", unit: "s", series: [{ key: "tp", label: "Tp", color: C.wave }, { key: "tm02", label: "Tm02", color: C.wave, dash: true }] },
  { id: "sst", host: "chartsMore", title: "c.sst", unit: "°C", clim: "water_temp", series: [{ key: "water_temp", label: "s.water", color: C.wave }] },
  { id: "sal", host: "chartsMore", title: "c.sal", unit: "", clim: "salinity", series: [{ key: "salinity", label: "s.salinity", color: C.text }] },
  { id: "hum", host: "chartsMore", title: "c.hum", unit: "%", clim: "humidity", series: [{ key: "humidity", label: "s.humidity", color: C.text }] },
  { id: "oxy", host: "chartsMore", title: "c.oxy", unit: "µmol/kg", clim: "oxygen", series: [{ key: "oxygen", label: "s.oxygen", color: C.text }] },
  { id: "bat", host: "chartsMore", title: "c.bat", unit: "V", series: [{ key: "battery", label: "s.battery", color: C.text }] },
];

function valueAt(key, i, maxAge = STALE_MS) {
  if (i >= 0 && isFuture(i)) { const v = fcVal(key, i); return v == null ? null : { v, t: state.times[i], fc: true }; }
  const arr = state.data?.[key];
  if (!arr || i < 0) return null;
  const t0 = state.times[i];
  for (let j = i; j >= 0 && t0 - state.times[j] <= maxAge; j--) if (arr[j] != null) return { v: arr[j], t: state.times[j] };
  return null;
}
function lastKnown(key, i) {
  i = Math.min(i, lastObs());
  const arr = state.data?.[key];
  if (arr) for (let j = i; j >= 0; j--) if (arr[j] != null) return { v: arr[j], t: state.times[j] };
  const l = state.latest?.values?.[key];
  return l ? { v: l.value, t: Date.parse(l.time) } : null;
}
function climAt(key, t) {
  const c = state.clim?.vars?.[key];
  if (!c) return null;
  const k = Math.min(365, doy(t)) - 1;
  return c.mean[k] == null ? null : { mean: c.mean[k], p10: c.p10[k], p90: c.p90[k] };
}

// ---------------- escena ----------------
const scene = createScene($("#scene"));
// quién está en alta mar (se recuerda en el navegador)
const avatarSel = $("#avatar");
try {
  const saved = new URLSearchParams(location.search).get("av") || localStorage.getItem("agl-avatar");
  if (saved && [...avatarSel.options].some((o) => o.value === saved)) avatarSel.value = saved;
} catch {}
scene.setAvatar(avatarSel.value);
avatarSel.addEventListener("change", () => {
  scene.setAvatar(avatarSel.value);
  try { localStorage.setItem("agl-avatar", avatarSel.value); } catch {}
});
document.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => scene.view(b.dataset.view)));
const veTitle = () => { $("#veBtn").title = T(state.ve === 2 ? "ve.on" : "ve.off"); };
$("#veBtn").addEventListener("click", () => {
  state.ve = state.ve === 2 ? 1 : 2;
  $("#veBtn").textContent = `×${state.ve}`;
  veTitle();
  scene.setExaggeration(state.ve);
});
veTitle();
document.querySelectorAll("[data-lang]").forEach((b) => b.addEventListener("click", () => {
  if (!setLang(b.dataset.lang)) return;
  makeFormats();
  veTitle();
  if (!state.data) return;
  buildCharts();
  refreshAll();
  renderStatus();
  renderFoot();
}));

(() => {
  const g = $(".c-ticks");
  for (let a = 0; a < 360; a += 22.5) {
    const r1 = a % 90 === 0 ? 44 : 48, rad = (a * Math.PI) / 180;
    const l = document.createElementNS("http://www.w3.org/2000/svg", "line");
    l.setAttribute("x1", Math.sin(rad) * r1); l.setAttribute("y1", -Math.cos(rad) * r1);
    l.setAttribute("x2", Math.sin(rad) * 52); l.setAttribute("y2", -Math.cos(rad) * 52);
    g.appendChild(l);
  }
})();
let arrowWave = 0, arrowWind = 0;
(function compassLoop() {
  $("#compassRot").setAttribute("transform", `rotate(${-scene.cameraHeading()})`);
  $("#arrWave").setAttribute("transform", `rotate(${arrowWave + 180})`);
  $("#arrWind").setAttribute("transform", `rotate(${arrowWind + 180})`);
  requestAnimationFrame(compassLoop);
})();

let firstView = true;
function applySelection(instant = false) {
  const i = state.sel;
  if (i < 0) return;
  const t = state.times[i];
  const g = (k) => valueAt(k, i);
  const hs = g("hm0"), wd = g("wave_dir"), ws = g("wind_speed"), wdir = g("wind_dir");
  // sin Tp (antes de 2017 solo hay Tm02): Tp ≈ 1,3·Tm02 (espectro tipo JONSWAP)
  const tm = g("tm02"), tp = g("tp") ?? (tm ? { v: tm.v * 1.3, t: tm.t } : null);
  const cond = {
    hs: hs?.v ?? 1, tp: tp?.v ?? 8, waveDir: wd?.v ?? wdir?.v ?? 300,
    windSpeed: ws?.v ?? 4, windDir: wdir?.v ?? wd?.v ?? 300,
    pressure: g("pressure")?.v ?? 1015, date: new Date(t),
  };
  const sky = skyAt(t);
  cond.cloud = sky?.cloud ?? -1;
  cond.humidity = sky?.rh ?? g("humidity")?.v ?? 80;
  scene.setConditions(cond, instant);
  if (firstView) { scene.view("side"); firstView = false; }
  arrowWave = cond.waveDir; arrowWind = cond.windDir;

  const el = (sunPosition(new Date(t)).elevation * 180) / Math.PI;
  $("#hudTime").textContent = (isFuture(i) ? `${T("fc")} · ` : "") + when(t) + (el < -6 ? ` · ${T("night")}` : "");
  const words = $("#hudWords");
  words.replaceChildren();
  words.append(h("b", null, hs ? T("seaWords")(dgName(douglas(cond.hs))) : T("noWaves")), h("br"),
    document.createTextNode(!ws ? T("noWind") : beaufort(cond.windSpeed) === 0 ? T("calmWind") : T("windFrom")(cardinal(cond.windDir), beaufort(cond.windSpeed))));

  const pos = state.view.indexOf(i);
  if (pos >= 0) $("#slider").value = pos;
  $("#live").classList.toggle("on", state.live);
  renderNow();
  drawSelectionLines();
}

function select(i, { live = false, instant = false } = {}) {
  state.sel = i;
  state.live = live;
  applySelection(instant);
  const hash = live ? "" : `#t=${new Date(state.times[i]).toISOString().slice(0, 16)}Z`;
  if (location.hash !== hash) history.replaceState(null, "", hash || location.pathname + location.search);
}
function hashIndex() {
  const m = location.hash.match(/t=([\dT:\-]+Z?)/);
  if (!m) return -1;
  const t = Date.parse(m[1].endsWith("Z") ? m[1] : m[1] + "Z");
  if (Number.isNaN(t)) return -1;
  let best = -1, bd = Infinity;
  state.times.forEach((x, i) => { const d = Math.abs(x - t); if (d < bd) { bd = d; best = i; } });
  return bd <= 3 * HOUR ? best : -1;
}

// ---------------- bloques "ahora" ----------------
function scaleBar(n, filled, color, left, right) {
  const wrap = document.createDocumentFragment();
  const bar = h("div", "scale");
  for (let k = 0; k < n; k++) { const s = h("i"); if (k <= filled) s.style.background = color; bar.appendChild(s); }
  const cap = h("div", "scale-cap");
  cap.append(h("b", null, left), h("span", null, right));
  wrap.append(bar, cap);
  return wrap;
}
function gauge(key, v, t, unit) {
  const c = climAt(key, t);
  if (!c || v == null) return null;
  const span = c.p90 - c.p10, lo = c.p10 - span * 0.75, hi = c.p90 + span * 0.75;
  const pct = (x) => `${Math.max(0, Math.min(100, ((x - lo) / (hi - lo)) * 100))}%`;
  const frag = document.createDocumentFragment();
  const g = h("div", "gauge");
  const band = h("span", "band"); band.style.left = pct(c.p10); band.style.width = `calc(${pct(c.p90)} - ${pct(c.p10)})`;
  const dot = h("span", "dot"); dot.style.left = pct(v);
  dot.style.background = v > c.p90 ? C.air : v < c.p10 ? C.wave : C.text;
  g.append(band, dot);
  const cap = h("div", "scale-cap");
  const d = Math.abs(span) < 5 ? 1 : 0;
  cap.append(h("span", null, `${T("clim")} ${num(c.p10, d)}–${num(c.p90, d)} ${unit}`), h("b", null, v > c.p90 ? "> P90" : v < c.p10 ? "< P10" : ""));
  frag.append(g, cap);
  return frag;
}

function renderNow() {
  const i = state.sel, t = state.times[i];
  const host = $("#now");
  host.replaceChildren();
  const pick = (k) => { const now = valueAt(k, i); if (now || isFuture(i)) return now ? { ...now, old: false } : null; const lk = lastKnown(k, i); return lk ? { ...lk, old: true } : null; };

  const block = (title, main, unit, digits, secParts, extra) => {
    const b = h("div", "blk" + (main?.old ? " old" : ""));
    b.appendChild(h("h3", null, title));
    const big = h("div", "big", main ? num(main.v, digits) : "—");
    big.appendChild(h("small", null, unit));
    b.appendChild(big);
    const sec = h("div", "sec");
    secParts.filter(Boolean).forEach((p, k) => {
      if (k) sec.appendChild(h("span", null, " · "));
      sec.appendChild(document.createTextNode(p));
    });
    b.appendChild(sec);
    if (main?.old) b.appendChild(h("div", "when", T("lastReading")(fShort.format(main.t))));
    if (extra) b.appendChild(extra);
    host.appendChild(b);
  };

  const hs = pick("hm0"), hmax = pick("hmax"), wd = pick("wave_dir");
  const tpR = pick("tp"), tm = pick("tm02");
  const tp = tpR && !tpR.old ? tpR : tm && !tm.old ? { v: tm.v, old: false, tm02: true } : tpR;
  const dg = hs ? douglas(hs.v) : -1;
  block(T("blk.sea"), hs, "m", 1, [
    hmax && !hmax.old ? `Hmax ${num(hmax.v, 1)} m` : null,
    tp && !tp.old ? (tp.tm02 ? `Tm02 ${num(tp.v, 0)} s` : `${num(tp.v, 0)} s`) : null,
    wd && !wd.old ? T("from")(cardinal(wd.v)) : null,
  ], hs ? scaleBar(10, dg, C.wave, dgName(dg), `Douglas ${dg}`) : null);

  const ws = pick("wind_speed"), wdir = pick("wind_dir");
  const bf = ws ? beaufort(ws.v) : -1;
  block(T("blk.wind"), ws, "m/s", 1, [
    ws ? `${num(ws.v * 1.94384, 0)} kn` : null,
    wdir && !wdir.old && ws && ws.v >= 1.6 ? T("from")(cardinal(wdir.v)) : null,
  ], ws ? scaleBar(13, bf, C.wind, T("force")(bf), bf < 12 ? `Beaufort · ${BF_KN[bf]}–${BF_KN[bf + 1] - 1} kn` : "Beaufort · ≥ 64 kn") : null);

  const at = pick("air_temp"), pr = pick("pressure"), hu = pick("humidity");
  block(T("blk.air"), at, "°C", 1, [
    pr && !pr.old ? `${num(pr.v, 0)} hPa` : null,
    hu && !hu.old ? `${num(hu.v, 0)} ${T("rh")}` : null,
  ], at && !at.old ? gauge("air_temp", at.v, t, "°C") : null);

  const wt = pick("water_temp"), sal = pick("salinity");
  block(T("blk.water"), wt, "°C", 1, [
    sal ? `${T("salinity")} ${num(sal.v, 2)}` : null,
  ], wt && !wt.old ? gauge("water_temp", wt.v, t, "°C") : null);
}

// ---------------- gráficos ----------------
const tooltip = $("#tooltip");
const charts = new Map();
const NS = "http://www.w3.org/2000/svg";
const s = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };

function niceTicks(min, max, n = 4) {
  const span = max - min || 1, mag = 10 ** Math.floor(Math.log10(span / n));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => span / x <= n + 0.5) || mag * 10;
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}

let chartsRO = null;
function buildCharts() {
  $("#charts").replaceChildren(); $("#chartsMore").replaceChildren();
  charts.clear();
  for (const def of CHARTS) {
    const card = h("div", "chart");
    const title = h("div", "chart-title");
    title.append(document.createTextNode(T(def.title)));
    if (def.unit) title.appendChild(h("span", "u", def.unit));
    const lg = h("span", "lg");
    if (def.series.length > 1) for (const se of def.series) {
      const it = h("span"); const k = h("i", se.dash ? "dash" : ""); k.style.borderColor = se.color;
      it.append(k, document.createTextNode(se.label.startsWith("s.") ? T(se.label) : se.label)); lg.appendChild(it);
    }
    if (state.fc?.[def.series[0].key]) { const it = h("span"); const k = h("i", "fc"); k.style.borderColor = def.series[0].color; it.append(k, document.createTextNode(T("fc"))); lg.appendChild(it); }
    if (def.clim && state.clim) { const it = h("span"); it.append(h("i", "band"), document.createTextNode(T("climBand"))); lg.appendChild(it); }
    title.appendChild(lg);
    const body = h("div");
    card.append(title, body);
    $("#" + def.host).appendChild(card);
    charts.set(def.id, { def, body });
  }
  if (!chartsRO) {
    chartsRO = new ResizeObserver(() => drawCharts());
    chartsRO.observe($("#charts")); chartsRO.observe($("#chartsMore"));
  }
}

function drawCharts() {
  const idx = state.view;
  for (const ent of charts.values()) {
    const { def, body } = ent;
    body.replaceChildren();
    ent.sel = null;
    const fk = state.fc?.[def.series[0].key] ? def.series[0].key : null;   // serie con previsión
    const has = def.series.some((se) => idx.some((i) => state.data[se.key]?.[i] != null)) || (fk && idx.some((i) => fcVal(fk, i) != null));
    if (!has) {
      const lk = lastKnown(def.series[0].key, lastObs());
      body.appendChild(h("div", "empty", lk ? T("noDataSince")(fYear.format(lk.t)) : T("noData")));
      continue;
    }
    const W = Math.max(260, body.clientWidth || 500);
    const arrowsH = def.arrows ? 24 : 0;
    const H = 150 + arrowsH;
    const m = { l: 34, r: 6, t: 6, b: 18 + arrowsH };
    const x0 = state.times[idx[0]], x1 = state.times[idx[idx.length - 1]];
    const X = (t) => m.l + ((t - x0) / Math.max(1, x1 - x0)) * (W - m.l - m.r);

    let lo = Infinity, hi = -Infinity;
    for (const se of def.series) for (const i of idx) { const v = state.data[se.key]?.[i]; if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }
    if (fk) for (const i of idx) { const v = fcVal(fk, i); if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }
    if (def.clim) for (const i of idx) { const c = climAt(def.clim, state.times[i]); if (c) { lo = Math.min(lo, c.p10); hi = Math.max(hi, c.p90); } }
    const pad = (hi - lo) * 0.08 || 1; lo -= pad; hi += pad; if (def.zero) lo = 0;
    const Y = (v) => m.t + (1 - (v - lo) / (hi - lo)) * (H - m.t - m.b);

    const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": T(def.title) });
    svg.style.height = H + "px";
    const grid = s("g", { class: "grid" }), axis = s("g", { class: "axis" });
    for (const v of niceTicks(lo, hi, 4)) {
      grid.appendChild(s("line", { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v) }));
      const tx = s("text", { x: m.l - 6, y: Y(v) + 3.5, "text-anchor": "end" }); tx.textContent = v.toLocaleString(T("locale")); axis.appendChild(tx);
    }
    const spanH = (x1 - x0) / HOUR;
    const stepH = spanH <= 60 ? 12 : spanH <= 200 ? 24 : spanH <= 800 ? 24 * 7 : 24 * 30;
    for (let t = Math.ceil(x0 / (stepH * HOUR)) * stepH * HOUR; t <= x1; t += stepH * HOUR) {
      const tx = s("text", { x: X(t), y: H - 4, "text-anchor": "middle" });
      tx.textContent = stepH < 24 ? `${new Date(t).getUTCHours()}h` : fShort.format(t);
      axis.appendChild(tx);
    }
    // zona de previsión (a la derecha del último dato de la boya)
    const tNow = Math.max(state.times[lastObs()], Math.min(Date.now(), x1));
    if (state.fc && x1 > tNow) {
      svg.appendChild(s("rect", { x: X(tNow), y: m.t, width: X(x1) - X(tNow), height: H - m.t - m.b + arrowsH, fill: "rgba(44,62,80,0.035)" }));
      svg.appendChild(s("line", { x1: X(tNow), x2: X(tNow), y1: m.t, y2: H - m.b + arrowsH - 18, class: "now-line" }));
      const lb = s("text", { x: X(tNow) + 5, y: m.t + 10, class: "fc-label" }); lb.textContent = T("fc"); svg.appendChild(lb);
    }
    svg.append(grid);

    if (def.clim) {
      const pts = [];
      for (let t = x0; t <= x1; t += Math.max(HOUR, (x1 - x0) / 120)) { const c = climAt(def.clim, t); if (c) pts.push([t, c]); }
      if (pts.length > 1) {
        const top = pts.map(([t, c], k) => `${k ? "L" : "M"}${X(t).toFixed(1)},${Y(c.p90).toFixed(1)}`).join("");
        const bot = [...pts].reverse().map(([t, c]) => `L${X(t).toFixed(1)},${Y(c.p10).toFixed(1)}`).join("");
        svg.appendChild(s("path", { d: top + bot + "Z", fill: "rgba(44,62,80,0.08)" }));
      }
    }
    svg.append(axis);

    for (const se of def.series) {
      const arr = state.data[se.key];
      if (!arr) continue;
      let d = "", prevT = null;
      for (const i of idx) {
        const v = arr[i];
        if (v == null) { prevT = null; continue; }
        const t = state.times[i];
        d += (prevT == null || t - prevT > 2.5 * HOUR ? "M" : "L") + X(t).toFixed(1) + "," + Y(v).toFixed(1);
        prevT = t;
      }
      svg.appendChild(s("path", { d, fill: "none", stroke: se.color, "stroke-width": se.dash ? 1.4 : 2, "stroke-dasharray": se.dash ? "4 3" : "none", "stroke-linejoin": "round", "stroke-linecap": "round", opacity: se.dash ? 0.8 : 1 }));
    }
    // previsión del modelo: punteada, la misma tinta que la serie principal
    if (fk) {
      let d = "", prevT = null;
      for (const i of idx) {
        const v = fcVal(fk, i);
        if (v == null) { prevT = null; continue; }
        const t = state.times[i];
        d += (prevT == null || t - prevT > 2.5 * HOUR ? "M" : "L") + X(t).toFixed(1) + "," + Y(v).toFixed(1);
        prevT = t;
      }
      svg.appendChild(s("path", { d, fill: "none", stroke: def.series[0].color, "stroke-width": 1.8, "stroke-dasharray": "0.1 3.4", "stroke-linecap": "round", opacity: 0.9 }));
    }

    // fila de flechas de dirección (hacia dónde va), norte arriba
    if (def.arrows) {
      const arr = state.data[def.arrows.key];
      const yA = H - 18 - arrowsH / 2;
      const g = s("g", { fill: def.arrows.color, stroke: def.arrows.color });
      let lastX = -Infinity;
      for (const i of idx) {
        const fut = isFuture(i);
        const v = fut ? fcVal(def.arrows.key, i) : arr?.[i];
        if (v == null) continue;
        const x = X(state.times[i]);
        if (x - lastX < 18) continue;
        lastX = x;
        const a = s("g", { transform: `translate(${x.toFixed(1)} ${yA}) rotate(${v + 180})`, opacity: fut ? 0.45 : 1 });
        a.append(s("line", { y1: 7, y2: -3, "stroke-width": 1.5 }), s("path", { d: "M0 -8 L-3.2 -2 L3.2 -2 Z", stroke: "none" }));
        g.appendChild(a);
      }
      svg.appendChild(g);
    }

    const sel = s("line", { class: "sel-line", y1: m.t, y2: H - m.b });
    const hov = s("line", { class: "hover-line", y1: m.t, y2: H - m.b, visibility: "hidden" });
    svg.append(sel, hov);
    body.appendChild(svg);
    Object.assign(ent, { X, sel, hov, x0, x1 });

    const nearest = (clientX) => {
      const r = svg.getBoundingClientRect();
      const t = x0 + ((((clientX - r.left) / r.width) * W - m.l) / (W - m.l - m.r)) * (x1 - x0);
      let best = idx[0], bd = Infinity;
      for (const i of idx) { const dd = Math.abs(state.times[i] - t); if (dd < bd) { bd = dd; best = i; } }
      return best;
    };
    svg.addEventListener("pointermove", (e) => showHover(nearest(e.clientX), def, e));
    svg.addEventListener("pointerleave", hideHover);
    svg.addEventListener("click", (e) => { stopPlay(); const i = nearest(e.clientX); select(i, { live: i === lastObs() && !state.year }); });
  }
  drawSelectionLines();
}

function showHover(i, def, e) {
  for (const ent of charts.values()) {
    if (!ent.hov) continue;
    const x = ent.X(state.times[i]);
    ent.hov.setAttribute("x1", x); ent.hov.setAttribute("x2", x); ent.hov.setAttribute("visibility", "visible");
  }
  tooltip.replaceChildren(h("div", "t", when(state.times[i])));
  for (const se of def.series) {
    const v = state.data[se.key]?.[i];
    const row = h("div", "row");
    const k = h("i", "key"); k.style.borderColor = se.color; if (se.dash) k.style.borderTopStyle = "dashed";
    row.append(k, h("strong", null, v == null ? "—" : `${num(v, def.unit === "hPa" ? 1 : 2)} ${def.unit}`), h("span", null, se.label.startsWith("s.") ? T(se.label) : se.label));
    if (isFuture(i) && v == null) continue;
    tooltip.appendChild(row);
  }
  const fk = state.fc?.[def.series[0].key] ? def.series[0].key : null;
  const fv = fk ? fcVal(fk, i) : null;
  if (fv != null) {
    const row = h("div", "row");
    const k = h("i", "key"); k.style.borderColor = def.series[0].color; k.style.borderTopStyle = "dotted";
    row.append(k, h("strong", null, `${num(fv, def.unit === "hPa" ? 1 : 2)} ${def.unit}`), h("span", null, T("fc")));
    tooltip.appendChild(row);
  }
  if (def.arrows) {
    const v = isFuture(i) ? fcVal(def.arrows.key, i) : state.data[def.arrows.key]?.[i];
    if (v != null) tooltip.appendChild(h("div", "row", `${T("from")(cardinal(v))} (${num(v, 0)}°)`));
  }
  if (def.clim) { const c = climAt(def.clim, state.times[i]); if (c) { const r = h("div", "row"); r.appendChild(h("span", null, `${T("climBand")}: ${num(c.p10, 1)}–${num(c.p90, 1)}`)); tooltip.appendChild(r); } }
  tooltip.hidden = false;
  const w = tooltip.offsetWidth, hh = tooltip.offsetHeight;
  let x = e.clientX + 14, y = e.clientY - hh - 14;
  if (x + w > innerWidth - 8) x = e.clientX - w - 14;
  if (y < 60) y = e.clientY + 14;
  tooltip.style.left = x + "px"; tooltip.style.top = y + "px";
}
function hideHover() {
  tooltip.hidden = true;
  for (const ent of charts.values()) ent.hov?.setAttribute("visibility", "hidden");
}
function drawSelectionLines() {
  for (const ent of charts.values()) {
    if (!ent.sel) continue;
    const t = state.times[state.sel];
    const x = t >= ent.x0 && t <= ent.x1 ? ent.X(t) : -10;
    ent.sel.setAttribute("x1", x); ent.sel.setAttribute("x2", x);
  }
}

// ---------------- tabla y CSV ----------------
const COLS = ["hm0", "hmax", "tp", "tm02", "wave_dir", "wind_speed", "wind_dir", "pressure", "air_temp", "humidity", "water_temp", "salinity", "oxygen", "o2_sat", "battery"];
function renderTable() {
  const wrap = $("#tableWrap");
  if (wrap.hidden) return;
  const vars = state.data.variables;
  const table = h("table");
  const head = table.createTHead().insertRow();
  for (const t of ["UTC", ...COLS.map((k) => `${T("vars")?.[k] ?? vars[k]?.label ?? k}${vars[k]?.unit ? ` (${vars[k].unit})` : ""}`)]) head.appendChild(h("th", null, t));
  const tb = table.createTBody();
  for (const i of [...state.view].filter((i) => !isFuture(i)).reverse()) {
    const r = tb.insertRow();
    r.insertCell().textContent = new Date(state.times[i]).toISOString().slice(0, 16).replace("T", " ");
    for (const k of COLS) r.insertCell().textContent = state.data[k]?.[i] ?? "";
  }
  wrap.replaceChildren(table);
}
$("#tableBtn").addEventListener("click", (e) => {
  e.preventDefault();
  const w = $("#tableWrap"); w.hidden = !w.hidden; renderTable();
  if (!w.hidden) w.scrollIntoView({ behavior: "smooth", block: "nearest" });
});
$("#csvBtn").addEventListener("click", (e) => {
  e.preventDefault();
  const lines = [["time_utc", ...COLS].join(",")];
  const obs = state.view.filter((i) => !isFuture(i));
  for (const i of obs) lines.push([new Date(state.times[i]).toISOString(), ...COLS.map((k) => state.data[k]?.[i] ?? "")].join(","));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
  a.download = `agl_${new Date(state.times[obs[0]]).toISOString().slice(0, 10)}_${new Date(state.times[obs.at(-1)]).toISOString().slice(0, 10)}.csv`;
  a.click();
});

// ---------------- periodo / reproducción ----------------
function computeView() {
  const n = state.times.length;
  if (!n) { state.view = []; return; }
  if (state.year) { state.view = state.times.map((_, i) => i); return; }
  const start = state.times[lastObs()] - state.rangeH * HOUR;
  state.view = [];
  for (let i = 0; i < n; i++) if (state.times[i] >= start) state.view.push(i);
}
function refreshAll({ keepSel = true } = {}) {
  const selT = state.times[state.sel];
  mergeForecast();
  if (selT != null) state.sel = state.times.indexOf(selT);
  computeView();
  $(".evo-head h2").textContent = state.year || T("recent");
  $("#slider").max = Math.max(0, state.view.length - 1);
  if (!keepSel || state.live || !state.view.includes(state.sel)) state.sel = state.year ? state.view.at(-1) : lastObs();
  drawCharts();
  renderTable();
  applySelection(!keepSel);
}
$("#slider").addEventListener("input", (e) => { stopPlay(); const i = state.view[+e.target.value]; select(i, { live: i === lastObs() && !state.year }); });
$("#live").addEventListener("click", async () => { stopPlay(); if (state.year) await loadRecent(); select(lastObs(), { live: true }); });
let playTimer = null;
function stopPlay() { if (playTimer) clearInterval(playTimer); playTimer = null; $("#play").textContent = "▶"; }
$("#play").addEventListener("click", () => {
  if (playTimer) return stopPlay();
  $("#play").textContent = "❚❚";
  let pos = state.view.indexOf(state.sel);
  if (pos >= state.view.length - 1) pos = 0;
  playTimer = setInterval(() => { pos++; if (pos >= state.view.length) return stopPlay(); select(state.view[pos]); }, 1200);
});
const setTab = (range) => document.querySelectorAll("[data-range]").forEach((x) => x.classList.toggle("on", x.dataset.range === range));
document.querySelectorAll("[data-range]").forEach((b) => b.addEventListener("click", async () => {
  setTab(b.dataset.range); $("#yearSel").value = "";
  state.rangeH = +b.dataset.range;
  if (state.year) await loadRecent(); else refreshAll();
}));
$("#yearSel").addEventListener("change", async (e) => {
  const y = e.target.value;
  if (!y) return;
  setTab(null);
  setData(await getJSON(`data/archive/${y}.json`));
  state.year = y; state.live = false;
  refreshAll({ keepSel: false });
});

// ---------------- mapa y sistema ----------------
let map;
function renderFoot() {
  const p = state.latest?.position;
  const bat = state.latest?.values?.battery;
  const parts = [];
  if (p && window.L) {
    if (!map) {
      map = L.map("map", { zoomControl: false, attributionControl: true, scrollWheelZoom: false }).setView([43.68, -3.79], 8);
      L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean_Base/MapServer/tile/{z}/{y}/{x}", { attribution: "Esri, GEBCO", maxZoom: 13 }).addTo(map);
    }
    map.eachLayer((l) => { if (!(l instanceof L.TileLayer)) map.removeLayer(l); });
    L.circle([p.mooring.lat, p.mooring.lon], { radius: p.watch_radius_m, color: C.text, weight: 1, dashArray: "3 3", fill: false }).addTo(map);
    L.circleMarker([p.last.lat, p.last.lon], { radius: 6, color: "#fff", weight: 2, fillColor: "#f2b705", fillOpacity: 1 }).addTo(map).bindTooltip("AGL");
    L.circleMarker([43.4623, -3.8099], { radius: 3, color: C.text, fillOpacity: 1 }).addTo(map).bindTooltip("Santander", { permanent: true, direction: "right", className: "lbl" });
    const R = 6371e3, r = Math.PI / 180;
    const a = Math.sin(((p.last.lat - p.mooring.lat) * r) / 2) ** 2 + Math.cos(p.mooring.lat * r) * Math.cos(p.last.lat * r) * Math.sin(((p.last.lon - p.mooring.lon) * r) / 2) ** 2;
    parts.push(T("fromMooring")(num((2 * R * Math.asin(Math.sqrt(a))) / 1000, 1)));
  }
  parts.push(T("depth"));
  if (bat) parts.push(T("battery")(num(bat.value, 1)));
  $("#sysLine").textContent = parts.join(" · ");
}

// ---------------- carga ----------------
function setData(d) { state.data = d; state.obsTimes = d.time.map((t) => Date.parse(t)); state.times = state.obsTimes.slice(); state.nObs = state.times.length; state.fc = null; }
async function loadRecent() {
  setData(await getJSON("data/history.json"));
  state.year = ""; state.live = true;
  if (!document.querySelector("[data-range].on")) setTab(String(state.rangeH));
  refreshAll({ keepSel: false });
}
function renderStatus() {
  const el = $("#status");
  const lt = state.latest ? Math.max(...Object.values(state.latest.values).map((v) => Date.parse(v.time))) : null;
  if (!lt) { el.textContent = ""; return; }
  const ageH = (Date.now() - lt) / HOUR;
  const dot = h("i"); dot.style.background = ageH < 2.5 ? "#2ca02c" : ageH < 12 ? "#ff7f0e" : "#d62728";
  const ago = ageH < 1 ? T("ago")(Math.max(1, Math.round(ageH * 60)), "min") : T("ago")(num(ageH, 0), "h");
  el.replaceChildren(dot, document.createTextNode(`${fHM.format(lt)} UTC · ${ago}`));
}

async function init() {
  try {
    const [hist, latest, clim, idx] = await Promise.all([
      getJSON("data/history.json"), getJSON("data/latest.json"),
      getJSON("data/climatology.json").catch(() => null), getJSON("data/archive/index.json").catch(() => ({ years: [] })),
    ]);
    state.latest = latest; state.clim = clim;
    for (const y of [...idx.years].reverse()) { const o = h("option", null, y); o.value = y; $("#yearSel").appendChild(o); }
    setData(hist);
    buildCharts();
    refreshAll({ keepSel: false });
    let hi = hashIndex();
    // fecha antigua en el enlace: carga ese año del archivo
    const hy = location.hash.match(/t=(\d{4})-/)?.[1];
    if (hi < 0 && hy && idx.years.includes(hy)) {
      setData(await getJSON(`data/archive/${hy}.json`));
      state.year = hy; state.live = false; setTab(null); $("#yearSel").value = hy;
      refreshAll({ keepSel: false });
      hi = hashIndex();
    }
    if (hi >= 0) {
      if (!state.view.includes(hi)) { state.rangeH = 1440; setTab("1440"); refreshAll({ keepSel: false }); }
      select(hi, { instant: true });
    }
    renderStatus();
    renderFoot();
    refreshForecast();
  } catch (err) {
    console.error(err);
    $("#status").textContent = T("loadError");
  }
}
init();

// previsión (Open-Meteo): al cargar y cada hora; los modelos se actualizan varias veces al día
async function refreshForecast() {
  try { state.fcMap = await loadForecast(); } catch (e) { console.warn("previsión no disponible", e); return; }
  if (!state.data) return;
  mergeForecast();
  buildCharts();
  refreshAll();
  // enlace a una hora futura (#t=...): solo se puede resolver con la previsión ya cargada
  if (!fcHashDone) {
    fcHashDone = true;
    const hi = hashIndex();
    if (hi >= 0 && isFuture(hi)) select(hi, { instant: true });
  }
}
let fcHashDone = false;
setInterval(refreshForecast, 60 * 60e3);

// cada 10 min busca datos nuevos (GitHub Actions los publica cada hora)
setInterval(async () => {
  try {
    const latest = await getJSON("data/latest.json");
    const changed = latest.generated !== state.latest?.generated;
    state.latest = latest;
    renderStatus();
    if (changed && !state.year) {
      const wasLive = state.live, selT = state.times[state.sel];
      setData(await getJSON("data/history.json"));
      mergeForecast();
      if (!wasLive) state.sel = Math.max(0, state.times.findIndex((t) => t >= selT));
      refreshAll({ keepSel: !wasLive });
      renderFoot();
    }
  } catch (e) { console.warn("actualización fallida", e); }
}, 10 * 60e3);
setInterval(renderStatus, 60e3);
