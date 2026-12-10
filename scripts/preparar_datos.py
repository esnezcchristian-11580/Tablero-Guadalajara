"""Prepara la base del tablero de una zona metropolitana a partir de la salida de limpieza_zm_v2 + procesar_marco.

Zonas: zmg (Guadalajara), zmvt (Valle de Toluca), zmq (Querétaro), zmm (Mérida). Cada zona se prepara por separado.
Entrada: 02_procesado/<zona>_base.gpkg, capa 'propiedades' (con municipio INEGI por coordenadas).
Salida : datos/anuncios_<zona>.json.gz (solo lo que el servidor necesita para agregar; nunca se manda entero al navegador).
El mapa base de cada zona es datos/base_<zona>.json.gz (mismo formato que el del valuador).

Reglas (las mismas de los tableros de Toluca, Querétaro y Mérida):
  - grupos: residencial / terreno / comind; 'otros' (edificio, quinta) solo cuenta en el total de anuncios
  - $/m²: superficie construida, salvo terrenos (superficie total)
  - outliers: valla superior de Tukey (Q3 + 1.5·IQR) por operación × grupo, ya aplicada en limpieza_zm_v2
  - segmentos residenciales por m² construidos: Básica ≤60, Media ≤120, Media alta ≤250, Premium >250
  - clases de terreno por m² de terreno: T1 Lote habitacional ≤300, T2 Lote mediano ≤1,000, T3 Predio ≤10,000, T4 Macrolote
Depuración (en limpieza_zm_v2_con_GDL.py desde el 03/12/2026; este script ya no filtra):
  1. superficies imposibles: residencial 30–2,000 m² construidos; terreno 60 m² a 2,000 ha; comercial e industrial 15–100,000 m²
  2. anuncios repetidos: mismo tipo, operación, colonia, precio y m² (el mismo inmueble publicado varias veces) -> uno
  3. precios atípicamente bajos: valla inferior de Tukey sobre el logaritmo del $/m², por operación × grupo
     (la valla superior ya la aplicó limpieza_zm_v2; en la escala normal la inferior queda negativa y no recorta nada)
Uso: python scripts/preparar_datos.py RUTA/<zona>_base.gpkg [zona]
     (si no se da la zona, se toma del nombre del archivo: zmvt_base.gpkg -> zmvt)
"""
import gzip, json, sys
from pathlib import Path
import geopandas as gpd, h3, numpy as np, pandas as pd

ZONAS = ("zmg", "zmvt", "zmq", "zmm")
src = sys.argv[1] if len(sys.argv) > 1 else "/mnt/user-data/outputs/urbana_geo/02_procesado/zmg_base.gpkg"
zona = (sys.argv[2] if len(sys.argv) > 2 else Path(src).name.split("_")[0]).lower()
if zona not in ZONAS:
    raise SystemExit(f"Zona desconocida: {zona!r}. Usa una de {', '.join(ZONAS)}.")
p = gpd.read_file(src, layer="propiedades")
p = p[p.mun_inegi != "FUERA_DE_ZONA"].copy()
SEG = {"C1": "Básica", "C2": "Media", "C3": "Media alta", "C4": "Premium"}
p["segmento"] = p.segmento_m2.map(SEG)
st = p.superficie_total_m2.where(p.superficie_total_m2 > 0, p.superficie_construida_m2)
p["clase"] = np.where(p.grupo == "terreno",
                      pd.cut(st, [0, 300, 1000, 10000, np.inf], labels=["T1 Lote habitacional", "T2 Lote mediano", "T3 Predio", "T4 Macrolote"]).astype(str),
                      None)
p["m2"] = p.superficie_ref_m2.astype(float)
p.loc[p.tipo_propiedad == "casa con uso de suelo", "tipo_propiedad"] = "casa"   # se cuenta como casa
p["colonia"] = p.colonia.fillna("").str.strip().str.title().replace("", "Sin colonia")
if "ubic_dudosa" not in p.columns:
    raise SystemExit("La base no trae la verificación de coordenadas: corre limpieza_zm_v2_con_GDL.py (versión 03/12/2026).")
rep = {"ubicación para revisión (marcados)": int(p.ubic_dudosa.sum())}
print(f"base del tablero {zona}:", len(p), rep)
p["h3"] = [h3.latlng_to_cell(a, b, 8) for a, b in zip(p.latitud.astype(float), p.longitud.astype(float))]
p["ubic_dudosa"] = p.ubic_dudosa.fillna(0).astype(int)
cols = ["operacion", "grupo", "tipo_propiedad", "mun_inegi", "colonia", "precio", "precio_m2", "m2", "segmento", "clase", "h3", "ubic_dudosa"]
out = {c: [None if (isinstance(v, float) and np.isnan(v)) else v for v in p[c].tolist()] for c in cols}
out["precio"] = [round(float(x)) for x in p.precio]
out["precio_m2"] = [round(float(x), 1) for x in p.precio_m2]
out["m2"] = [round(float(x), 1) for x in p.m2]
meta = {"zona": zona, "fecha_min": str(p.fecha_consulta.min())[:10], "fecha_max": str(p.fecha_consulta.max())[:10], "n": len(p), "depuracion": rep}
with gzip.open(Path(__file__).resolve().parent.parent / "datos" / f"anuncios_{zona}.json.gz", "wt", encoding="utf-8") as f:
    json.dump({"meta": meta, "a": out}, f, ensure_ascii=False, separators=(",", ":"))
print(meta, p.groupby(["grupo", "operacion"]).size().unstack().to_dict())
print(p.clase.value_counts().to_dict(), p.segmento.value_counts().to_dict())
