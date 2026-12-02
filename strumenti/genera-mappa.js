/*
  genera-mappa.js — rigenera mapdata.json per "Attorno al Sella" per QUALSIASI area.
  Così allargando la mappa strade e montagne restano vere, senza disegni a mano.

  COME SI USA
  1. Apri una pagina web qualsiasi in un browser (la console deve poter fare fetch verso
     s3.amazonaws.com e i server Overpass).
  2. Incolla questo file nella console.
  3. (facoltativo) Confine: const conf = await confineOSM(); — perimetro unito di
     regione Trentino-Alto Adige + provincia di Belluno (relazioni OSM). Per altre aree cambia la query.
  4. Lancia:  const json = await generaMappa({sud:45.66, ovest:10.37, nord:47.10, est:12.75}, {zoom:11, passo:2, confine:conf})
     Il risultato è il contenuto di mapdata.json (stringa JSON). Pubblicalo accanto a index.html.

  OPZIONI
  - zoom: livello delle Terrain Tiles (12 = più dettaglio, 11 = aree grandi come tre province)
  - passo: campionamento della griglia (3 con zoom 12, 2 con zoom 11 → ~80–100 m)
  - livelli: quote delle aree (default 2300/2700/3000 m)
  - confine: array di [lat,lon]; tutto ciò che è fuori viene scartato e la pagina
    mostra solo l'interno del perimetro (campo "perimetro")

  FONTI
  - Rilievo: Terrain Tiles (Mapzen, AWS Open Data).
  - Strade e confini: OpenStreetMap via Overpass API (© OpenStreetMap contributors, ODbL —
    l'attribuzione va mostrata nella pagina). Classi: 1 = motorway/trunk, 2 = primary/secondary,
    3 = tertiary con sigla o più lunghe di 1,5 km. Le aree grandi sono scaricate a riquadri
    (~0,4°) per evitare timeout.

  FORMATO (letto da index.html, funzione loadMap)
  { versione, origine:[lat0,lon0], scala:1000, bbox, fonti,
    perimetro: "a,b a,b …",                     // facoltativo
    curve: { "2300": ["a,b a,b …", …], … },     // a=(lat-lat0)*scala, b=(lon-lon0)*scala
    strade: [ {k:1|2|3, p:"a,b a,b …"}, … ] }
*/
const EPS_OVERPASS = ["https://maps.mail.ru/osm/tools/overpass/api/interpreter", "https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
async function overpass(q, tentativi = 6) {
  for (let t = 0; t < tentativi; t++) {
    const ep = EPS_OVERPASS[t % EPS_OVERPASS.length];
    try { const r = await fetch(ep, { method: "POST", body: "data=" + encodeURIComponent(q), headers: { "Content-Type": "application/x-www-form-urlencoded" }, signal: AbortSignal.timeout(170000) });
      const x = await r.text(); if (x.startsWith("{")) return JSON.parse(x); } catch (e) {}
    await new Promise(r => setTimeout(r, 10000));
  }
  throw new Error("Overpass non raggiungibile: riprova più tardi");
}
const dpSemplifica = (pts, tol, fx = p => p) => { if (pts.length < 4) return pts; const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1; const st = [[0, pts.length - 1]];
  while (st.length) { const [i, j] = st.pop(); let md = 0, mi = -1; const [ax, ay] = fx(pts[i]), [bx, by] = fx(pts[j]), dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1e-9;
    for (let k = i + 1; k < j; k++) { const [px, py] = fx(pts[k]); const d = Math.abs(dy * px - dx * py + bx * ay - by * ax) / L; if (d > md) { md = d; mi = k; } } if (md > tol) { keep[mi] = 1; st.push([i, mi], [mi, j]); } }
  return pts.filter((_, i) => keep[i]); };

// Perimetro unito di più confini amministrativi OSM (le vie in comune tra due confini vengono tolte).
async function confineOSM(q = `[out:json][timeout:180];(relation["boundary"="administrative"]["admin_level"="4"]["name"~"Trentino"];relation["boundary"="administrative"]["admin_level"="6"]["name"~"^Belluno"];);out geom;`) {
  const B = await overpass(q), cnt = new Map(), geo = new Map();
  for (const r of B.elements) for (const m of r.members) if (m.type === "way" && m.role !== "inner" && m.geometry) { cnt.set(m.ref, (cnt.get(m.ref) || 0) + 1); geo.set(m.ref, m.geometry.map(p => [p.lat, p.lon])); }
  const ws = [...cnt].filter(([, c]) => c === 1).map(([id]) => geo.get(id)), key = p => p[0].toFixed(7) + "," + p[1].toFixed(7), used = new Uint8Array(ws.length);
  let best = [];
  for (let i = 0; i < ws.length; i++) { if (used[i]) continue; used[i] = 1; let line = ws[i].slice(), grew = true;
    while (grew) { grew = false; const e = key(line[line.length - 1]); if (e === key(line[0])) break;
      for (let j = 0; j < ws.length; j++) { if (used[j]) continue; const g = ws[j];
        if (key(g[0]) === e) { line = line.concat(g.slice(1)); used[j] = 1; grew = true; break; }
        if (key(g[g.length - 1]) === e) { line = line.concat(g.slice().reverse().slice(1)); used[j] = 1; grew = true; break; } } }
    if (line.length > best.length) best = line; }
  const h = Math.floor(best.length / 2), fx = p => [p[1] * Math.cos(p[0] * Math.PI / 180), p[0]];
  return dpSemplifica(best.slice(0, h + 1), .0012, fx).concat(dpSemplifica(best.slice(h), .0012, fx).slice(1));
}

async function generaMappa(bb, opt = {}) {
  const Z = opt.zoom || 12, S = opt.passo || (Z >= 12 ? 3 : 2), LIV = opt.livelli || [2300, 2700, 3000], LINEE = opt.linee || [], CONF = opt.confine || null;
  const O = [Math.floor(bb.sud), Math.floor(bb.ovest)], K = 1000, N = 256 * 2 ** Z, T = 256;
  const dentro = !CONF ? () => true : (la, lo) => { let c = false; for (let i = 0, j = CONF.length - 1; i < CONF.length; j = i++) { const [yi, xi] = CONF[i], [yj, xj] = CONF[j]; if (((yi > la) !== (yj > la)) && (lo < (xj - xi) * (la - yi) / (yj - yi) + xi)) c = !c; } return c; };
  const tx = lon => Math.floor((lon + 180) / 360 * 2 ** Z);
  const ty = lat => { const r = lat * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** Z); };
  const x0 = tx(bb.ovest), x1 = tx(bb.est), y0 = ty(bb.nord), y1 = ty(bb.sud);
  const enc = (lat, lon) => Math.round((lat - O[0]) * K) + "," + Math.round((lon - O[1]) * K);

  // --- 1. rilievo
  const FW = (x1 - x0 + 1) * T, FH = (y1 - y0 + 1) * T, full = new Float32Array(FW * FH);
  const cv = new OffscreenCanvas(T, T), cx = cv.getContext("2d", { willReadFrequently: true });
  const jobs = []; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) jobs.push([x, y]);
  const imgs = await Promise.all(jobs.map(async ([x, y]) => [x, y, await createImageBitmap(await (await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`)).blob())]));
  for (const [x, y, im] of imgs) { cx.clearRect(0, 0, T, T); cx.drawImage(im, 0, 0); const d = cx.getImageData(0, 0, T, T).data;
    for (let py = 0; py < T; py++) for (let px = 0; px < T; px++) { const i = (py * T + px) * 4; full[((y - y0) * T + py) * FW + (x - x0) * T + px] = d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768; } }
  const W = Math.floor(FW / S), H = Math.floor(FH / S); let E = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0; for (let a = 0; a < S; a++) for (let c = 0; c < S; c++) s += full[(y * S + a) * FW + x * S + c]; E[y * W + x] = s / (S * S); }
  const B = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0, n = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < W && Y < H) { s += E[Y * W + X]; n++; } } B[y * W + x] = s / n; } E = B;
  const val = (x, y) => (x < 0 || y < 0 || x >= W || y >= H) ? -1e9 : E[y * W + x];
  const toLL = ([gx, gy]) => { const X = x0 * 256 + gx * S + S / 2, Y = y0 * 256 + gy * S + S / 2; return [Math.atan(Math.sinh(Math.PI * (1 - 2 * Y / N))) * 180 / Math.PI, X / N * 360 - 180]; };
  const area = r => { let s = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; s += p[0] * q[1] - q[0] * p[1]; } return Math.abs(s / 2); };
  function contour(t) { const seg = new Map(), P = {}; const add = (a, b) => { (seg.get(a) || seg.set(a, []).get(a)).push(b); (seg.get(b) || seg.set(b, []).get(b)).push(a); };
    const CASES = { 1: [["L", "B"]], 2: [["B", "R"]], 3: [["L", "R"]], 4: [["T", "R"]], 5: [["L", "T"], ["B", "R"]], 6: [["T", "B"]], 7: [["L", "T"]], 8: [["L", "T"]], 9: [["T", "B"]], 10: [["T", "R"], ["L", "B"]], 11: [["T", "R"]], 12: [["L", "R"]], 13: [["B", "R"]], 14: [["L", "B"]] };
    for (let y = -1; y < H; y++) for (let x = -1; x < W; x++) { const a = val(x, y), b = val(x + 1, y), c = val(x + 1, y + 1), d = val(x, y + 1);
      const ci = (a > t ? 8 : 0) | (b > t ? 4 : 0) | (c > t ? 2 : 0) | (d > t ? 1 : 0); if (!ci || ci === 15) continue;
      const f = (v1, v2) => { const r = (t - v1) / (v2 - v1); return Math.min(1, Math.max(0, isFinite(r) ? r : .5)); };
      const e = { T: ["h" + x + "," + y, [x + f(a, b), y]], R: ["v" + (x + 1) + "," + y, [x + 1, y + f(b, c)]], B: ["h" + x + "," + (y + 1), [x + f(d, c), y + 1]], L: ["v" + x + "," + y, [x, y + f(a, d)]] };
      for (const [s1, s2] of CASES[ci]) { P[e[s1][0]] = e[s1][1]; P[e[s2][0]] = e[s2][1]; add(e[s1][0], e[s2][0]); } }
    const used = new Set(), rings = []; for (const st of seg.keys()) { if (used.has(st)) continue; const r = []; let cur = st, prev = null;
      while (cur && !used.has(cur)) { used.add(cur); r.push(P[cur]); const nb = seg.get(cur).find(k => k !== prev && !used.has(k)); prev = cur; cur = nb; } if (r.length > 2) rings.push(r); }
    return rings; }
  // soglie in unità di griglia; con zoom 11 si semplifica di più per tenere il file leggero
  const minA = Z >= 12 ? 18 : 30, tolG = Z >= 12 ? .9 : 1.1;
  const curve = {};
  for (const t of LIV) curve[t] = contour(t).filter(r => area(r) > minA).map(r => dpSemplifica(r, tolG)).filter(r => r.length >= 4).map(r => r.map(toLL)).filter(r => r.some(p => dentro(p[0], p[1]))).map(r => r.map(g => enc(g[0], g[1])).filter((v, i, a) => !i || v !== a[i - 1]).join(" "));

  // --- 2. strade (OpenStreetMap), a riquadri
  const boxes = []; const ny = Math.ceil((bb.nord - bb.sud) / .4), nx = Math.ceil((bb.est - bb.ovest) / .4);
  for (let i = 0; i < ny; i++) for (let j = 0; j < nx; j++) boxes.push([bb.sud + (bb.nord - bb.sud) * i / ny, bb.ovest + (bb.est - bb.ovest) * j / nx, bb.sud + (bb.nord - bb.sud) * (i + 1) / ny, bb.ovest + (bb.est - bb.ovest) * (j + 1) / nx]);
  const byId = new Map();
  for (const bx of boxes) {
    if (CONF) { const pts = [[bx[0], bx[1]], [bx[0], bx[3]], [bx[2], bx[1]], [bx[2], bx[3]], [(bx[0] + bx[2]) / 2, (bx[1] + bx[3]) / 2]];
      if (!pts.some(p => dentro(p[0], p[1])) && !CONF.some(p => p[0] >= bx[0] && p[0] <= bx[2] && p[1] >= bx[1] && p[1] <= bx[3])) continue; }
    const r = await overpass(`[out:json][timeout:170];way["highway"~"^(motorway|trunk|primary|secondary|tertiary)$"](${bx.map(v => v.toFixed(4)).join(",")});out geom qt;`);
    r.elements.forEach(w => byId.set(w.id, w));
  }
  const els = [...byId.values()];
  const cls = h => ({ motorway: 1, trunk: 1, primary: 2, secondary: 2, tertiary: 3 })[h];
  const km = g => { let L = 0; for (let i = 1; i < g.length; i++) L += Math.hypot((g[i][0] - g[i - 1][0]) * 111, (g[i][1] - g[i - 1][1]) * 76.5); return L; };
  let strade = [];
  for (const k of [1, 2, 3]) {
    const ws = els.filter(w => w.geometry && cls(w.tags.highway) === k).map(w => ({ ref: w.tags.ref, g: w.geometry.map(p => [p.lat, p.lon]) })).filter(w => !(k === 3 && !w.ref && km(w.g) < 1.5)).map(w => w.g);
    const key = p => p[0].toFixed(5) + "," + p[1].toFixed(5), ends = new Map();
    ws.forEach((g, i) => { for (const e of [key(g[0]), key(g[g.length - 1])]) (ends.get(e) || ends.set(e, []).get(e)).push(i); });
    const used = new Uint8Array(ws.length);
    for (let i = 0; i < ws.length; i++) { if (used[i]) continue; used[i] = 1; let line = ws[i].slice();
      const grow = atEnd => { for (;;) { const e = key(atEnd ? line[line.length - 1] : line[0]), all = ends.get(e) || [], c = all.filter(j => !used[j]); if (c.length !== 1 || all.length > 2) return; const j = c[0]; used[j] = 1; let g = ws[j];
        if (atEnd) { if (key(g[0]) !== e) g = g.slice().reverse(); line = line.concat(g.slice(1)); } else { if (key(g[g.length - 1]) !== e) g = g.slice().reverse(); line = g.slice(0, -1).concat(line); } } };
      grow(true); grow(false);
      if (!line.some(p => dentro(p[0], p[1]))) continue;
      const s = dpSemplifica(line, k === 3 ? .0016 : .0012, p => [p[1] * Math.cos(p[0] * Math.PI / 180), p[0]]).map(p => enc(p[0], p[1])).filter((v, i, a) => !i || v !== a[i - 1]);
      if (s.length >= 2 && km(line) > (k === 1 ? 0 : k === 2 ? 1.2 : 2)) strade.push({ k, p: s.join(" ") }); }
  }
  // le carreggiate doppie (autostrade) diventano una linea sola
  const grid = new Set(), kept = [];
  for (const s of strade) { const P = s.p.split(" ").map(x => x.split(",").map(Number)); let near = 0;
    for (const [a, b] of P) { let f = false; for (let da = -2; da <= 2 && !f; da++) for (let db = -2; db <= 2 && !f; db++) if (grid.has((a + da) + "," + (b + db) + "," + s.k)) f = true; if (f) near++; }
    if (near / P.length >= .7) continue; kept.push(s);
    for (let i = 0; i < P.length; i++) { const [a, b] = P[i]; grid.add(a + "," + b + "," + s.k); if (i) { const [c, d] = P[i - 1], n = Math.ceil(Math.hypot(a - c, b - d)); for (let t = 1; t < n; t++) grid.add(Math.round(c + (a - c) * t / n) + "," + Math.round(d + (b - d) * t / n) + "," + s.k); } } }
  strade = kept;
  const out = { versione: 2, origine: O, scala: K, bbox: bb,
    fonti: { rilievo: "Terrain Tiles (Mapzen/AWS Open Data), zoom " + Z + ", quote " + LIV.join("/") + " m", strade: "© OpenStreetMap contributors (ODbL)", generato: new Date().toISOString().slice(0, 10) + " con strumenti/genera-mappa.js" },
    curve, linee: LINEE, strade };
  if (CONF) out.perimetro = CONF.map(p => enc(p[0], p[1])).filter((v, i, a) => !i || v !== a[i - 1]).join(" ");
  return JSON.stringify(out);
}
