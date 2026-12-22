#!/usr/bin/env python3
"""
Descarga los datos en tiempo real de la boya AGL (IEO-Santander) y actualiza
docs/data/history.json y docs/data/latest.json.

Fuente: http://www.boya-agl.st.ieo.es/boya_agl/  (tablas "ultimos.php?var=...",
que publican aproximadamente las últimas 120 horas de cada variable).

Solo usa la librería estándar, para que GitHub Actions no tenga que instalar nada.
El histórico se acumula: cada ejecución fusiona lo nuevo con lo que ya había.
"""
from __future__ import annotations

import html
import json
import re
import sys
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

BASE = "http://www.boya-agl.st.ieo.es/boya_agl"
ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "docs" / "data"
ARCHIVE_DIR = DATA_DIR / "archive"
HISTORY_FILE = DATA_DIR / "history.json"
LATEST_FILE = DATA_DIR / "latest.json"
RECENT_DAYS = 60         # ventana del fichero ligero que carga la web al inicio
USER_AGENT = "AGL-digital-twin/1.0 (GitHub Actions)"
STATION = "Boya AGL (Augusto González de Linares) · IEO-CSIC Santander"

# clave interna -> (variable de la tabla IEO, etiqueta, unidad, rango válido)
VARIABLES = {
    "hm0":        ("hm0",          "Altura significante",     "m",      (0.05, 25)),
    "hmax":       ("hmax",         "Altura máxima",           "m",      (0.05, 40)),
    "tp":         ("tp",           "Periodo de pico",         "s",      (1.5, 30)),
    "tm02":       (None,           "Periodo medio Tm02",      "s",      (1.0, 25)),   # solo Copernicus
    "wave_dir":   ("meandir",      "Dirección del oleaje",    "°",      (0, 360)),
    "wind_speed": ("windspeed",    "Velocidad del viento",    "m/s",    (0, 60)),
    "wind_dir":   ("windir",       "Dirección del viento",    "°",      (0, 360)),
    "air_temp":   ("airtemp",      "Temperatura del aire",    "°C",     (-10, 40)),
    "humidity":   ("humidity",     "Humedad relativa",        "%",      (5, 100.5)),
    "pressure":   ("pressure",     "Presión atmosférica",     "hPa",    (930, 1060)),
    "water_temp": ("watertemp",    "Temperatura del agua (3 m)", "°C",  (5, 30)),
    "salinity":   ("salinity",     "Salinidad (3 m)",         "PSU",    (30, 38)),
    "oxygen":     ("oxygen",       "Oxígeno disuelto",        "µmol/kg", (50, 400)),
    "o2_sat":     ("psato2",       "Saturación de oxígeno",   "%",      (30, 160)),
    # 0 exacto = fluorímetro apagado/en mantenimiento -> se descarta
    "chl":        ("fluor",        "Clorofila",               "",       (0.001, 50)),
    "battery":    ("batteryVolt",  "Batería",                 "V",      (8, 16)),
    "current_speed": ("currentspeed", "Velocidad corriente (9 m)", "cm/s", (0.1, 300)),
    "current_dir":   ("currentdir",   "Dirección corriente (9 m)", "°",    (0.01, 360)),
}

ROW_RE = re.compile(r"<tr>(.*?)</tr>", re.S | re.I)
CELL_RE = re.compile(r"<td[^>]*>(.*?)</td>", re.S | re.I)
TAG_RE = re.compile(r"<[^>]+>")
COMMENT_RE = re.compile(r"<!--.*?-->", re.S)
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
TIME_RE = re.compile(r"^\d{2}:\d{2}(:\d{2})?$")


def fetch(url: str, retries: int = 3) -> str:
    last = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=40) as r:
                return r.read().decode("cp1252", errors="replace")
        except Exception as exc:  # noqa: BLE001
            last = exc
            time.sleep(3 * (attempt + 1))
    raise RuntimeError(f"No se pudo descargar {url}: {last}")


def parse_table(page: str) -> dict[str, float]:
    """Devuelve {iso_time: valor} de una página ultimos.php?var=*_table."""
    page = COMMENT_RE.sub("", page)
    out: dict[str, float] = {}
    for row in ROW_RE.findall(page):
        cells = [html.unescape(TAG_RE.sub("", c)).strip() for c in CELL_RE.findall(row)]
        if len(cells) < 3 or not DATE_RE.match(cells[0]) or not TIME_RE.match(cells[1]):
            continue
        try:
            value = float(cells[2].replace(",", "."))
        except ValueError:
            continue
        hhmm = cells[1] if len(cells[1]) == 8 else cells[1] + ":00"
        out[f"{cells[0]}T{hhmm}Z"] = value
    return out


def parse_position(page: str) -> dict | None:
    """Extrae punto de fondeo y última posición de Lat_Lon.php."""
    def xy(name: str):
        m = re.search(name + r"\s*=\s*\{.*?x:\s*\[([^\]]*)\].*?y:\s*\[([^\]]*)\]", page, re.S)
        if not m:
            return None
        xs = [float(v) for v in m.group(1).split(",") if v.strip()]
        ys = [float(v) for v in m.group(2).split(",") if v.strip()]
        return xs, ys

    anchor, last, track = xy("puntoFondeo"), xy("ultimaPosicion"), xy("trayectoria")
    if not anchor or not last:
        return None
    pos = {
        "mooring": {"lat": anchor[1][0], "lon": anchor[0][0]},
        "last": {"lat": last[1][-1], "lon": last[0][-1]},
        "watch_radius_m": 3000,
    }
    if track:
        pts = list(zip(track[1], track[0]))[-200:]
        pos["track"] = [[round(a, 4), round(b, 4)] for a, b in pts]
    return pos


