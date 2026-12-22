#!/usr/bin/env python3
"""
Importa al histórico de la web uno o varios ficheros exportados del sistema de
la boya (formato SWAGL: cabecera "LOCATION/SYSTEM SERIAL" y columnas separadas por ';',
p. ej. export_ignasi.txt) o descargados de "Datos históricos" del IEO.

Uso:
    python scripts/import_export.py export1.txt [export2.txt ...]

Fusiona con lo que ya hay en docs/data/archive/*.json. Si un mismo instante ya
existe, gana el valor del export (se asume revisado/de mayor calidad).
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fetch_agl import VARIABLES, load_records, valid, write_outputs  # noqa: E402

# nombre de columna en el export (sin unidades, en minúsculas) -> clave de la web
COLUMN_MAP = {
    "hm0": "hm0",
    "hmax": "hmax",
    "tp": "tp",
    "thtp": "wave_dir",          # dirección de procedencia en el pico espectral
    "windspeed": "wind_speed",
    "winddirection": "wind_dir",
    "airtemperature": "air_temp",
    "humidity": "humidity",
    "airpressure": "pressure",
    "watertemperature": "water_temp",
    "salinity": "salinity",
    "oxygen": "oxygen",
    "batteryvoltage": "battery",
}


def parse_export(path: Path) -> dict[str, dict[str, float]]:
    lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
    header_idx = next(i for i, l in enumerate(lines) if l.upper().startswith("TIMESTAMP"))
    cols = [c.strip().split(" ")[0].lower() for c in lines[header_idx].split(";")]
    out: dict[str, dict[str, float]] = {}
    for line in lines[header_idx + 1:]:
        parts = [p.strip() for p in line.split(";")]
        if len(parts) != len(cols) or not parts[0]:
            continue
        t = parts[0].replace(" ", "T")
        if not t.endswith("Z"):
            t += "Z"
        t = t[:19] + "Z"
        rec = {}
        for c, v in zip(cols[1:], parts[1:]):
            key = COLUMN_MAP.get(c)
            if not key:
                continue
            try:
                x = float(v.replace(",", "."))
            except ValueError:
                continue
            if valid(key, x):
                rec[key] = x
        if rec:
            out[t] = rec
    return out


def main(paths: list[str]) -> None:
    records = load_records()
    n = 0
    for p in paths:
        new = parse_export(Path(p))
        for t, rec in new.items():
            records.setdefault(t, {}).update(rec)
        n += len(new)
        print(f"{p}: {len(new)} registros")
    times = write_outputs(records)
    print(f"Importados {n} registros. Histórico total: {len(times)} horas ({times[0]} → {times[-1]})")
    missing = sorted(set(VARIABLES) - set(COLUMN_MAP.values()))
    print("Variables que no vienen en el export:", ", ".join(missing))


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    main(sys.argv[1:])
