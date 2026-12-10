# Tablero de oferta inmobiliaria · Urbana Solutions

Un solo despliegue para cuatro zonas metropolitanas: **Guadalajara, Valle de Toluca, Querétaro y Mérida**. El encabezado dice
"Zona Metropolitana de" y un desplegable elige la zona. Cada zona se carga y se calcula por separado (nunca se juntan);
al cambiar de zona se limpian los filtros. Una zona sin archivo de anuncios aparece como "sin datos" y no se puede elegir.

Página web con cinco vistas, réplica del tablero de Power BI de las otras zonas: **Resumen**, **Habitacional**,
**Colonias**, **Terrenos** y **Comercial e industrial**. Filtros de operación (renta/venta), municipio, tipo y
segmento o clase; tarjetas, barras de promedio y mediana $/m², histograma, dispersión, tabla de colonias y mapa
de hexágonos con la mediana de $/m².

El servidor guarda la base y solo entrega agregados (conteos, promedios, medianas, P25–P75, hexágonos con 3 o
más anuncios, colonias con 3 o más) y pares superficie–precio sin identificador ni ubicación para la dispersión.

```
app/main.py               API (FastAPI) y página, con código de acceso y límite de consultas
datos/anuncios_<zona>.json.gz  base del tablero por zona (sale de scripts/preparar_datos.py)
datos/base_<zona>.json.gz      mapa base por zona (límite, municipios, vías, mancha urbana; INEGI 2020 y OSM)
                              zonas: zmg, zmvt, zmq, zmm
static/app.js, app.css    cliente; static/armar_index.py los une con el logo en static/index.html
```

## Reglas de cálculo
- $/m² con superficie construida; en terrenos, con superficie de terreno.
- Outliers: valla superior de Tukey (Q3 + 1.5·IQR) por operación × grupo, aplicada en `limpieza_zm_v2`.
- Depuración adicional del tablero (`scripts/preparar_datos.py`): superficies imposibles, anuncios repetidos
  (mismo tipo, operación, colonia, precio y m²) y $/m² atípicamente bajo (valla inferior de Tukey sobre el log del $/m²).
  Con el crudo del 13/11/2026: 2,783 → 2,731 anuncios (11 superficies imposibles, 16 repetidos, 25 $/m² muy bajos).
- "Casa con uso de suelo" se cuenta como casa.
- Segmentos residenciales por m² construidos: Básica ≤ 60, Media ≤ 120, Media alta ≤ 250, Premium > 250.
- Clases de terreno: T1 Lote habitacional ≤ 300 m², T2 Lote mediano ≤ 1,000, T3 Predio ≤ 10,000, T4 Macrolote.
- Municipio según coordenadas (Marco Geoestadístico INEGI 2020), no según lo que dice el portal.
- Precios de oferta, no de cierre.

## Actualizar
1. Correr `limpieza_zm_v2_con_GDL.py` y `procesar_marco.py <ZONA>` con el crudo nuevo.
2. `python scripts/preparar_datos.py RUTA/02_procesado/<zona>_base.gpkg` (una vez por zona: zmg, zmvt, zmq, zmm)
   - Valle de Toluca, Querétaro y Mérida (10/12/2026): sin el Marco Geoestadístico de esos estados a la mano, el
     municipio se asigna con `python scripts/municipios_desde_mapa.py ZONA datos/base_<zona>.json.gz Dashboard_ZM_X.xlsx SALIDA`,
     que usa los límites municipales INEGI 2020 del mapa base (simplificados ~30 m). Probado en Guadalajara contra el
     Marco completo: coincide en 3,275 de 3,278 anuncios. Las reglas de limpieza y filtros son las mismas de Guadalajara.
3. Commit y push a `main`: Render vuelve a publicar solo.

## Probar en la PC
```
pip install -r requirements.txt
uvicorn app.main:app --reload
```
Sin `CODIGOS_ACCESO` la página queda abierta (solo para pruebas). En Render: `CODIGOS_ACCESO`, `SECRETO`, `HORAS_SESION`.
