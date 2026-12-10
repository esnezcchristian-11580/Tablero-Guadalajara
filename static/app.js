// Tablero de oferta · Urbana Solutions · selector de zona metropolitana. Todo dato llega agregado desde el servidor.
(() => {
const $ = s => document.querySelector(s);
const nf = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 0 });
const n1 = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const n2 = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const m2f = v => v == null ? "—" : "$" + nf.format(Math.round(v));                       // $/m²
const mill = v => v == null ? "—" : (v >= 1e6 ? "$" + n2.format(v / 1e6) + " millones" : "$" + nf.format(Math.round(v / 1000)) + " mil");
const supf = v => v == null ? "—" : nf.format(Math.round(v));
const corto = v => v >= 1e6 ? n1.format(v / 1e6).replace(/\.0$/, "") + " mill." : v >= 1000 ? nf.format(v / 1000) + " mil" : nf.format(v);
const cap = s => String(s).charAt(0).toUpperCase() + String(s).slice(1);
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

const PAGINAS = {
  resumen: { tab: "Resumen", titulo: "ZM", sub: "Oferta publicada" },   // el título se completa con la zona elegida
  residencial: { tab: "Habitacional", grupo: "residencial", titulo: "Habitacional ¿Cuánto vale y por qué?", sub: "Casa, casa en condominio y departamentos", cat: "Segmento" },
  colonias: { tab: "Colonias", grupo: "residencial", titulo: "Colonias ¿Cuánto en la zona?", sub: "Casa, casa en condominio y departamentos", cat: "Segmento" },
  terreno: { tab: "Terrenos", grupo: "terreno", titulo: "Terrenos", sub: "Terrenos, terrenos comerciales e industriales", cat: "Clase" },
  comind: { tab: "Comercial e industrial", grupo: "comind", titulo: "Comercial e Industrial", sub: "Locales, bodegas, naves y oficinas" },
};
const F = {};   // filtros por grupo
for (const g of ["residencial", "terreno", "comind"]) F[g] = { mun: new Set(), tipo: new Set(), cat: new Set() };
let S = { p: "resumen", op: "venta", zona: null, zonas: [], meta: null, base: null, col: null };   // col: "colonia|municipio" elegida en la tabla
try { const p = localStorage.getItem("tg-p"); if (PAGINAS[p]) S.p = p; } catch (e) {}
const conZona = path => path + (path.includes("?") ? "&" : "?") + "zona=" + encodeURIComponent(S.zona);

async function api(path) {
  const r = await fetch(path, { credentials: "same-origin" });
  if (r.status === 401) { acceso(); throw new Error("sesion"); }
  if (!r.ok) { let m = "Error del servidor."; try { m = (await r.json()).detail || m; } catch (e) {} throw new Error(m); }
  return r.json();
}
function acceso(msg) {
  let o = $("#acceso"); if (!o) { o = document.createElement("div"); o.id = "acceso"; document.body.appendChild(o); }
  o.innerHTML = `<form id="f-acc"><h2>Acceso</h2><p>Escribe el código que te compartió Urbana Solutions.</p><input id="in-cod" type="password" autocomplete="current-password" required aria-label="Código">${msg ? `<p class="warn">${esc(msg)}</p>` : ""}<button type="submit">Entrar</button></form>`;
  $("#in-cod").focus();
  $("#f-acc").addEventListener("submit", async ev => {
    ev.preventDefault();
    const r = await fetch("/api/sesion", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ codigo: $("#in-cod").value }) });
    if (r.ok) { o.remove(); iniciar(); } else { let m = "Código incorrecto."; try { m = (await r.json()).detail || m; } catch (e) {} acceso(m); }
  });
}

// ---------------------------------------------------------------- tooltip (siempre textContent)
const tip = document.createElement("div"); tip.id = "tip"; document.body.appendChild(tip);
function mostrarTip(ev, el) {
  tip.replaceChildren();
  const b = document.createElement("b"); b.textContent = el.dataset.v || ""; tip.appendChild(b);
  (el.dataset.d || "").split("\n").filter(Boolean).forEach(l => { const s = document.createElement("div"); s.textContent = l; tip.appendChild(s); });
  tip.style.display = "block";
  const w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = Math.min(ev.clientX + 14, innerWidth - w - 8) + "px"; tip.style.top = Math.max(8, ev.clientY - h - 12) + "px";
}
document.addEventListener("pointermove", ev => { const el = ev.target.closest && ev.target.closest("[data-v]"); if (el) mostrarTip(ev, el); else tip.style.display = "none"; });
document.addEventListener("focusin", ev => { const el = ev.target.closest && ev.target.closest("[data-v]"); if (el) { const r = el.getBoundingClientRect(); mostrarTip({ clientX: r.right, clientY: r.top }, el); } });
const T = (v, d) => `data-v="${esc(v)}" data-d="${esc(d)}"`;

