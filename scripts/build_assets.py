#!/usr/bin/env python3
"""Genera los recursos gráficos de la escena (se ejecuta una vez, no en Actions).

1. Cielos: descarga HDRI "pure sky" de Poly Haven (CC0, https://polyhaven.com),
   se queda con el hemisferio superior (4096×1024, JPEG) y calcula la posición del
   sol en la imagen y los colores medios de horizonte y cénit → docs/sky/.
2. Rizado: mapa de normales periódico (512×512) generado por FFT a partir de un
   espectro direccional de ondas cortas (k^-4, ensanchamiento cos^2s) → docs/tex/.

Uso:  python scripts/build_assets.py [--cache DIR]
Requiere numpy y Pillow.
"""
import argparse
import json
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

Image.MAX_IMAGE_PIXELS = None
ROOT = Path(__file__).resolve().parent.parent
SKY_DIR = ROOT / "docs" / "sky"
TEX_DIR = ROOT / "docs" / "tex"
URL = "https://dl.polyhaven.org/file/ph-assets/HDRIs/extra/Tonemapped%20JPG/{}.jpg"

SKIES = {
    "clear_hi": "kloofendal_43d_clear_puresky",
    "clear_mid": "syferfontein_18d_clear_puresky",
    "clear_lo": "syferfontein_6d_clear_puresky",
    "partly": "kloofendal_48d_partly_cloudy_puresky",
    "misty": "kloofendal_28d_misty_puresky",
    "overcast": "mud_road_puresky",
    "storm": "overcast_soil_puresky",
    "dusk": "qwantani_dusk_2_puresky",
}
# cielos en los que el disco solar se ve (para orientar el sol y el destello)
SUN_VISIBLE = {"clear_hi", "clear_mid", "clear_lo", "partly", "misty"}
W, H = 4096, 1024


def srgb_to_linear(c):
    c = np.asarray(c, dtype=np.float64)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def build_skies(cache: Path):
    SKY_DIR.mkdir(parents=True, exist_ok=True)
    meta = {}
    for key, src in SKIES.items():
        raw = cache / f"{src}.jpg"
        if not raw.exists():
            print("descargando", src)
            req = urllib.request.Request(URL.format(src), headers={"User-Agent": "agl-assets/1.0"})
            raw.write_bytes(urllib.request.urlopen(req, timeout=300).read())
        im = Image.open(raw).convert("RGB")
        w, h = im.size
        up = im.crop((0, 0, w, h // 2)).resize((W, H), Image.LANCZOS)
        up.save(SKY_DIR / f"{key}.jpg", quality=84, optimize=True, progressive=True)

        a = np.asarray(up, dtype=np.float32) / 255.0
        # sol: centro de la zona más brillante (imagen suavizada)
        small = np.asarray(up.resize((512, 128), Image.BILINEAR).filter(ImageFilter.GaussianBlur(3)), dtype=np.float32) / 255
        sl = small.mean(axis=2)
        r, c = np.unravel_index(np.argmax(sl), sl.shape)
        sun_u = (c + 0.5) / 512
        sun_el = (1 - (r + 0.5) / 128) * 90
        lin = srgb_to_linear(a)
        horizon = lin[-int(H * 0.08):-int(H * 0.02)].reshape(-1, 3).mean(axis=0)
        zenith = lin[: int(H * 0.15)].reshape(-1, 3).mean(axis=0)
        mean = lin.reshape(-1, 3).mean(axis=0)
        meta[key] = {
            "src": src,
            "file": f"sky/{key}.jpg",
            "sunU": round(float(sun_u), 4),
            "sunEl": round(float(sun_el), 1),
            "sunVisible": key in SUN_VISIBLE,
            "horizon": [round(float(x), 4) for x in horizon],
            "zenith": [round(float(x), 4) for x in zenith],
            "mean": [round(float(x), 4) for x in mean],
        }
        print(key, meta[key], (SKY_DIR / f"{key}.jpg").stat().st_size // 1024, "KB")
    (SKY_DIR / "skies.json").write_text(json.dumps(meta, indent=1))


def build_ripples(n=512, seed=7):
    """Mapa de normales periódico de rizado. El eje +x de la textura es la
    dirección del viento. Espectro de elevación ~k^-4 (rango de saturación),
    ensanchamiento direccional cos^2s(θ/2) con s=3, sin las escalas más largas
    (para que no se note la repetición)."""
    TEX_DIR.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(seed)
    kx = np.fft.fftfreq(n, 1 / n)[None, :]   # ciclos por tesela
    ky = np.fft.fftfreq(n, 1 / n)[:, None]
    k = np.hypot(kx, ky)
    th = np.arctan2(ky, kx)
    kk = np.where(k == 0, 1, k)
    amp2 = kk ** -4.0 * np.cos(th / 2) ** 6 * (k >= 3) * (k <= n / 3)
    amp2 *= np.exp(-((k / (n / 4)) ** 2))       # corte suave en alta frecuencia
    spec = np.sqrt(amp2) * (rng.normal(size=(n, n)) + 1j * rng.normal(size=(n, n)))
    sx = np.real(np.fft.ifft2(1j * 2 * np.pi * kx * spec))
    sy = np.real(np.fft.ifft2(1j * 2 * np.pi * ky * spec))
    scale = 1 / np.sqrt((sx ** 2 + sy ** 2).mean() / 0.02)   # var(pendiente) total = 0.02
    sx *= scale; sy *= scale
    nrm = np.stack([-sx, -sy, np.ones_like(sx)], axis=-1)
    nrm /= np.linalg.norm(nrm, axis=-1, keepdims=True)
    img = np.clip((nrm * 0.5 + 0.5) * 255 + 0.5, 0, 255).astype(np.uint8)
    Image.fromarray(img).save(TEX_DIR / "ripples.png", optimize=True)
    # varianza de la pendiente tal como se decodifica (s = -n.xy / n.z)
    dec = img.astype(np.float64) / 255 * 2 - 1
    s = -dec[..., :2] / dec[..., 2:3]
    var = float((s ** 2).sum(axis=-1).mean())
    (TEX_DIR / "ripples.json").write_text(json.dumps({"slopeVar": round(var, 5)}))
    print("ripples.png", (TEX_DIR / "ripples.png").stat().st_size // 1024, "KB, var pendiente", round(var, 4))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", default="/tmp/agl-sky-cache")
    args = ap.parse_args()
    cache = Path(args.cache)
    cache.mkdir(parents=True, exist_ok=True)
    build_skies(cache)
    build_ripples()
