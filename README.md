# Boya AGL · gemelo digital

Web estática que muestra en tiempo real los datos de la boya oceanometeorológica
**AGL (Augusto González de Linares, IEO-CSIC Santander)** y una simulación 3D del
estado del mar reconstruida con el oleaje y el viento medidos.

- `docs/`: la web (HTML + JS, sin compilación). Three.js y Leaflet se cargan desde un CDN.
- `docs/data/`: datos que lee la web.
  - `latest.json`: último valor de cada variable.
  - `history.json`: últimos 60 días (lo que se carga al abrir la página).
  - `archive/AAAA.json`: todo el histórico acumulado, un fichero por año.
  - `climatology.json`: rango habitual por día del año (2007–2021, SEANOE).
- `scripts/fetch_agl.py`: descarga las últimas ~120 h de la web pública del IEO y las
  añade al histórico. Solo usa la librería estándar de Python.
- `scripts/import_cmems.py`: importa el histórico de Copernicus Marine (plataforma 6201030).
- `scripts/import_export.py`: importa exports del sistema de la boya (formato SWAGL,
  separado por `;`) para rellenar el histórico anterior.
- `scripts/build_climatology.py`: genera `climatology.json` desde el NetCDF de SEANOE
  (se ejecuta una vez en local, necesita xarray).
- `scripts/build_assets.py`: genera los cielos (`docs/sky/`) y el mapa de rizado
  (`docs/tex/`). Se ejecuta una vez en local, necesita numpy y Pillow.
- `.github/workflows/update.yml`: cada hora descarga datos, los guarda en el repo y
  publica la web en GitHub Pages.

## Ver en local

```bash
python3 scripts/fetch_agl.py          # actualiza los datos
cd docs && python3 -m http.server 8000
# abre http://localhost:8000
```

Para enlazar un instante concreto: `http://localhost:8000/#t=2026-12-20T15:00Z`.

## Publicar en GitHub Pages

1. Crea un repositorio en GitHub (por ejemplo `agl-digital-twin`) y sube este directorio
   a la rama `main`.
2. En el repositorio, ve a **Settings → Pages → Build and deployment → Source** y elige
   **GitHub Actions**.
3. Ve a **Actions → "Actualizar datos y publicar web" → Run workflow** para la primera
   publicación. Después se ejecuta solo cada hora (minuto 20, UTC).
4. La web queda en `https://<usuario>.github.io/<repositorio>/`.

Nota: GitHub desactiva los workflows programados de los repositorios sin actividad durante
60 días. Aquí no debería pasar, porque el propio workflow hace un commit cada vez que hay
datos nuevos. Si la boya deja de transmitir mucho tiempo, puede ser necesario reactivarlo
desde la pestaña Actions.

## Fuentes de datos

| Fuente | Qué aporta | Cómo se usa |
|---|---|---|
| Web pública del IEO (`ultimos.php`) | últimas ~120 medidas de 17 variables | cada hora, `scripts/fetch_agl.py` |
| Copernicus Marine In Situ IBI, plataforma **6201030** | histórico horario con oleaje: ago 2007–sep 2021, oct 2023, nov 2026→hoy | `scripts/import_cmems.py` (todo) y `--latest` una vez al día en el workflow |
| SEANOE doi:10.17882/107137 | 2007–2021 con QC, sin oleaje | climatología (`scripts/build_climatology.py`) |
| Exports SWAGL / "Datos históricos" del IEO (registro) | lo que no está en Copernicus | `scripts/import_export.py fichero.txt` |

Copernicus no tiene datos de la AGL en 2022, 2024 ni 2025 (salvo 18–30 oct 2023), ni del
16 oct al 15 nov de 2026. Si la boya funcionó en esos periodos, esos datos solo están en la
base de datos del IEO: se pueden pedir allí o descargar con registro y meterlos con
`import_export.py`.

Copernicus solo da Tp desde 2017. Antes, la simulación usa Tp ≈ 1,3·Tm02.