// ---------------------------------------------------------------- gráficas SVG
function ticks(max, n = 5) {
  if (!(max > 0)) return [0, 1];
  const raw = max / n, e = 10 ** Math.floor(Math.log10(raw)), st = [1, 2, 2.5, 5, 10].map(m => m * e).find(s => s >= raw);
  const out = []; for (let v = 0; v <= max + st * 0.001; v += st) out.push(v); if (out[out.length - 1] < max) out.push(out[out.length - 1] + st); return out;
}
const barH = (x, y, w, h, col, extra) => w <= 0 ? "" : `<path d="M${x},${y}h${Math.max(0, w - 4)}a4,4 0 0 1 4,4v${h - 8}a4,4 0 0 1 -4,4h${-Math.max(0, w - 4)}z" fill="${col}" ${extra}/>`;
const barV = (x, y0, w, h, col, extra) => h <= 0 ? "" : `<path d="M${x},${y0}v${-Math.max(0, h - 4)}a4,4 0 0 1 4,-4h${w - 8}a4,4 0 0 1 4,4v${Math.max(0, h - 4)}z" fill="${col}" ${extra}/>`;
const LEY_PM = `<div class="leyenda"><span><i style="background:var(--s-prom)"></i>Promedio $/m²</span><span><i style="background:var(--s-med)"></i>Mediana $/m²</span></div>`;

function graficaPM(filas, etiqueta = cap, W = 560) {         // barras horizontales: promedio y mediana $/m²
  if (!filas.length) return `<div class="vacio">Sin anuncios con estos filtros.</div>`;
  const L = Math.min(170, 14 + 6.6 * Math.max(...filas.map(f => etiqueta(f.k).length))), R = 64, bh = 12, gap = 2, band = 2 * bh + gap + 16, H = filas.length * band + 34;
  const tk = ticks(Math.max(...filas.map(f => Math.max(f.prom, f.med)))), mx = tk[tk.length - 1], sx = v => (v / mx) * (W - L - R);
  let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Promedio y mediana de precio por m²">`;
  tk.forEach(t => s += `<line x1="${L + sx(t)}" x2="${L + sx(t)}" y1="4" y2="${H - 24}" stroke="var(--grid)"/><text x="${L + sx(t)}" y="${H - 8}" font-size="11" text-anchor="middle" fill="var(--muted)">$${corto(t)}</text>`);
  filas.forEach((f, i) => {
    const y = 8 + i * band, d = `${f.n} anuncios`;
    s += `<text x="${L - 10}" y="${y + bh + 4}" font-size="12" text-anchor="end" fill="var(--ink)">${esc(etiqueta(f.k))}</text>`;
    s += barH(L, y, sx(f.prom), bh, "var(--s-prom)", T(m2f(f.prom) + " promedio $/m²", etiqueta(f.k) + "\n" + d));
    s += barH(L, y + bh + gap, sx(f.med), bh, "var(--s-med)", T(m2f(f.med) + " mediana $/m²", etiqueta(f.k) + "\n" + d));
    s += `<text x="${L + Math.max(sx(f.prom), sx(f.med)) + 6}" y="${y + bh + 4}" font-size="11" fill="var(--muted)">${m2f(f.med)}</text>`;
  });
  return s + `<line x1="${L}" x2="${L}" y1="4" y2="${H - 24}" stroke="var(--acero)"/></svg>` + LEY_PM;
}

