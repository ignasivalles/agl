#!/usr/bin/env python3
"""
Construye docs/data/climatology.json (climatología 2007-2021 de la boya AGL).

- Meteorología, temperatura, salinidad y oxígeno: SEANOE (doi:10.17882/107137, CC-BY 4.0).
- Oleaje (Hs, Hmax, Tp): no está en SEANOE; se toma del archivo de la web
  (docs/data/archive/2007..2021.json, importado de Copernicus con QC 1-2).

Para cada día del año (1..366) calcula media, P10 y P90 con una ventana de ±7 días.
Se ejecuta una vez en local (necesita xarray + netCDF4); la web solo lee el JSON.

Uso:
    python scripts/build_climatology.py /ruta/OS_SATS_20070701-20210912_D_LTS-AGLBuoy-1H.nc
"""
import json
import sys
from datetime import datetime
from pathlib import Path

import numpy as np
import xarray as xr

DATA = Path(__file__).resolve().parent.parent / "docs" / "data"
OUT = DATA / "climatology.json"
WINDOW = 7
YEARS = range(2007, 2022)

# variable SEANOE -> (clave en la web, factor de conversión)
SEANOE_VARS = {
    "TEMP": ("water_temp", 1.0),
    "PSAL": ("salinity", 1.0),
    "AIRT": ("air_temp", 1.0),
    "CAPH": ("pressure", 1.0),
    "RELH": ("humidity", 1.0),
    "WSPD": ("wind_speed", 1.0),
    "DOXY_COR": ("oxygen", 1e6 / 1026.0),   # mol/m³ -> µmol/kg
}
QC = {"DOXY_COR": "DOXY_QC"}
ARCHIVE_VARS = ["hm0", "hmax", "tp"]


def by_day(vals: np.ndarray, doys: np.ndarray) -> dict:
    mean, p10, p90, n = [], [], [], []
    for d in range(1, 367):
        dist = np.abs(((doys - d + 183) % 366) - 183)
        sel = vals[dist <= WINDOW]
        n.append(int(sel.size))
        if sel.size < 200:
            mean.append(None); p10.append(None); p90.append(None)
            continue
        mean.append(round(float(np.mean(sel)), 3))
        p10.append(round(float(np.percentile(sel, 10)), 3))
        p90.append(round(float(np.percentile(sel, 90)), 3))
    return {"mean": mean, "p10": p10, "p90": p90, "n": n}


def main(path: str) -> None:
    out = {
        "source": "SEANOE doi:10.17882/107137 (IEO-CSIC, CC-BY 4.0); oleaje: Copernicus Marine In Situ 6201030",
        "period": "2007-2021",
        "window_days": 2 * WINDOW + 1,
        "vars": {},
    }
    ds = xr.open_dataset(path)
    time = ds["TIME"].values
    ok_t = ~np.isnat(time)
    doy_all = ds["TIME"].dt.dayofyear.values
    for name, (key, factor) in SEANOE_VARS.items():
        v = ds[name].squeeze().values.astype(float) * factor
        q = ds[QC.get(name, name + "_QC")].squeeze().values
        good = ok_t & np.isfinite(v) & np.isin(q, [1, 2])
        out["vars"][key] = by_day(v[good], doy_all[good])
        print(f"{name:9s} -> {key:11s} {good.sum():7d} datos")

    times, cols = [], {k: [] for k in ARCHIVE_VARS}
    for y in YEARS:
        f = DATA / "archive" / f"{y}.json"
        if not f.exists():
            continue
        d = json.loads(f.read_text())
        times += d["time"]
        for k in ARCHIVE_VARS:
            cols[k] += d[k]
    doys = np.array([datetime.fromisoformat(t[:19]).timetuple().tm_yday for t in times])
    for k in ARCHIVE_VARS:
        vals = np.array([np.nan if v is None else v for v in cols[k]], dtype=float)
        good = np.isfinite(vals)
        out["vars"][k] = by_day(vals[good], doys[good])
        print(f"archivo   -> {k:11s} {good.sum():7d} datos")

    OUT.write_text(json.dumps(out, separators=(",", ":")))
    print("Guardado", OUT)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
