#!/usr/bin/env python3
"""
Importa los datos de la boya AGL desde Copernicus Marine In Situ (IBI), plataforma
6201030 (IEO-CSIC Santander). Acceso público, sin credenciales.

  - history/MO/IR_TS_MO_6201030.nc   : todo el histórico (2007 -> fin del mes pasado)
  - latest/AAAAMMDD/IR_TS_MO_6201030_AAAAMMDD.nc : ficheros diarios de los últimos ~30 días

Solo se usan datos con QC 1 (bueno) o 2 (probablemente bueno). Por defecto solo
RELLENA huecos: si ya hay un valor (p. ej. de la web del IEO) no se sobrescribe.

Uso:
    python scripts/import_cmems.py            # histórico + últimos días
    python scripts/import_cmems.py --latest   # solo los últimos días (rápido, para el workflow)

Necesita: netCDF4, numpy
"""
import sys
import tempfile
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
from netCDF4 import Dataset, num2date

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fetch_agl import USER_AGENT, load_records, valid, write_outputs  # noqa: E402

PLATFORM = "6201030"
BASE = ("https://s3.waw3-1.cloudferro.com/mdl-native-03/native/INSITU_IBI_PHYBGCWAV_DISCRETE_MYNRT_013_033/"
        "cmems_obs-ins_ibi_phybgcwav_mynrt_na_irr_202311")

# variable Copernicus -> (clave de la web, factor)
VARS = {
    "VHM0": ("hm0", 1), "VZMX": ("hmax", 1), "VTPK": ("tp", 1), "VTM02": ("tm02", 1), "VPED": ("wave_dir", 1),
    "WSPD": ("wind_speed", 1), "WDIR": ("wind_dir", 1), "DRYT": ("air_temp", 1), "ATMS": ("pressure", 1),
    "TEMP": ("water_temp", 1), "PSAL": ("salinity", 1), "DOX2": ("oxygen", 1),
    "HCSP": ("current_speed", 100), "HCDT": ("current_dir", 1),   # m/s -> cm/s
}


def download(url: str, dest: Path) -> bool:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=120) as r:
            dest.write_bytes(r.read())
        return True
    except Exception as exc:  # noqa: BLE001
        if "404" not in str(exc):   # los días sin fichero son normales
            print(f"[aviso] {url}: {exc}", file=sys.stderr)
        return False


def read_nc(path: Path) -> dict[str, dict[str, float]]:
    out: dict[str, dict[str, float]] = {}
    with Dataset(path) as nc:
        tv = nc.variables["TIME"]
        times = num2date(tv[:], tv.units, only_use_cftime_datetimes=False, only_use_python_datetimes=True)
        iso = [t.strftime("%Y-%m-%dT%H:00:00Z") if t.minute < 30 else
               (t + timedelta(minutes=60 - t.minute)).strftime("%Y-%m-%dT%H:00:00Z") for t in times]
        for name, (key, factor) in VARS.items():
            if name not in nc.variables:
                continue
            a = np.ma.filled(nc.variables[name][:].astype(float), np.nan)
            q = np.ma.filled(nc.variables[name + "_QC"][:], 9) if name + "_QC" in nc.variables else np.ones_like(a)
            if a.ndim == 1:
                a, q = a[:, None], q[:, None]
            good = np.isfinite(a) & np.isin(q, [1, 2])
            a = np.where(good, a, np.nan)
            # primer nivel con dato bueno (DEPTH = -3 m aire, 0 m oleaje, 3 m agua)
            first = np.argmax(np.isfinite(a), axis=1)
            vals = a[np.arange(a.shape[0]), first]
            for t, v in zip(iso, vals):
                if np.isfinite(v):
                    v = round(float(v) * factor, 4)
                    if valid(key, v):
                        out.setdefault(t, {})[key] = v
    return out


def main(latest_only: bool) -> None:
    records = load_records()
    tmp = Path(tempfile.mkdtemp())
    files = []
    if not latest_only:
        p = tmp / "history.nc"
        if download(f"{BASE}/history/MO/IR_TS_MO_{PLATFORM}.nc", p):
            files.append(p)
    today = datetime.now(timezone.utc).date()
    for d in range(0, 35 if not latest_only else 4):
        day = (today - timedelta(days=d)).strftime("%Y%m%d")
        p = tmp / f"{day}.nc"
        if download(f"{BASE}/latest/{day}/IR_TS_MO_{PLATFORM}_{day}.nc", p):
            files.append(p)
    added = 0
    for f in files:
        for t, rec in read_nc(f).items():
            cur = records.setdefault(t, {})
            for k, v in rec.items():
                if k not in cur:
                    cur[k] = v
                    added += 1
    times = write_outputs(records)
    print(f"Copernicus: {len(files)} ficheros, {added} valores nuevos. Histórico: {len(times)} horas "
          f"({times[0]} -> {times[-1]})")


if __name__ == "__main__":
    main("--latest" in sys.argv)