function graficaPMv(filas) {                                 // columnas: promedio y mediana por segmento/clase
  if (!filas.length) return `<div class="vacio">Sin anuncios con estos filtros.</div>`;
  const W = 420, H = 260, L = 56, B = 40, Tp = 10, bw = 18, gap = 2;
  const tk = ticks(Math.max(...filas.map(f => Math.max(f.prom, f.med)))), mx = tk[tk.length - 1], sy = v => (v / mx) * (H - B - Tp);
  const band = (W - L - 10) / filas.length;
  let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Promedio y mediana por segmento">`;
  tk.forEach(t => s += `<line x1="${L}" x2="${W - 10}" y1="${H - B - sy(t)}" y2="${H - B - sy(t)}" stroke="var(--grid)"/><text x="${L - 8}" y="${H - B - sy(t) + 4}" font-size="11" text-anchor="end" fill="var(--muted)">$${corto(t)}</text>`);
  filas.forEach((f, i) => {
    const cx = L + band * i + band / 2, d = `${f.k}\n${f.n} anuncios`;
    s += barV(cx - bw - gap / 2, H - B, bw, sy(f.prom), "var(--s-prom)", T(m2f(f.prom) + " promedio $/m²", d));
    s += barV(cx + gap / 2, H - B, bw, sy(f.med), "var(--s-med)", T(m2f(f.med) + " mediana $/m²", d));
    s += `<text x="${cx}" y="${H - B + 16}" font-size="11.5" text-anchor="middle" fill="var(--ink)">${esc(f.k.replace(/^T\d /, ""))}</text><text x="${cx}" y="${H - B + 30}" font-size="10.5" text-anchor="middle" fill="var(--muted)">${f.n}</text>`;
  });
  return s + `<line x1="${L}" x2="${W - 10}" y1="${H - B}" y2="${H - B}" stroke="var(--acero)"/></svg>` + LEY_PM;
}

function histograma(h) {
  if (!h.barras.length) return `<div class="vacio">Sin anuncios con estos filtros.</div>`;
  const first = h.barras[0].desde, last = h.barras[h.barras.length - 1].desde, nb = Math.round((last - first) / h.ancho) + 1;
  const W = 560, H = 250, L = 40, B = 44, Tp = 10, band = (W - L - 8) / nb, bw = Math.min(24, band - 2);
  const tk = ticks(Math.max(...h.barras.map(b => b.n)), 4), mx = tk[tk.length - 1], sy = v => (v / mx) * (H - B - Tp);
  const etq = Math.ceil(nb / 12);
  let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Distribución de precio por m²">`;
  tk.forEach(t => s += `<line x1="${L}" x2="${W - 8}" y1="${H - B - sy(t)}" y2="${H - B - sy(t)}" stroke="var(--grid)"/><text x="${L - 8}" y="${H - B - sy(t) + 4}" font-size="11" text-anchor="end" fill="var(--muted)">${nf.format(t)}</text>`);
  const porI = Object.fromEntries(h.barras.map(b => [Math.round((b.desde - first) / h.ancho), b]));
  for (let i = 0; i < nb; i++) {
    const b = porI[i], x = L + band * i + (band - bw) / 2, desde = first + i * h.ancho;
    if (b) s += barV(x, H - B, bw, sy(b.n), "var(--navy)", T(`${b.n} anuncios`, `$${nf.format(desde)} a $${nf.format(desde + h.ancho)} por m²`));
    if (i % etq === 0) s += `<text x="${x + bw / 2}" y="${H - B + 16}" font-size="10.5" text-anchor="middle" fill="var(--muted)">${corto(desde)}</text>`;
  }
  return s + `<line x1="${L}" x2="${W - 8}" y1="${H - B}" y2="${H - B}" stroke="var(--acero)"/><text x="${(W + L) / 2}" y="${H - 6}" font-size="11" text-anchor="middle" fill="var(--muted)">Precio por m²</text></svg>`;
}

