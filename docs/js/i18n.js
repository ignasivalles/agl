// Textos de la web en español e inglés. El idioma sale de ?lang=, de la última
// elección guardada o del navegador (español para es/ca/gl/eu, inglés si no).
const DICT = {
  es: {
    locale: "es-ES",
    "doc.title": "AGL · boya oceanográfica de Santander",
    "doc.desc": "Estado del mar en la boya AGL (IEO-CSIC), frente a Santander: oleaje, viento y temperatura en tiempo real.",
    where: "Boya oceanográfica · Santander",
    "hero.aria": "Simulación del estado del mar",
    "compass.aria": "Rosa orientada con la vista",
    "legend.waves": "olas", "legend.wind": "viento",
    "av.label": "en alta mar",
    "av.agl": "la boya AGL", "av.ship": "el buque Hespérides", "av.balsa": "la balsa de Vital Alsar",
    "av.abascal": "Abascal, en cayuco", "av.rey": "el Rey, abrazado a la boya", "av.feijoo": "Feijóo, náufrago",
    "view.side": "lateral", "view.front": "de frente", "view.far": "lejos", "view.top": "cenital",
    "ve.title": "Exageración vertical del oleaje",
    "ve.on": "Alturas exageradas ×2 (pulsa para escala real)", "ve.off": "Escala real (pulsa para exagerar ×2)",
    play: "Reproducir", instant: "Instante", live: "directo",
    "now.aria": "Condiciones",
    recent: "Últimos días", period: "Periodo", "year.aria": "Año completo", year: "año",
    more: "Más variables", table: "tabla",
    "foot.data": 'Datos procedentes de la boya <a href="http://www.boya-agl.st.ieo.es/boya_agl/" rel="noopener">Augusto González de Linares</a>, Instituto Español de Oceanografía (I.E.O.), y de <a href="https://doi.org/10.48670/moi-00043" rel="noopener">Copernicus Marine</a> (desde 2007), actualizados cada hora. Climatología 2007–2021 (P10–P90, ventana de 15 días): <a href="https://doi.org/10.17882/107137" rel="noopener">SEANOE</a> y Copernicus. Previsión y nubosidad: <a href="https://open-meteo.com" rel="noopener">Open-Meteo</a> (CC BY 4.0; modelos ECMWF y Météo-France).',
    "foot.sim": 'La animación reconstruye el mar con la altura, el periodo y la dirección medidos; el viento añade mar de viento, espuma y rociones. Escala distorsionada por defecto (alturas ×2); el botón ×1 la muestra real. Cielos: <a href="https://polyhaven.com" rel="noopener">Poly Haven</a> (CC0). Los personajes son caricaturas en broma; cara de Abascal recortada de una foto de <a href="https://commons.wikimedia.org/wiki/File:Santiago_Abascal_2026_(cropped).jpg" rel="noopener">Vox España</a> (CC0, Wikimedia Commons). Inspirado en <a href="https://github.com/ICATMAR/boiasomorrostro" rel="noopener">boiasomorrostro</a>, de <a href="https://github.com/gerardllorach" rel="noopener">@gerardllorach</a>.',
    compass: ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSO", "SO", "OSO", "O", "ONO", "NO", "NNO"],
    douglas: ["calma", "rizada", "marejadilla", "marejada", "fuerte marejada", "gruesa", "muy gruesa", "arbolada", "montañosa", "enorme"],
    seaWords: (name) => `Mar ${name}`,
    noWaves: "Sin datos de oleaje", noWind: "sin datos de viento", calmWind: "viento en calma",
    windFrom: (dir, f) => `viento del ${dir}, fuerza ${f}`,
    fc: "previsión",
    night: "noche", from: (dir) => `del ${dir}`,
    force: (f) => `fuerza ${f}`,
    lastReading: (d) => `último dato ${d}`,
    clim: "climatología", climBand: "climatología P10–P90",
    "blk.sea": "Mar", "blk.wind": "Viento", "blk.air": "Aire", "blk.water": "Agua · 3 m",
    rh: "% HR", salinity: "salinidad",
    noDataSince: (d) => `Sin datos desde el ${d}`, noData: "Sin datos",
    "c.waves": "Oleaje", "c.wind": "Viento", "c.pressure": "Presión", "c.airt": "Temperatura del aire",
    "c.tp": "Periodo", "c.sst": "Temperatura del agua · 3 m", "c.sal": "Salinidad · 3 m",
    "c.hum": "Humedad relativa", "c.oxy": "Oxígeno disuelto", "c.bat": "Batería",
    "s.speed": "velocidad", "s.pressure": "presión", "s.air": "aire", "s.water": "agua",
    "s.salinity": "salinidad", "s.humidity": "humedad", "s.oxygen": "oxígeno", "s.battery": "batería",
    vars: null, // usa las etiquetas del propio JSON (en español)
    fromMooring: (km) => `${km} km del fondeo`, depth: "fondo 2 850 m", battery: (v) => `batería ${v} V`,
    ago: (n, unit) => `hace ${n} ${unit}`, loadError: "error al cargar datos",
  },
  en: {
    locale: "en-GB",
    "doc.title": "AGL · Santander ocean buoy",
    "doc.desc": "Sea state at the AGL buoy (IEO-CSIC) off Santander, Bay of Biscay: waves, wind and temperature in real time.",
    where: "Ocean buoy · Santander",
    "hero.aria": "Sea state simulation",
    "compass.aria": "Compass rose aligned with the view",
    "legend.waves": "waves", "legend.wind": "wind",
    "av.label": "out at sea",
    "av.agl": "the AGL buoy", "av.ship": "RV Hespérides", "av.balsa": "Vital Alsar's raft",
    "av.abascal": "Abascal, in a cayuco", "av.rey": "the King, hugging the buoy", "av.feijoo": "Feijóo, castaway",
    "view.side": "side", "view.front": "front", "view.far": "far", "view.top": "overhead",
    "ve.title": "Vertical exaggeration of the waves",
    "ve.on": "Heights exaggerated ×2 (click for true scale)", "ve.off": "True scale (click to exaggerate ×2)",
    play: "Play", instant: "Time", live: "live",
    "now.aria": "Conditions",
    recent: "Recent days", period: "Period", "year.aria": "Whole year", year: "year",
    more: "More variables", table: "table",
    "foot.data": 'Data from the <a href="http://www.boya-agl.st.ieo.es/boya_agl/" rel="noopener">Augusto González de Linares</a> buoy, Instituto Español de Oceanografía (I.E.O.), and from <a href="https://doi.org/10.48670/moi-00043" rel="noopener">Copernicus Marine</a> (since 2007), updated hourly. Climatology 2007–2021 (P10–P90, 15-day window): <a href="https://doi.org/10.17882/107137" rel="noopener">SEANOE</a> and Copernicus. Forecast and cloud cover: <a href="https://open-meteo.com" rel="noopener">Open-Meteo</a> (CC BY 4.0; ECMWF and Météo-France models).',
    "foot.sim": 'The animation rebuilds the sea from the measured wave height, period and direction; the wind adds wind sea, foam and spray. Distorted scale by default (heights ×2); the ×1 button shows true scale. Skies: <a href="https://polyhaven.com" rel="noopener">Poly Haven</a> (CC0). The characters are tongue-in-cheek caricatures; Abascal\'s face is cropped from a photo by <a href="https://commons.wikimedia.org/wiki/File:Santiago_Abascal_2026_(cropped).jpg" rel="noopener">Vox España</a> (CC0, Wikimedia Commons). Inspired by <a href="https://github.com/ICATMAR/boiasomorrostro" rel="noopener">boiasomorrostro</a> by <a href="https://github.com/gerardllorach" rel="noopener">@gerardllorach</a>.',
    compass: ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"],
    // escala Douglas (OMM)
    douglas: ["glassy calm", "rippled calm", "smooth", "slight", "moderate", "rough", "very rough", "high", "very high", "phenomenal"],
    seaWords: (name) => `${name[0].toUpperCase()}${name.slice(1)} sea`,
    noWaves: "No wave data", noWind: "no wind data", calmWind: "calm wind",
    windFrom: (dir, f) => `wind from ${dir}, force ${f}`,
    fc: "forecast",
    night: "night", from: (dir) => `from ${dir}`,
    force: (f) => `force ${f}`,
    lastReading: (d) => `last reading ${d}`,
    clim: "climatology", climBand: "climatology P10–P90",
    "blk.sea": "Sea", "blk.wind": "Wind", "blk.air": "Air", "blk.water": "Water · 3 m",
    rh: "% RH", salinity: "salinity",
    noDataSince: (d) => `No data since ${d}`, noData: "No data",
    "c.waves": "Waves", "c.wind": "Wind", "c.pressure": "Pressure", "c.airt": "Air temperature",
    "c.tp": "Period", "c.sst": "Water temperature · 3 m", "c.sal": "Salinity · 3 m",
    "c.hum": "Relative humidity", "c.oxy": "Dissolved oxygen", "c.bat": "Battery",
    "s.speed": "speed", "s.pressure": "pressure", "s.air": "air", "s.water": "water",
    "s.salinity": "salinity", "s.humidity": "humidity", "s.oxygen": "oxygen", "s.battery": "battery",
    vars: {
      hm0: "Significant wave height", hmax: "Maximum wave height", tp: "Peak period", tm02: "Mean period Tm02",
      wave_dir: "Wave direction", wind_speed: "Wind speed", wind_dir: "Wind direction", air_temp: "Air temperature",
      humidity: "Relative humidity", pressure: "Air pressure", water_temp: "Water temperature (3 m)",
      salinity: "Salinity (3 m)", oxygen: "Dissolved oxygen", o2_sat: "Oxygen saturation", battery: "Battery",
    },
    fromMooring: (km) => `${km} km from mooring`, depth: "depth 2,850 m", battery: (v) => `battery ${v} V`,
    ago: (n, unit) => `${n} ${unit} ago`, loadError: "error loading data",
  },
};

