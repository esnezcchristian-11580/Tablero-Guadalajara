"""Tablero de oferta inmobiliaria · Urbana Solutions · ZM Guadalajara, Valle de Toluca, Querétaro y Mérida.

El navegador solo recibe agregados (conteos, promedios, medianas, percentiles, histogramas, hexágonos con 3 o más
anuncios) y, para la dispersión, pares superficie–precio sin identificador ni ubicación. La base de anuncios se queda
en el servidor.

Variables de entorno: CODIGOS_ACCESO (separados por coma; sin ella la página queda abierta, solo para pruebas),
SECRETO (firma de la sesión), HORAS_SESION (12).
"""
import gzip, hashlib, hmac, json, math, os, time
from collections import defaultdict, deque
from pathlib import Path

import h3
import numpy as np
import pandas as pd
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field

RAIZ = Path(__file__).resolve().parent.parent
CODIGOS = {c.strip() for c in os.environ.get("CODIGOS_ACCESO", "").split(",") if c.strip()}
SECRETO = os.environ.get("SECRETO", "solo-para-pruebas-locales").encode()
HORAS = float(os.environ.get("HORAS_SESION", "12"))
MIN_HEX = 3          # anuncios mínimos para pintar un hexágono (criterio de 3 comparables)
MIN_COLONIA = 3      # anuncios mínimos para listar una colonia

# Zonas metropolitanas del tablero, en el orden del selector. Cada una se calcula por separado (nunca se juntan):
# datos/anuncios_<zona>.json.gz sale de scripts/preparar_datos.py y datos/base_<zona>.json.gz es su mapa base.
# Una zona sin archivo de anuncios aparece en el selector como "sin datos" y no se puede elegir.
NOMBRES = {"zmg": "Guadalajara", "zmvt": "Valle de Toluca", "zmq": "Querétaro", "zmm": "Mérida"}
GRUPOS = {"residencial": "Habitacional", "terreno": "Terreno", "comind": "Comercial e industrial"}
ORDEN_CAT = {"residencial": ["Básica", "Media", "Media alta", "Premium"],
             "terreno": ["T1 Lote habitacional", "T2 Lote mediano", "T3 Predio", "T4 Macrolote"]}


def _cargar(z):
    fa, fb = RAIZ / "datos" / f"anuncios_{z}.json.gz", RAIZ / "datos" / f"base_{z}.json.gz"
    if not (fa.exists() and fb.exists()):
        return None
    with gzip.open(fa, "rt", encoding="utf-8") as f:
        j = json.load(f)
    df = pd.DataFrame(j["a"])
    # "Casa con uso de suelo" se cuenta como casa (decisión 03/12/2026: son pocas y no forman un submercado propio)
    df.loc[df.tipo_propiedad == "casa con uso de suelo", "tipo_propiedad"] = "casa"
    with gzip.open(fb, "rt", encoding="utf-8") as f:
        base = json.load(f)
    return {"meta": j["meta"], "df": df, "base": base,
            "municipios": df.groupby("mun_inegi").size().sort_values(ascending=False).index.tolist()}


ZONAS = {z: d for z in NOMBRES if (d := _cargar(z)) is not None}
if not ZONAS:
    raise SystemExit("No hay ninguna zona con datos en datos/ (anuncios_<zona>.json.gz y base_<zona>.json.gz).")
ZONA_INICIAL = next(iter(ZONAS))


def _zona(z):
    if z not in ZONAS:
        raise HTTPException(404, "Zona sin datos.")
    return ZONAS[z]


app = FastAPI(title="Tablero de oferta inmobiliaria", docs_url=None, redoc_url=None, openapi_url=None)


# ---------------------------------------------------------------- sesión y límites
def _firma(exp):
    return hmac.new(SECRETO, str(exp).encode(), hashlib.sha256).hexdigest()


def _sesion_valida(req):
    if not CODIGOS:
        return True
    try:
        exp, firma = req.cookies.get("tg_sesion", "").split(".")
        return int(exp) > time.time() and hmac.compare_digest(firma, _firma(int(exp)))
    except ValueError:
        return False


VENTANAS = defaultdict(deque)
LIMITES = {"general": (150, 60), "sesion": (10, 600)}


def _limite(req, tipo):
    ip = (req.headers.get("x-forwarded-for") or (req.client.host if req.client else "?")).split(",")[0].strip()
    n, seg = LIMITES[tipo]
    q, ahora = VENTANAS[(ip, tipo)], time.time()
    while q and q[0] < ahora - seg:
        q.popleft()
    if len(q) >= n:
        raise HTTPException(429, "Demasiadas consultas seguidas. Espera un minuto.")
    q.append(ahora)