// Paleta de visualización Urbana Solutions, en orden estricto; el 7.º (gris) es la categoría residual "Otros"
const TONOS = ["#2E4152", "#3D7A8A", "#D49A3A", "#C06C5C", "#6B8E78", "#7D6B8A", "#95A5A6"];
function dispersion(pts) {
  if (!pts.length) return `<div class="vacio">Sin anuncios con estos filtros.</div>`;
  const cnt = {}; pts.forEach(p => cnt[p[2]] = (cnt[p[2]] || 0) + 1);
  const tipos = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a]);
  const col = Object.fromEntries(tipos.map((t, i) => [t, i < 6 ? TONOS[i] : TONOS[6]]));
  const W = 560, H = 270, L = 84, B = 36, Tp = 10, R = 16;
  const q = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))]; };
  const xmax = q(pts.map(p => p[0]), 0.99) * 1.05, ymax = q(pts.map(p => p[1]), 0.99) * 1.05;
  const tx = ticks(xmax, 5), ty = ticks(ymax, 4), XM = tx[tx.length - 1], YM = ty[ty.length - 1];
  const sx = v => L + (Math.min(v, XM) / XM) * (W - L - R), sy = v => H - B - (Math.min(v, YM) / YM) * (H - B - Tp);
  let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Superficie contra precio">`;
  tx.forEach(t => s += `<line x1="${sx(t)}" x2="${sx(t)}" y1="${Tp}" y2="${H - B}" stroke="var(--grid)"/><text x="${sx(t)}" y="${H - B + 16}" font-size="11" text-anchor="middle" fill="var(--muted)">${nf.format(t)}</text>`);
  ty.forEach(t => s += `<line x1="${L}" x2="${W - R}" y1="${sy(t)}" y2="${sy(t)}" stroke="var(--grid)"/><text x="${L - 8}" y="${sy(t) + 4}" font-size="11" text-anchor="end" fill="var(--muted)">$${corto(t)}</text>`);
  [...pts].sort((a, b) => tipos.indexOf(b[2]) - tipos.indexOf(a[2])).forEach(p => {
    const fuera = p[0] > XM || p[1] > YM;
    s += `<g ${T(mill(p[1]), `${cap(p[2])}\n${nf.format(p[0])} m² · ${m2f(p[1] / p[0])}/m²${fuera ? "\n(fuera de escala: se dibuja en el borde)" : ""}`)}><circle cx="${sx(p[0])}" cy="${sy(p[1])}" r="9" fill="transparent"/><circle cx="${sx(p[0])}" cy="${sy(p[1])}" r="4" fill="${col[p[2]]}" fill-opacity=".8" stroke="var(--surface)" stroke-width="1.5"/></g>`;
  });
  s += `<text x="${(W + L) / 2}" y="${H - 4}" font-size="11" text-anchor="middle" fill="var(--muted)">Metros cuadrados</text></svg>`;
  const otros = tipos.slice(6), ley = tipos.slice(0, 6).map(t => `<span><i class="pt" style="background:${col[t]}"></i>${esc(cap(t))} (${cnt[t]})</span>`);
  if (otros.length) ley.push(`<span><i class="pt" style="background:${TONOS[6]}"></i>Otros (${otros.reduce((x, t) => x + cnt[t], 0)})</span>`);
  return s + `<div class="leyenda">${ley.join("")}</div>`;
}

function composicion(comp) {
  const G = [["residencial", "Habitacional", "var(--g-res)"], ["terreno", "Terreno", "var(--g-ter)"], ["comind", "Comercial e industrial", "var(--g-com)"]];
  const W = 560, L = 150, R = 12, bh = 22, band = 34, H = comp.length * band + 34, ancho = W - L - R;
  let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Composición de la oferta por municipio">`;
  [0, .5, 1].forEach(t => s += `<line x1="${L + t * ancho}" x2="${L + t * ancho}" y1="4" y2="${H - 24}" stroke="var(--grid)"/><text x="${L + t * ancho}" y="${H - 8}" font-size="11" text-anchor="middle" fill="var(--muted)">${t * 100}%</text>`);
  comp.forEach((c, i) => {
    const y = 8 + i * band; let x = L;
    s += `<text x="${L - 10}" y="${y + bh / 2 + 4}" font-size="12" text-anchor="end" fill="var(--ink)">${esc(c.mun)}</text>`;
    G.forEach(([k, nom, col]) => {
      if (!c.n || !c[k]) return; const w = (c[k] / c.n) * ancho;
      s += `<rect x="${x}" y="${y}" width="${Math.max(0, w - 2)}" height="${bh}" fill="${col}" ${T(`${Math.round(c[k] / c.n * 100)}% · ${c[k]} anuncios`, `${c.mun}\n${nom}`)}/>`;
      x += w;
    });
  });
  return s + `</svg><div class="leyenda">${G.map(([, n, c]) => `<span><i style="background:${c}"></i>${n}</span>`).join("")}</div>`;
}