def valid(key: str, v: float) -> bool:
    lo, hi = VARIABLES[key][3]
    return lo <= v <= hi


def load_records() -> dict[str, dict[str, float]]:
    """Histórico ya guardado (archivo anual + reciente) como {iso_time: {var: valor}}."""
    records: dict[str, dict[str, float]] = {}
    files = sorted(ARCHIVE_DIR.glob("[0-9][0-9][0-9][0-9].json")) + ([HISTORY_FILE] if HISTORY_FILE.exists() else [])
    for f in files:
        old = json.loads(f.read_text())
        for i, t in enumerate(old.get("time", [])):
            rec = records.setdefault(t, {})
            for k in VARIABLES:
                if k in old and old[k][i] is not None:
                    rec[k] = old[k][i]
    return records


def main() -> int:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    history = {"records": load_records()}

    ok, failed = 0, []
    for key, (table_var, *_rest) in VARIABLES.items():
        if table_var is None:      # variable que no publica la web del IEO
            continue
        try:
            rows = parse_table(fetch(f"{BASE}/ultimos.php?var={table_var}_table"))
        except Exception as exc:  # noqa: BLE001
            print(f"[aviso] {key}: {exc}", file=sys.stderr)
            failed.append(key)
            continue
        ok += 1
        for t, v in rows.items():
            if valid(key, v):
                history["records"].setdefault(t, {})[key] = v
        print(f"{key:14s} {len(rows):4d} filas")

    if ok == 0:
        print("ERROR: no se pudo descargar ninguna variable", file=sys.stderr)
        return 1

    position = None
    try:
        position = parse_position(fetch(f"{BASE}/Lat_Lon.php"))
    except Exception as exc:  # noqa: BLE001
        print(f"[aviso] posición: {exc}", file=sys.stderr)

    times = write_outputs(history["records"], position)
    print(f"OK: {len(times)} horas en histórico; último registro {times[-1] if times else '-'}"
          + (f"; fallaron: {', '.join(failed)}" if failed else ""))
    return 0


def columnar(records: dict[str, dict[str, float]], times: list[str], now: str | None) -> dict:
    out = {
        "source": BASE + "/ultimovalor.php · Copernicus Marine In Situ (plataforma 6201030)",
        "station": STATION,
        "variables": {k: {"label": v[1], "unit": v[2]} for k, v in VARIABLES.items()},
        "time": times,
    }
    if now:
        out["generated"] = now
    for key in VARIABLES:
        out[key] = [records[t].get(key) for t in times]
    return out


def write_outputs(records: dict[str, dict[str, float]], position: dict | None = None) -> list[str]:
    """
    Aplica QC y escribe:
      - data/archive/AAAA.json : todo el histórico, un fichero por año (no se borra nada)
      - data/history.json      : últimos RECENT_DAYS días (lo que carga la web al inicio)
      - data/latest.json       : último valor de cada variable con su fecha
    """
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    ARCHIVE_DIR.mkdir(parents=True, exist_ok=True)
    # control de calidad sencillo: Hmax no puede ser menor que Hs
    for rec in records.values():
        if "hm0" in rec and "hmax" in rec and rec["hmax"] < rec["hm0"]:
            rec.pop("hmax")

    all_times = sorted(t for t, r in records.items() if r)
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    # archivo anual: sin marca de tiempo y solo se reescribe si cambian sus datos,
    # para que los commits horarios no toquen los años pasados
    years = sorted({t[:4] for t in all_times})
    for y in years:
        ty = [t for t in all_times if t.startswith(y)]
        f = ARCHIVE_DIR / f"{y}.json"
        txt = json.dumps(columnar(records, ty, None), separators=(",", ":"), ensure_ascii=False)
        if not f.exists() or f.read_text() != txt:
            f.write_text(txt)
    (ARCHIVE_DIR / "index.json").write_text(json.dumps({"years": years}))

    cutoff = (datetime.now(timezone.utc) - timedelta(days=RECENT_DAYS)).strftime("%Y-%m-%dT%H:%M:%SZ")
    times = [t for t in all_times if t >= cutoff]
    out = columnar(records, times, now)

    # último valor disponible de cada variable (con su propia fecha)
    latest = {"generated": now, "source": out["source"], "station": STATION, "values": {}}
    for key in VARIABLES:
        for t in reversed(all_times):
            v = records[t].get(key)
            if v is not None:
                latest["values"][key] = {"value": v, "time": t, **out["variables"][key]}
                break

    if not position and LATEST_FILE.exists():
        position = json.loads(LATEST_FILE.read_text()).get("position")
    if position:
        latest["position"] = position

    HISTORY_FILE.write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False))
    LATEST_FILE.write_text(json.dumps(latest, indent=1, ensure_ascii=False))
    return all_times


if __name__ == "__main__":
    sys.exit(main())