def _guard(req):
    _limite(req, "general")
    if not _sesion_valida(req):
        raise HTTPException(401, "Sesión vencida o sin código de acceso.")


@app.middleware("http")
async def cabeceras(request: Request, call_next):
    r = await call_next(request)
    if "Cache-Control" not in r.headers:
        r.headers["Cache-Control"] = "no-store" if request.url.path.startswith("/api/") else "no-cache"
    r.headers["X-Robots-Tag"] = "noindex, nofollow"
    r.headers["X-Content-Type-Options"] = "nosniff"
    r.headers["Referrer-Policy"] = "no-referrer"
    return r


@app.get("/", include_in_schema=False)
def pagina():
    return FileResponse(RAIZ / "static" / "index.html", media_type="text/html")


@app.get("/salud", include_in_schema=False)
def salud():
    return {"ok": True}


class Codigo(BaseModel):
    codigo: str = Field(max_length=200)


@app.get("/api/sesion")
def estado(req: Request):
    return {"requiere_codigo": bool(CODIGOS), "activa": _sesion_valida(req)}


@app.post("/api/sesion")
def abrir(c: Codigo, req: Request, resp: Response):
    _limite(req, "sesion")
    if CODIGOS and not any(hmac.compare_digest(c.codigo.strip(), k) for k in CODIGOS):
        raise HTTPException(401, "Código incorrecto.")
    exp = int(time.time() + HORAS * 3600)
    resp.set_cookie("tg_sesion", f"{exp}.{_firma(exp)}", max_age=int(HORAS * 3600), httponly=True, samesite="strict",
                    secure=req.url.scheme == "https" or req.headers.get("x-forwarded-proto") == "https")
    return {"ok": True}


# ---------------------------------------------------------------- estadísticos
def _stats(d):
    if not len(d):
        return {"n": 0}
    pm, pr, m2 = d.precio_m2, d.precio, d.m2
    return {"n": int(len(d)), "prom_m2": float(pm.mean()), "med_m2": float(pm.median()),
            "p25_m2": float(pm.quantile(.25)), "p75_m2": float(pm.quantile(.75)),
            "prom_precio": float(pr.mean()), "med_precio": float(pr.median()),
            "prom_sup": float(m2.mean()), "med_sup": float(m2.median())}


def _por(d, col, orden=None):
    g = d.groupby(col).precio_m2.agg(["mean", "median", "size"])
    filas = [{"k": k, "prom": float(r["mean"]), "med": float(r["median"]), "n": int(r["size"])} for k, r in g.iterrows()]
    if orden:
        filas.sort(key=lambda f: orden.index(f["k"]) if f["k"] in orden else 99)
    else:
        filas.sort(key=lambda f: -f["prom"])
    return filas


def _ancho(lo, hi):
    """Ancho de clase 'redondo' para ~15 barras."""
    if hi <= lo:
        return 1.0
    crudo = (hi - lo) / 15
    e = 10 ** math.floor(math.log10(crudo))
    return min((m * e for m in (1, 2, 2.5, 5, 10) if m * e >= crudo), default=10 * e)


def _histograma(d):
    v = d.precio_m2.to_numpy()
    if not len(v):
        return {"ancho": 0, "barras": []}
    w = _ancho(float(v.min()), float(v.max()))
    k = np.floor(v / w).astype(int)
    c = pd.Series(k).value_counts().sort_index()
    return {"ancho": w, "barras": [{"desde": float(i * w), "n": int(n)} for i, n in c.items()]}


def _hexes(d):
    out = []
    for cell, g in d.groupby("h3"):
        if len(g) >= MIN_HEX:
            out.append({"b": [[round(a, 5), round(o, 5)] for a, o in h3.cell_to_boundary(cell)],
                        "med": float(g.precio_m2.median()), "n": int(len(g))})
    return out


def _colonias(d):
    d = d[d.ubic_dudosa == 0]       # anuncios cuya coordenada no corresponde con su colonia: fuera de las cifras por colonia
    g = d.groupby(["colonia", "mun_inegi"]).precio_m2
    t = pd.DataFrame({"n": g.size(), "prom": g.mean(), "med": g.median(), "p25": g.quantile(.25), "p75": g.quantile(.75)}).reset_index()
    t = t[(t.n >= MIN_COLONIA) & (t.colonia != "Sin colonia")].sort_values("med", ascending=False)
    return [{"colonia": r.colonia, "mun": r.mun_inegi, "n": int(r.n), "prom": float(r.prom), "med": float(r.med),
             "p25": float(r.p25), "p75": float(r.p75)} for r in t.itertuples()]