// ---------------------------------------------------------------- mapa de hexágonos
let mapa = null;
function dibujarMapa(id, hexes, titulo, sel) {
  if (mapa) { mapa.remove(); mapa = null; }
  const el = document.getElementById(id); if (!el || !S.base) return;
  mapa = L.map(el, { preferCanvas: true, zoomSnap: 0.5, minZoom: 9, attributionControl: true });
  mapa.attributionControl.setPrefix("").addAttribution("© OpenStreetMap contributors · INEGI 2020 · Hexágonos H3 res. 8 (~0.7 km²)");
  const B = S.base, dec = decodePolyline, r = L.canvas({ padding: 0.3 });
  B.mancha.forEach(x => L.polygon(x.map(dec), { renderer: r, stroke: false, fillColor: "#E9ECEE", fillOpacity: 1, interactive: false }).addTo(mapa));
  B.vias_primarias.forEach(x => L.polyline(dec(x), { renderer: r, color: "#C7C9CB", weight: 1.2, interactive: false }).addTo(mapa));
  B.municipios.forEach(x => L.polyline(dec(x), { renderer: r, color: "#64748B", weight: 1, dashArray: "4 4", interactive: false }).addTo(mapa));
  B.limite.forEach(x => L.polygon(x.map(dec), { renderer: r, color: "#2E4152", weight: 1.6, fill: false, interactive: false }).addTo(mapa));
  const v = hexes.map(h => h.med).sort((a, b) => a - b), q = p => v[Math.floor(p * (v.length - 1))];
  const cortes = v.length ? [q(.2), q(.4), q(.6), q(.8)] : [];
  const RAMPA = ["#E2E4E6", "#B3BCC5", "#8494A3", "#566A7C", "#2E4152"];   // un solo tono (Azul Pizarra), de claro a oscuro
  const clase = m => cortes.filter(c => m > c).length;
  hexes.forEach(h => L.polygon(h.b, { renderer: r, color: "#fff", weight: 0.6, fillColor: RAMPA[clase(h.med)], fillOpacity: 0.85 })
    .bindTooltip(`<b>${m2f(h.med)}/m²</b> mediana<br>${h.n} anuncios`, { sticky: true }).addTo(mapa));
  B.municipios_etiquetas.forEach(([a, o, n]) => L.tooltip({ permanent: true, direction: "center", className: "lbl-mun", interactive: false }).setLatLng([a, o]).setContent(esc(n)).addTo(mapa));
  if (sel && sel.hexes.length) {
    const g = L.featureGroup(sel.hexes.map(h => L.polygon(h, { renderer: r, color: "#D49A3A", weight: 2.5, fill: false, interactive: false }))).addTo(mapa);
    mapa.fitBounds(g.getBounds(), { padding: [60, 60], maxZoom: 14 });
  } else { const b = B.bbox; mapa.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: [8, 8] }); }
  if (v.length) {
    const ley = L.control({ position: "bottomleft" });
    ley.onAdd = () => { const d = L.DomUtil.create("div", "leg-mapa"); const lim = [v[0], ...cortes, v[v.length - 1]];
      d.innerHTML = `<b>${esc(titulo)}</b><br>` + RAMPA.map((c, i) => `<i style="background:${c}"></i>${m2f(lim[i])} – ${m2f(lim[i + 1])}`).join("<br>") ; return d; };
    ley.addTo(mapa);
  }
}
function decodePolyline(str) {
  let i = 0, lat = 0, lng = 0; const out = [];
  while (i < str.length) { for (const k of [0, 1]) { let sh = 0, res = 0, by; do { by = str.charCodeAt(i++) - 63; res |= (by & 0x1f) << sh; sh += 5; } while (by >= 0x20); const d = (res & 1) ? ~(res >> 1) : (res >> 1); if (k === 0) lat += d; else lng += d; } out.push([lat / 1e5, lng / 1e5]); }
  return out;
}

// ---------------------------------------------------------------- piezas de página
const fechaTxt = () => { if (!S.meta) return ""; const m = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]; const [a, b] = S.meta.fechas.map(f => f.split("-")); return `${+a[2]} ${m[a[1] - 1]} – ${+b[2]} ${m[b[1] - 1]} ${b[0]}`; };
const segOp = () => `<div class="seg" role="group" aria-label="Operación"><button data-op="renta" aria-pressed="${S.op === "renta"}">renta</button><button data-op="venta" aria-pressed="${S.op === "venta"}">venta</button></div>`;
function slicer(nombre, clave, opciones, sel) {
  if (!opciones.length) return "";
  return `<div class="slicer" role="group" aria-label="${esc(nombre)}"><div class="lbl">${esc(nombre)}${sel.size ? `<button data-limpia="${clave}">Quitar</button>` : ""}</div>${opciones.map(o => `<button class="op" data-f="${clave}" data-o="${esc(o)}" aria-pressed="${sel.has(o)}">${esc(o)}</button>`).join("")}</div>`;
}
const kpi = (t, v, s, largo) => `<div class="kpi"><h3>${t}</h3><div class="box"><div style="min-width:0;width:100%"><span class="v${largo ? " trunc" : ""}"${largo ? ` title="${v}"` : ""}>${v}</span>${s ? `<span class="s${largo ? " trunc" : ""}">${s}</span>` : ""}</div></div></div>`;
const kpi2 = (t, a, b) => `<div class="kpi"><h3>${t}</h3><div class="box dos"><div><span class="v">${a}</span><span class="s">promedio</span></div><div><span class="v">${b}</span><span class="s">mediana</span></div></div></div>`;
const encabezado = (pg, filtros) => `<div class="head"><div class="tt"><h1>${esc(pg.titulo)}</h1><p>${esc(pg.sub)}</p></div><div class="filtros">${filtros}</div></div>`;
const notaHex = `<p class="nota">Hexágono de ≈ 0.74 km², 3 anuncios o más</p>`;
const pie = `<p class="pie">Precios de oferta · Urbana Solutions</p>`;