function detect() {
  try {
    const q = new URLSearchParams(location.search).get("lang");
    if (q && DICT[q]) return q;
    const saved = localStorage.getItem("agl-lang");
    if (saved && DICT[saved]) return saved;
  } catch {}
  const nav = (navigator.languages?.[0] || navigator.language || "es").slice(0, 2).toLowerCase();
  return ["es", "ca", "gl", "eu"].includes(nav) ? "es" : "en";
}

export let lang = detect();
export const t = (key) => DICT[lang][key] ?? DICT.es[key] ?? key;

// textos fijos del HTML: data-i18n (texto), data-i18n-html (con enlaces),
// data-i18n-attr="atributo:clave;atributo:clave"
export function applyStatic() {
  document.documentElement.lang = lang;
  document.title = t("doc.title");
  document.querySelector('meta[name="description"]')?.setAttribute("content", t("doc.desc"));
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll("[data-i18n-html]").forEach((el) => { el.innerHTML = t(el.dataset.i18nHtml); });
  document.querySelectorAll("[data-i18n-attr]").forEach((el) => {
    for (const pair of el.dataset.i18nAttr.split(";")) { const [a, k] = pair.split(":"); el.setAttribute(a, t(k)); }
  });
  document.querySelectorAll("[data-lang]").forEach((b) => b.classList.toggle("on", b.dataset.lang === lang));
}

export function setLang(l) {
  if (!DICT[l] || l === lang) return false;
  lang = l;
  try { localStorage.setItem("agl-lang", l); } catch {}
  const u = new URL(location.href);
  if (u.searchParams.has("lang")) { u.searchParams.set("lang", l); history.replaceState(null, "", u); }
  applyStatic();
  return true;
}
