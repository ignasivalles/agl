// Previsión y nubosidad de Open-Meteo (CC BY 4.0), sin claves, desde el navegador.
//  - oleaje: modelo ECMWF WAM 0,25° (el único con periodo de pico); SST: best match
//  - tiempo: best match (viento a 10 m, temperatura a 2 m, presión al nivel del mar,
//    humedad y nubosidad total)
// past_days=62 da también los últimos 62 días del modelo, para compararlos con la boya.
const LAT = 43.9, LON = -3.765;
const Q = `latitude=${LAT}&longitude=${LON}&past_days=62&forecast_days=3&timeformat=unixtime`;
const WEATHER = `https://api.open-meteo.com/v1/forecast?${Q}&wind_speed_unit=ms&hourly=wind_speed_10m,wind_direction_10m,temperature_2m,pressure_msl,relative_humidity_2m,cloud_cover`;
const WAVES = `https://marine-api.open-meteo.com/v1/marine?${Q}&models=ecmwf_wam025&hourly=wave_height,wave_direction,wave_peak_period`;
const SST = `https://marine-api.open-meteo.com/v1/marine?${Q}&hourly=sea_surface_temperature`;

// nombre en Open-Meteo -> clave de la boya
const MAP = {
  wind_speed_10m: "wind_speed", wind_direction_10m: "wind_dir", temperature_2m: "air_temp",
  pressure_msl: "pressure", relative_humidity_2m: "humidity", cloud_cover: "cloud",
  wave_height: "hm0", wave_direction: "wave_dir", wave_peak_period: "tp", sea_surface_temperature: "water_temp",
};
export const FC_KEYS = ["hm0", "wave_dir", "tp", "wind_speed", "wind_dir", "air_temp", "pressure", "humidity", "water_temp"];

async function get(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`open-meteo ${r.status}`);
  return (await r.json()).hourly;
}

// Map tiempo (ms) -> { hm0, tp, wind_speed, ..., cloud (0–1) }
export async function loadForecast() {
  const parts = await Promise.allSettled([get(WEATHER), get(WAVES), get(SST)]);
  const out = new Map();
  for (const p of parts) {
    if (p.status !== "fulfilled") continue;
    const h = p.value;
    h.time.forEach((sec, i) => {
      const rec = out.get(sec * 1000) ?? {};
      for (const [name, key] of Object.entries(MAP)) {
        const v = h[name]?.[i];
        if (v != null) rec[key] = key === "cloud" ? v / 100 : v;
      }
      out.set(sec * 1000, rec);
    });
  }
  if (!out.size) throw new Error("sin previsión");
  return out;
}

// Nubosidad y humedad de fechas antiguas (reanálisis ERA5), por meses y con caché.
// Devuelve { cloud (0–1), rh (%) } o null mientras no ha llegado.
const cloudMonths = new Map();
export function archiveSky(t, onLoad) {
  const d = new Date(t), key = d.toISOString().slice(0, 7);
  const m = cloudMonths.get(key);
  if (m instanceof Map) return m.get(Math.round(t / 3600e3) * 3600e3) ?? null;
  if (!m) {
    const y = d.getUTCFullYear(), mo = d.getUTCMonth();
    const start = new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 10);
    const end = new Date(Math.min(Date.UTC(y, mo + 1, 0), Date.now() - 6 * 864e5)).toISOString().slice(0, 10);
    if (end < start) return null;
    cloudMonths.set(key, "loading");
    fetch(`https://archive-api.open-meteo.com/v1/archive?latitude=${LAT}&longitude=${LON}&start_date=${start}&end_date=${end}&hourly=cloud_cover,relative_humidity_2m&timeformat=unixtime`)
      .then((r) => r.json())
      .then((j) => {
        const map = new Map();
        j.hourly.time.forEach((sec, i) => { const c = j.hourly.cloud_cover[i]; if (c != null) map.set(sec * 1000, { cloud: c / 100, rh: j.hourly.relative_humidity_2m[i] }); });
        cloudMonths.set(key, map);
        onLoad?.();
      })
      .catch(() => cloudMonths.delete(key));
  }
  return null;
}