async function pintar() {
  const pg = PAGINAS[S.p], cont = $("#contenido");
  document.querySelectorAll(".tab").forEach(b => b.setAttribute("aria-current", b.dataset.p === S.p ? "page" : "false"));
  try { localStorage.setItem("tg-p", S.p); } catch (e) {}
  if (S.p === "resumen") {
    const r = await api(conZona(`/api/resumen?op=${S.op}`));
    cont.innerHTML = encabezado({ titulo: `ZM ${S.meta.nombre}`, sub: pg.sub }, segOp()) +
      `<div class="kpis">${kpi("Anuncios analizados", nf.format(r.total))}${kpi("En venta", nf.format(r.venta))}${kpi("En renta", nf.format(r.renta))}${kpi("Municipios", r.municipios)}</div>
      <div class="grid g3" style="margin-bottom:16px">${r.grupos.map(g => `<div class="card bloque"><h2>${esc(g.nombre)} · ${nf.format(g.n)}</h2>${g.n ? `<dl>
        <div><dt>Promedio $/m²</dt><dd>${m2f(g.prom_m2)}</dd></div><div><dt>Mediana $/m²</dt><dd>${m2f(g.med_m2)}</dd></div>
        <div><dt>Rango P25–P75 $/m²</dt><dd>${m2f(g.p25_m2)} – ${m2f(g.p75_m2)}</dd></div><div><dt>Promedio precio</dt><dd>${mill(g.prom_precio)}</dd></div>
        <div><dt>Mediana precio</dt><dd>${mill(g.med_precio)}</dd></div></dl>` : `<p class="vacio">Sin anuncios en ${S.op}.</p>`}</div>`).join("")}</div>
      <div class="grid g12"><div class="card"><h2>Mediana $/m² habitacional por zona</h2><p class="sub">Casas y departamentos en ${S.op}</p><div id="mapa" class="mapa"></div>${notaHex}</div>
      <div class="card"><h2>Composición de la oferta por municipio</h2><p class="sub">Anuncios en ${S.op} por grupo</p>${composicion(r.composicion)}</div></div>${pie}`;
    bindComun(); dibujarMapa("mapa", r.hexes, "Mediana $/m²"); return;
  }
  const f = F[pg.grupo], q = new URLSearchParams({ op: S.op, mun: [...f.mun].join("|"), tipo: [...f.tipo].join("|"), cat: [...f.cat].join("|"), col: S.p === "colonias" && S.col ? S.col : "" });
  const r = await api(conZona(`/api/vista/${pg.grupo}?` + q)), k = r.kpi, o = r.opciones;
  const filtros = segOp() + slicer("Municipio", "mun", o.municipios, f.mun) + slicer("Tipo", "tipo", o.tipos.map(cap), new Set([...f.tipo].map(cap))) + (pg.cat ? slicer(pg.cat, "cat", o.categorias, f.cat) : "");
  const kpis = `<div class="kpis">${S.p === "colonias" ? (r.seleccion ? kpi("Colonia", esc(r.seleccion.colonia), `${esc(r.seleccion.mun)} · ${nf.format(k.n)} anuncios`, true) : kpi("Colonias", nf.format(r.colonias_n), "con 3 anuncios o más")) : kpi("Anuncios", nf.format(k.n))}${kpi("Promedio por m²", m2f(k.prom_m2))}${kpi("Mediana por m²", m2f(k.med_m2))}${kpi2("Tamaño m²", supf(k.prom_sup), supf(k.med_sup))}${kpi("Precio mediano", mill(k.med_precio))}${kpi("Rango P25–P75", k.n ? `${m2f(k.p25_m2)} – ${m2f(k.p75_m2)}` : "—", "$/m²")}</div>`;
  if (S.p === "colonias") {
    cont.innerHTML = encabezado(pg, filtros) + kpis + `<div class="grid g12"><div class="card"><h2>Colonias</h2>${r.seleccion ? `<p class="sub">Mostrando ${esc(r.seleccion.colonia)} · <a href="#" id="quitaCol">ver todas las colonias</a></p>` : ""}${tablaColonias(r)}</div><div class="card"><h2>Mediana $/m² por zona</h2><div id="mapa" class="mapa" style="height:500px"></div>${notaHex}</div></div>` + pie;
    bindComun(); bindTabla(r); dibujarMapa("mapa", r.hexes, "Mediana $/m²", r.seleccion);
    const qc = $("#quitaCol"); if (qc) qc.addEventListener("click", ev => { ev.preventDefault(); S.col = null; recargar(); });
    return;
  }
  const sup = pg.grupo === "terreno" ? "Superficie de terreno vs precio" : pg.grupo === "residencial" ? "Superficie construida vs precio" : "Superficie vs precio";
  cont.innerHTML = encabezado(pg, filtros) + kpis +
    `<div class="grid ${pg.cat ? "g3" : "g2"}" style="margin-bottom:16px"><div class="card"><h2>Promedio y mediana $/m² por municipio</h2>${graficaPM(r.por_mun, x => x, pg.cat ? 400 : 560)}</div>
     <div class="card"><h2>Por tipo</h2>${graficaPM(r.por_tipo, cap, pg.cat ? 400 : 560)}</div>${pg.cat ? `<div class="card"><h2>Por ${pg.cat.toLowerCase()}</h2>${graficaPMv(r.por_cat)}</div>` : ""}</div>
     <div class="grid g2"><div class="card"><h2>Distribución de precio/m²</h2>${histograma(r.histograma)}</div>
     <div class="card"><h2>${sup}</h2>${dispersion(r.dispersion)}</div></div>` + pie;
  bindComun();
}
function tablaColonias(r) {
  const t = r.colonias_total;
  return `<div class="busca-col"><input id="buscaCol" type="search" placeholder="Buscar colonia o municipio…" aria-label="Buscar colonia o municipio" value="${esc(busca)}" autocomplete="off"><span id="buscaN" class="busca-n"></span></div><div class="tbl"><table><thead><tr><th data-c="colonia">Colonia · municipio</th><th class="n" data-c="n">n</th><th class="n" data-c="prom">Promedio $/m²</th><th class="n" data-c="med">Mediana $/m² ▾</th><th class="n" data-c="p25">Rango P25–P75</th></tr></thead><tbody id="tb-col"></tbody>
    <tfoot><tr><td>Total</td><td class="n">${nf.format(t.n || 0)}</td><td class="n">${m2f(t.prom_m2)}</td><td class="n">${m2f(t.med_m2)}</td><td class="n">${t.n ? `${m2f(t.p25_m2)} – ${m2f(t.p75_m2)}` : "—"}</td></tr></tfoot></table></div>`;
}
let orden = { c: "med", d: -1 };   // se conserva al elegir una colonia o cambiar filtros
let busca = "";                      // texto del buscador de colonias; se conserva al filtrar
const normTxt = t => String(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function bindTabla(r) {
  const llenar = () => {
    const q = normTxt(busca.trim());
    const filas = r.colonias.filter(c => !q || normTxt(c.colonia + " " + c.mun).includes(q)).sort((a, b) => orden.c === "colonia" ? orden.d * a.colonia.localeCompare(b.colonia, "es") : orden.d * (a[orden.c] - b[orden.c]));
    $("#tb-col").innerHTML = filas.map(c => `<tr data-col="${esc(c.colonia + "|" + c.mun)}" class="${S.col === c.colonia + "|" + c.mun ? "sel" : ""}" tabindex="0"><td>${esc(c.colonia)} · ${esc(c.mun)}</td><td class="n">${c.n}</td><td class="n">${m2f(c.prom)}</td><td class="n">${m2f(c.med)}</td><td class="n">${m2f(c.p25)} – ${m2f(c.p75)}</td></tr>`).join("") || `<tr><td colspan="5" class="vacio">${q ? "Ninguna colonia coincide con la búsqueda." : "Sin colonias con 3 anuncios o más."}</td></tr>`;
    $("#buscaN").textContent = q ? `${nf.format(filas.length)} de ${nf.format(r.colonias.length)} colonias` : "";
    document.querySelectorAll("th[data-c]").forEach(th => th.textContent = th.textContent.replace(/ [▾▴]$/, "") + (th.dataset.c === orden.c ? (orden.d < 0 ? " ▾" : " ▴") : ""));
  };
  document.querySelectorAll("th[data-c]").forEach(th => th.addEventListener("click", () => { const c = th.dataset.c; orden = { c, d: orden.c === c ? -orden.d : (c === "colonia" ? 1 : -1) }; llenar(); }));
  llenar();
  const bx = $("#buscaCol");
  bx.addEventListener("input", () => { busca = bx.value; llenar(); });
  bx.addEventListener("keydown", ev => { if (ev.key === "Escape") { bx.value = busca = ""; llenar(); } });
  const elegir = tr => { S.col = S.col === tr.dataset.col ? null : tr.dataset.col; recargar(); };   // segundo clic: quita el filtro
  $("#tb-col").addEventListener("click", ev => { const tr = ev.target.closest("tr[data-col]"); if (tr) elegir(tr); });
  $("#tb-col").addEventListener("keydown", ev => { const tr = ev.target.closest("tr[data-col]"); if (tr && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); elegir(tr); } });
}
function bindComun() {
  document.querySelectorAll("[data-op]").forEach(b => b.addEventListener("click", () => { S.op = b.dataset.op; S.col = null; for (const g in F) for (const k in F[g]) F[g][k].clear(); recargar(); }));
  const pg = PAGINAS[S.p]; if (!pg.grupo) return;
  document.querySelectorAll("[data-f]").forEach(b => b.addEventListener("click", () => {
    const set = F[pg.grupo][b.dataset.f], v = b.dataset.f === "tipo" ? b.dataset.o.toLowerCase() : b.dataset.o;
    set.has(v) ? set.delete(v) : set.add(v); recargar();
  }));
  document.querySelectorAll("[data-limpia]").forEach(b => b.addEventListener("click", () => { F[pg.grupo][b.dataset.limpia].clear(); recargar(); }));
}
// Las cifras de las tarjetas se achican solo lo necesario para caber completas (nunca se cortan, en cualquier ancho)
function ajustarKpis() {
  document.querySelectorAll(".kpi .v:not(.trunc)").forEach(v => {
    v.style.fontSize = ""; const p = v.parentElement, cs = getComputedStyle(p);
    const libre = p.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    let fs = parseFloat(getComputedStyle(v).fontSize);
    while (v.getBoundingClientRect().width > libre && fs > 12) { fs -= 0.5; v.style.fontSize = fs + "px"; }
  });
}
new MutationObserver(ajustarKpis).observe(document.querySelector("#contenido"), { childList: true });
window.addEventListener("resize", ajustarKpis);
let corriendo = 0;
async function recargar() { const n = ++corriendo; try { await pintar(); } catch (e) { if (e.message !== "sesion" && n === corriendo) $("#contenido").innerHTML = `<div class="card"><p class="warn">${esc(e.message)}</p></div>`; } }

