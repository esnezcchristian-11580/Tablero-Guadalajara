"""Une logo, estilos y app.js en static/index.html. Correr tras editar app.js o app.css: python static/armar_index.py"""
from pathlib import Path
D = Path(__file__).parent
logo, fav = (D / "logo.txt").read_text().strip(), (D / "favicon.txt").read_text().strip()
html = f"""<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Tablero de oferta inmobiliaria · Urbana Solutions</title>
<link rel="icon" type="image/png" href="{fav}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Montserrat:wght@500;600;700&family=Open+Sans:wght@400;600&display=swap">
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css">
<style>{(D / "app.css").read_text(encoding="utf-8")}</style></head>
<body>
<header class="top"><div class="bar">
  <div class="brand"><img src="{logo}" alt="Urbana Solutions"><div><b>Urbana Solutions</b><label class="zona" for="sel-zona"><span>Zona Metropolitana de</span><select id="sel-zona" aria-label="Zona metropolitana"><option>Guadalajara</option></select></label></div></div>
  <nav class="tabs" id="tabs" aria-label="Páginas"></nav>
</div></header>
<main id="contenido"><p class="vacio">Cargando…</p></main>
<script src="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js"></script>
<script>{(D / "app.js").read_text(encoding="utf-8")}</script>
</body></html>"""
(D / "index.html").write_text(html, encoding="utf-8")
print("index.html", len(html), "bytes")