```bash
python scripts/import_cmems.py                       # histórico completo de Copernicus
python scripts/import_export.py export_2025.txt      # exports del IEO
git add docs/data && git commit -m "Importar histórico" && git push
```

## La simulación

El mar se sintetiza con 32 olas de Gerstner muestreadas de dos espectros JONSWAP.
Su energía total reproduce la Hs medida (Hs = 4·√m0) y se reparte en dos partes:

- **Mar de fondo** (16 componentes): espectro estrecho (γ = 5) centrado en el periodo
  de pico medido, con dispersión direccional de ±12° alrededor de la dirección medida.
- **Mar de viento** (16 componentes): estimado con Pierson–Moskowitz a partir del viento
  medido (Hs ≈ 0,0214·U², Tp ≈ 0,73·U), limitado a la Hs total; JONSWAP γ = 3,3 y
  dispersión de ±24°, más abierta en las frecuencias altas.

Como las frecuencias están muy próximas, el mar sale irregular: llegan grupos de olas y,
de vez en cuando, una ola bastante mayor que la Hs, como en el mar real.

El rizado (ondas de menos de unos metros) es un mapa de normales periódico generado
por FFT a partir de un espectro de ondas cortas, en tres escalas, alineado con el
viento. Su pendiente sigue la ley de Cox y Munk (σ² = 0,003 + 5,12·10⁻³·U), así que
el reflejo del sol se ensancha con el viento.

El cielo es fotográfico: cielos HDRI de [Poly Haven](https://polyhaven.com) (CC0),
elegidos según la elevación real del sol y la nubosidad estimada con la humedad, la
presión y el estado del mar (despejado, nubes, bruma, cubierto, temporal, crepúsculo).
La foto se gira para que su sol coincida con el acimut real. El mar refleja ese
mismo cielo, y la boya lo usa como luz ambiente. De noche, cielo procedimental con
estrellas.

La boya reproduce la configuración actual de la AGL: disco amarillo con paneles
solares, trípode con franjas negras, mástil con anemómetro y veleta, y la hilera de
flotadores del fondeo, que se orienta a sotavento.

La espuma sigue la ley de Monahan y O'Muircheartaigh (W = 3,84·10⁻⁶·U^3,41), más la
rotura del oleaje grande. Con viento fuerte o mucha ola salen rociones de las crestas,
el cielo se oscurece y aumenta la bruma. El sol se coloca según su posición real en la
boya. La forma de cada ola es aleatoria: lo que es real son las alturas, los periodos y
las direcciones.

**Escala distorsionada (botón ×2/×1).** Por defecto la escena usa una escala distorsionada,
como en los modelos hidráulicos: alturas ×2 y longitudes de onda ×0,6, con el periodo
intacto. Así se distingue un temporal de mar de fondo largo (Tp 17 s, λ ≈ 450 m) de un
mar tranquilo. Con ×1 se ve a escala real.

## Fuentes y condiciones

Datos: IEO-CSIC, Centro Oceanográfico de Santander. Su uso está sujeto a las
[condiciones del IEO](http://www.boya-agl.st.ieo.es/boya_agl/Condiciones.html).
Climatología: SEANOE [doi:10.17882/107137](https://doi.org/10.17882/107137) (CC-BY 4.0).
Cielos: [Poly Haven](https://polyhaven.com) (CC0).
Caras de los personajes (recortadas en óvalo, `docs/tex/faces/`): Felipe VI, foto de
Palácio do Planalto ([Commons](https://commons.wikimedia.org/wiki/File:Felipe_VI_en_2023_(cropped).jpg));
Alberto Núñez Feijóo, foto de European People's Party
([Commons](https://commons.wikimedia.org/wiki/File:Alberto_N%C3%BA%C3%B1ez_Feij%C3%B3o_June_2023_(1).jpg));
ambas [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/);
Santiago Abascal, foto de Vox España
([Commons](https://commons.wikimedia.org/wiki/File:Santiago_Abascal_2026_(cropped).jpg), CC0).
El Rey y Feijóo están desactivados en el selector (opciones comentadas en `docs/index.html`).
Los personajes son caricaturas en broma.