async function cargarZona() {
  [S.meta, S.base] = await Promise.all([api(conZona("/api/meta")), api(conZona("/api/base"))]);
  try { localStorage.setItem("tg-zona", S.zona); } catch (e) {}
}
async function cambiarZona(z) {                 // cada zona se analiza por separado: al cambiar se limpian filtros y colonia
  if (z === S.zona) return;
  S.zona = z; S.col = null; busca = ""; for (const g in F) for (const k in F[g]) F[g][k].clear();
  $("#contenido").innerHTML = `<p class="vacio">Cargando…</p>`;
  try { await cargarZona(); } catch (e) { if (e.message !== "sesion") $("#contenido").innerHTML = `<div class="card"><p class="warn">${esc(e.message)}</p></div>`; return; }
  recargar();
}
let iniciado = false;
async function iniciar() {
  if (iniciado) return; iniciado = true;
  const z = await api("/api/zonas"); S.zonas = z.zonas;
  let guardada = null; try { guardada = localStorage.getItem("tg-zona"); } catch (e) {}
  S.zona = S.zonas.some(x => x.k === guardada && x.disponible) ? guardada : z.inicial;
  const sel = $("#sel-zona");
  sel.innerHTML = S.zonas.map(x => `<option value="${esc(x.k)}"${x.disponible ? "" : " disabled"}>${esc(x.nombre)}${x.disponible ? "" : " (sin datos)"}</option>`).join("");
  sel.value = S.zona;
  sel.addEventListener("change", async () => { await cambiarZona(sel.value); });
  await cargarZona();
  $("#tabs").innerHTML = Object.entries(PAGINAS).map(([k, p]) => `<button class="tab" data-p="${k}">${p.tab}</button>`).join("");
  document.querySelectorAll(".tab").forEach(b => b.addEventListener("click", () => { S.p = b.dataset.p; recargar(); }));
  recargar();
}
fetch("/api/sesion", { credentials: "same-origin" }).then(r => r.json()).then(s => s.activa ? iniciar() : acceso()).catch(() => acceso("No se pudo conectar con el servidor."));
})();