def _lista(s):
    return [x for x in (s or "").split("|") if x]


# ---------------------------------------------------------------- vistas
@app.get("/api/zonas")
def zonas(req: Request):
    _guard(req)
    return {"zonas": [{"k": z, "nombre": n, "disponible": z in ZONAS} for z, n in NOMBRES.items()], "inicial": ZONA_INICIAL}


@app.get("/api/meta")
def meta(req: Request, zona: str = ZONA_INICIAL):
    _guard(req)
    Z = _zona(zona)
    return {"zona": zona, "nombre": NOMBRES[zona], "fechas": [Z["meta"]["fecha_min"], Z["meta"]["fecha_max"]],
            "municipios": Z["municipios"], "bbox": Z["base"]["bbox"]}


@app.get("/api/base")
def base(req: Request, zona: str = ZONA_INICIAL):
    _guard(req)
    return JSONResponse(_zona(zona)["base"], headers={"Cache-Control": "private, max-age=86400"})


@app.get("/api/resumen")
def resumen(req: Request, op: str = "venta", zona: str = ZONA_INICIAL):
    _guard(req)
    Z = _zona(zona)
    DF, MUNICIPIOS = Z["df"], Z["municipios"]
    d = DF[DF.operacion == op]
    comp = []
    for m in MUNICIPIOS:
        x = d[(d.mun_inegi == m) & d.grupo.isin(GRUPOS)]
        comp.append({"mun": m, "n": int(len(x)), **{g: int((x.grupo == g).sum()) for g in GRUPOS}})
    return {"total": int(len(DF)), "venta": int((DF.operacion == "venta").sum()), "renta": int((DF.operacion == "renta").sum()),
            "municipios": int(DF.mun_inegi.nunique()),
            "grupos": [{"g": g, "nombre": n, **_stats(d[d.grupo == g])} for g, n in GRUPOS.items()],
            "composicion": comp, "hexes": _hexes(d[d.grupo == "residencial"])}


@app.get("/api/vista/{grupo}")
def vista(grupo: str, req: Request, op: str = "venta", mun: str = "", tipo: str = "", cat: str = "", col: str = "",
          zona: str = ZONA_INICIAL):
    _guard(req)
    if grupo not in GRUPOS:
        raise HTTPException(404, "Vista no disponible.")
    Z = _zona(zona)
    DF, MUNICIPIOS = Z["df"], Z["municipios"]
    base_g = DF[(DF.grupo == grupo) & (DF.operacion == op)]
    col_cat = "segmento" if grupo == "residencial" else "clase" if grupo == "terreno" else None
    opciones = {"municipios": [m for m in MUNICIPIOS if m in set(base_g.mun_inegi)],
                "tipos": sorted(base_g.tipo_propiedad.unique().tolist()),
                "categorias": [c for c in ORDEN_CAT.get(grupo, []) if col_cat and c in set(base_g[col_cat])]}
    d = base_g
    if _lista(mun):
        d = d[d.mun_inegi.isin(_lista(mun))]
    if _lista(tipo):
        d = d[d.tipo_propiedad.isin(_lista(tipo))]
    if col_cat and _lista(cat):
        d = d[d[col_cat].isin(_lista(cat))]
    cols = _colonias(d)
    sel, d_kpi = None, d
    if col and "|" in col:                      # colonia elegida en la tabla: "colonia|municipio"
        c_, m_ = col.split("|", 1)
        x = d[(d.colonia == c_) & (d.mun_inegi == m_) & (d.ubic_dudosa == 0)]
        if len(x):
            sel, d_kpi = {"colonia": c_, "mun": m_,
                          "hexes": [[[round(a, 5), round(o, 5)] for a, o in h3.cell_to_boundary(c)] for c in x.h3.unique()]}, x
    return {"opciones": opciones, "kpi": _stats(d_kpi), "colonias_n": len(cols), "seleccion": sel,
            "por_mun": _por(d, "mun_inegi"), "por_tipo": _por(d, "tipo_propiedad"),
            "por_cat": _por(d, col_cat, ORDEN_CAT[grupo]) if col_cat else [],
            "histograma": _histograma(d),
            "dispersion": [[round(a, 1), int(b), t] for a, b, t in zip(d.m2, d.precio, d.tipo_propiedad)],
            "hexes": _hexes(d), "colonias": cols,
            "colonias_total": _stats(d[(d.ubic_dudosa == 0) & d.set_index(["colonia", "mun_inegi"]).index.isin([(c["colonia"], c["mun"]) for c in cols])])}
