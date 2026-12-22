#!/usr/bin/env python3
"""
Construye docs/data/climatology.json a partir del histórico horario de la boya AGL
2007-2021 publicado en SEANOE (doi:10.17882/107137, CC-BY 4.0, IEO-CSIC).

Para cada día del año (1..366) calcula media, percentil 10 y percentil 90 usando una
ventana de ±7 días y solo datos con QC 1-2 (good / probably good).
Se ejecuta una vez en local (necesita xarray + netCDF4); la web solo lee el JSON.

Uso:
    python scripts/build_climatology.py /ruta/OS_SATS_20070701-20210912_D_LTS-AGLBuoy-1H.nc
"""
import json
import sys
from pathlib import Path

import numpy as np
import xarray as xr

OUT = Path(__file__).resolve().parent.parent / "docs" / "data" / "climatology.json"
WINDOW = 7

# variable SEANOE -> (clave en la web, factor de conversión)
VARS = {
    "TEMP": ("water_temp", 1.0),
    "PSAL": ("salinity", 1.0),
    "AIRT": ("air_temp", 1.0),
    "CAPH": ("pressure", 1.0),
    "RELH": ("humidity", 1.0),
    "WSPD": ("wind_speed", 1.0),
    # mol/m³ -> µmol/kg (densidad ~1026 kg/m³)
    "DOXY_COR": ("oxygen", 1e6 / 1026.0),
}
QC = {"DOXY_COR": "DOXY_QC", "FLU2_COR": "FLU2_QC"}


def main(path: str) -> None:
    ds = xr.open_dataset(path)
    time = ds["TIME"].values
    ok_t = ~np.isnat(time)
    doy_all = ds["TIME"].dt.dayofyear.values
    out = {
        "source": "SEANOE doi:10.17882/107137 (IEO-CSIC, CC-BY 4.0)",
        "period": f"{str(time[ok_t].min())[:10]} / {str(time[ok_t].max())[:10]}",
        "window_days": 2 * WINDOW + 1,
        "vars": {},
    }
    for name, (key, factor) in VARS.items():
        v = ds[name].squeeze().values.astype(float) * factor
        q = ds[QC.get(name, name + "_QC")].squeeze().values
        good = ok_t & np.isfinite(v) & np.isin(q, [1, 2])
        vals, doys = v[good], doy_all[good]
        mean, p10, p90, n = [], [], [], []
        for d in range(1, 367):
            dist = np.abs(((doys - d + 183) % 366) - 183)
            sel = vals[dist <= WINDOW]
            if sel.size < 200:
                mean.append(None); p10.append(None); p90.append(None); n.append(int(sel.size))
                continue
            mean.append(round(float(np.mean(sel)), 3))
            p10.append(round(float(np.percentile(sel, 10)), 3))
            p90.append(round(float(np.percentile(sel, 90)), 3))
            n.append(int(sel.size))
        out["vars"][key] = {"mean": mean, "p10": p10, "p90": p90, "n": n}
        print(f"{name:9s} -> {key:11s} {good.sum():7d} datos buenos")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, separators=(",", ":")))
    print("Guardado", OUT)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
