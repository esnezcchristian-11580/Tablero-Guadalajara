"""Construye <zona>_base.gpkg (capa 'propiedades') para una zona usando los límites municipales INEGI 2020 que ya
vienen en el mapa base del tablero (datos/base_<zona>.json.gz), en lugar del Marco Geoestadístico completo.
Replica el paso de propiedades de procesar_marco.py: municipio INEGI por coordenadas (punto dentro de polígono),
FUERA_DE_ZONA si no cae en ningún municipio, y piso de precio para residencial en venta (<= 500,000 MXN).
Uso: python scripts/municipios_desde_mapa.py ZONA base_zona.json.gz Dashboard_ZM_X.xlsx salida_dir"""
import sys, gzip, json, os
import geopandas as gpd, pandas as pd
from shapely.geometry import LineString, Point
from shapely.ops import polygonize, unary_union

PRECIO_MIN_RES_VENTA = 500_000

def dec(s):
    i = lat = lon = 0; pts = []
    while i < len(s):
        vals = []
        for _ in range(2):
            r = sh = 0
            while True:
                b = ord(s[i]) - 63; i += 1; r |= (b & 0x1f) << sh; sh += 5
                if b < 0x20: break
            vals.append(~(r >> 1) if r & 1 else r >> 1)
        lat += vals[0]; lon += vals[1]; pts.append((lon / 1e5, lat / 1e5))
    return pts

def municipios(base_json):
    j = json.load(gzip.open(base_json, "rt", encoding="utf-8"))
    lineas = [LineString(dec(s)) for s in j["municipios"] if len(dec(s)) > 1]
    lim = [LineString(dec(p[0])) for p in j["limite"]]
    polys = list(polygonize(unary_union(lineas + lim)))
    g = gpd.GeoDataFrame(geometry=polys, crs=4326)
    et = gpd.GeoDataFrame({"mun_inegi": [e[2] for e in j["municipios_etiquetas"]]},
                          geometry=[Point(e[1], e[0]) for e in j["municipios_etiquetas"]], crs=4326)
    g = gpd.sjoin(g, et, how="left", predicate="contains").drop(columns="index_right")
    g = g.dropna(subset=["mun_inegi"]).dissolve("mun_inegi").reset_index()
    return g

def main(zona, base_json, xlsx, salida):
    mun = municipios(base_json)
    print(zona, "municipios reconstruidos:", mun.mun_inegi.tolist())
    df = pd.read_excel(xlsx)
    pts = gpd.GeoDataFrame(df, geometry=gpd.points_from_xy(df.longitud, df.latitud), crs=4326)
    j = gpd.sjoin(pts, mun[["mun_inegi", "geometry"]], how="left", predicate="within").drop(columns="index_right")
    j = j[~j.index.duplicated()]
    j["mun_inegi"] = j["mun_inegi"].fillna("FUERA_DE_ZONA")
    # Tolerancia de borde (los límites del mapa base están simplificados): un anuncio que cae a <= 150 m de un municipio
    # de la zona y cuya ciudad del portal es ese mismo municipio se asigna a él. El resto queda FUERA_DE_ZONA y se retira.
    import unicodedata
    nz = lambda t: unicodedata.normalize("NFKD", str(t)).encode("ascii", "ignore").decode().lower().strip()
    fz = j[j.mun_inegi == "FUERA_DE_ZONA"]
    if len(fz):
        mp, fp = mun.to_crs(6372), fz.to_crs(6372)
        for i, r in fp.iterrows():
            d = mp.distance(r.geometry); k = d.idxmin()
            if d.min() <= 150 and nz(r.ciudad) == nz(mp.loc[k, "mun_inegi"]):
                j.loc[i, "mun_inegi"] = mp.loc[k, "mun_inegi"]; j.loc[i, "mun_corregido"] = 1
    if "mun_corregido" in j: j["mun_corregido"] = j["mun_corregido"].fillna(0).astype(int)
    for c in j.columns:
        if j[c].dtype == "object" and c != "geometry": j[c] = j[c].astype(str)
    m = (j.grupo.astype(str) == "residencial") & (j.operacion.astype(str) == "venta") & (pd.to_numeric(j.precio, errors="coerce") <= PRECIO_MIN_RES_VENTA)
    excl, j = j[m], j[~m]
    os.makedirs(salida, exist_ok=True)
    j.to_crs(6372).to_file(f"{salida}/{zona.lower()}_base.gpkg", layer="propiedades", driver="GPKG", mode="w")
    excl.drop(columns="geometry").to_csv(f"{salida}/{zona.lower()}_excluidos_precio.csv", index=False, encoding="utf-8-sig")
    print(f"  anuncios {len(df)} | excluidos por precio {len(excl)} | quedan {len(j)} | fuera de zona {(j.mun_inegi=='FUERA_DE_ZONA').sum()}")
    print("  por municipio:", j.mun_inegi.value_counts().to_dict())

if __name__ == "__main__":
    main(*sys.argv[1:5])
