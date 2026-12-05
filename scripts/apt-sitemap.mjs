// Collega gli eventi già presenti (es. dai Comuni trentini) alla pagina dell'evento
// sul sito dell'azienda per il turismo (APT), usando la sitemap pubblica del sito.
// Dal sito si prendono solo il link e la data per verificare l'abbinamento: nessun testo né immagine.

const APT = [
  { site: "fassa.com", sitemap: "https://www.fassa.com/sitemap.xml", it: /^https:\/\/www\.fassa\.com\/it\/eventi\/[^/?#]+$/, valli: ["fassa"], nuovi: true,
    // centri dei paesi (per gli eventi nuovi: posizione indicativa del paese)
    paesi: [["penia", 46.4645, 11.8303], ["alba", 46.4710, 11.7930], ["canazei", 46.4766, 11.7707], ["campitello", 46.4745, 11.7406], ["fontanazzo", 46.4648, 11.7208], ["mazzin", 46.4580, 11.7020],
      ["pera", 46.4413, 11.6960], ["pozza", 46.4300, 11.6870], ["vigo", 46.4190, 11.6750], ["san giovanni", 46.4338, 11.6838], ["sèn jan", 46.4338, 11.6838], ["soraga", 46.3952, 11.6680], ["moena", 46.3767, 11.6604],
      ["san pellegrino", 46.3790, 11.7870], ["pordoi", 46.4880, 11.8120], ["sella", 46.5080, 11.7570], ["fedaia", 46.4600, 11.8700], ["costalunga", 46.4050, 11.6100], ["carezza", 46.4050, 11.6100], ["ciampedie", 46.4280, 11.6500], ["buffaure", 46.4130, 11.7080], ["belvedere", 46.4870, 11.7900], ["col rodella", 46.4980, 11.7480]] },
];

const UA = "Mozilla/5.0 (compatible; DolomitesEventsBot/1.0; +https://stefalton.github.io/EventsDolomites/)";
const MESI = { gennaio: 1, febbraio: 2, marzo: 3, aprile: 4, maggio: 5, giugno: 6, luglio: 7, agosto: 8, settembre: 9, ottobre: 10, novembre: 11, dicembre: 12 };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const slug = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const words = s => new Set(slug(s).split("-").filter(w => w.length >= 3 && !/^(del|della|delle|dei|degli|con|per|alla|alle|nel|nella|the|and|von|und|der|die|das)$/.test(w)));
function jacc(a, b) { const A = words(a), B = words(b); if (!A.size || !B.size) return 0; let n = 0; for (const w of A) if (B.has(w)) n++; return n / (A.size + B.size - n); }

async function get(url, ms = 30000) {
  const r = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "it", "Accept-Encoding": "gzip, deflate, br" }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.text();
}

function parseSitemap(xml, re) {
  const out = [];
  for (const blk of xml.split("<url>").slice(1)) {
    const alt = {};
    for (const m of blk.matchAll(/hreflang="(it|de|en)" href="([^"]+)"/g)) alt[m[1]] = m[2];
    const loc = (blk.match(/<loc>([^<]+)<\/loc>/) || [])[1];
    const it = alt.it || (loc && re.test(loc) ? loc : "");
    if (!it || !re.test(it)) continue;
    if (out.some(x => x.it === it)) continue;
    const s = it.split("/").pop();
    out.push({ it, de: alt.de || "", en: alt.en || "", slug: s, base: s.replace(/-\d+$/, "") });
  }
  return out;
}

// dati dalla pagina dell'evento: solo fatti (titolo, date, ora, luogo) per abbinare o aggiungere l'evento
function pageInfo(html) {
  const ld = [...html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map(m => { try { return JSON.parse(m[1]); } catch { return null; } }).flat().filter(Boolean);
  const ev = ld.find(x => x && x["@type"] === "Event") || {};
  const loc = ev.location || {}, addr = loc.address || {};
  const t = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").toLowerCase();
  const times = {};
  for (const m of t.matchAll(/\b(\d{1,2})\s+(gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)\s+(20\d\d)\s+(\d{1,2})[:.](\d\d)/g)) {
    const d = `${m[3]}-${String(MESI[m[2]]).padStart(2, "0")}-${m[1].padStart(2, "0")}`; if (!times[d]) times[d] = `${m[4].padStart(2, "0")}:${m[5]}`;
  }
  const name = typeof ev.name === "string" ? ev.name.replace(/&amp;/g, "&").replace(/&#39;|&rsquo;/g, "’").trim() : "";
  return { d: pageDates(html), times, name, luogo: [loc.name, addr.addressLocality].filter(x => typeof x === "string" && x.trim()).join(", ") };
}

// date in italiano scritte nella pagina dell'evento ("30 dicembre 2026")
function pageDates(html) {
  const t = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").toLowerCase();
  const ds = new Set();
  for (const m of t.matchAll(/\b(\d{1,2})\s+(gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)\s+(20\d\d)\b/g))
    ds.add(`${m[3]}-${String(MESI[m[2]]).padStart(2, "0")}-${m[1].padStart(2, "0")}`);
  // "dal 5 al 7 dicembre 2026"
  for (const m of t.matchAll(/\b(\d{1,2})\s+(?:al|-|–)\s+(\d{1,2})\s+(gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)\s+(20\d\d)\b/g))
    ds.add(`${m[4]}-${String(MESI[m[3]]).padStart(2, "0")}-${m[1].padStart(2, "0")}`);
  return [...ds].sort();
}

function dateOk(evDates, pd) {
  if (!pd.length) return null; // pagina senza data leggibile
  if (evDates.some(d => pd.includes(d))) return true;
  if (pd.length >= 2) { const a = pd[0], b = pd[pd.length - 1]; if (evDates.some(d => d >= a && d <= b)) return true; }
  return false;
}

export async function linkFromSitemaps({ events, cache, log, endAt, today }) {
  const stats = {};
  for (const A of APT) {
    const st = stats[A.site] = { pagine: 0, candidati: 0, collegati: 0, incerti: 0, errore: "" };
    let pages;
    try { let xml; try { xml = await get(A.sitemap, 150000); } catch { await sleep(5000); xml = await get(A.sitemap, 150000); } pages = parseSitemap(xml, A.it); } catch (e) { st.errore = String(e.message || e); log(`APT ${A.site}: sitemap non letta (${st.errore})`); continue; }
    st.pagine = pages.length;
    const dc = cache[A.site] || (cache[A.site] = {});
    for (const k of Object.keys(dc)) if (!pages.some(p => p.it === k)) delete dc[k];
    const infoOf = async p => {
      const c = dc[p.it];
      if (c && c.f >= addDays(today, -7) && "name" in c) return c;
      if (Date.now() > endAt) return c || null;
      try {
        const i = pageInfo(await get(p.it)); await sleep(700);
        const nm = { it: i.name };
        for (const L of ["de", "en"]) if (p[L] && A.nuovi && Date.now() < endAt) { try { nm[L] = pageInfo(await get(p[L])).name; await sleep(700); } catch {} }
        dc[p.it] = { f: today, d: i.d, times: i.times, name: nm, luogo: i.luogo }; return dc[p.it];
      } catch { return c || null; }
    };
    const dateOf = async p => (await infoOf(p))?.d || null;
    const usate = new Set();
    for (const e of events) {
      if (!A.valli.includes(e.v)) continue;
      if (e.src?.loc && !e.src?.ap) continue; // ha già un link specifico (es. dal sito dell'organizzatore)
      st.candidati++;
      const title = e.t?.it || "";
      const ts = slug(title);
      const evDates = [...new Set([...(e.dates || []).map(d => d.d), ...(e.per ? [e.per.from, e.per.to] : [])])].filter(Boolean);
      // pagine con lo stesso titolo (stessa radice dello slug) oppure titolo molto simile
      let group = pages.filter(p => p.base === ts);
      if (!group.length) {
        const sc = pages.map(p => ({ p, s: jacc(title, p.base) })).filter(x => x.s >= 0.75).sort((a, b) => b.s - a.s);
        if (sc.length) { const best = sc[0]; group = pages.filter(p => p.base === best.p.base); if (sc.some(x => x.p.base !== best.p.base && x.s >= best.s - 0.1)) group = []; }
      }
      if (!group.length) { if (e.src?.ap) { delete e.src.loc; delete e.src.ap; e.src.n = e.src.n0 || ""; e.src.u = e.src.u0 || ""; delete e.src.n0; delete e.src.u0; } continue; }
      // la data deve tornare: tra più pagine con lo stesso titolo si sceglie quella con la data giusta
      const ok = [];
      for (const p of group) { const r = dateOk(evDates, (await dateOf(p)) || []); if (r === true) ok.push(p); else if (r === null && group.length === 1 && ts === p.base) ok.push(p); }
      if (ok.length !== 1) { st.incerti++; continue; }
      const p = ok[0]; usate.add(p.it);
      const loc = { it: p.it }; if (p.de) loc.de = p.de; if (p.en) loc.en = p.en;
      if (!e.src?.ap) e.src = { ...(e.src || {}), n0: e.src?.n || "", u0: e.src?.u || "" };
      e.src.loc = loc; e.src.n = A.site; e.src.u = p.it; e.src.ap = 1; delete e.src.lt;
      st.collegati++;
    }
    // pagine del sito turistico che non corrispondono a nessun evento nostro: si aggiungono come eventi nuovi
    st.nuovi = 0;
    if (A.nuovi) {
      const END = addDays(today, 30), mine = events.filter(e => A.valli.includes(e.v));
      for (const p of pages) {
        if (usate.has(p.it)) continue;
        const i = await infoOf(p); if (!i || !i.name?.it) continue;
        const ds = (i.d || []).filter(d => d >= today && d <= END); if (!ds.length) continue;
        // già presente con titolo simile e stessa data? allora non è nuovo
        if (mine.some(e => (e.dates || []).some(x => ds.includes(x.d)) && jacc(e.t?.it || "", i.name.it) >= 0.5)) continue;
        const where = (i.luogo || "").toLowerCase() + " " + p.base.replace(/-/g, " ");
        const pz = A.paesi.map(x => [where.indexOf(x[0]), x]).filter(([i]) => i >= 0).sort((a, b) => a[0] - b[0])[0]?.[1]; if (!pz) continue; // senza luogo certo non lo mettiamo sulla mappa
        const id = "apt-" + A.site.split(".")[0] + "-" + p.slug.slice(0, 40);
        const t = { it: i.name.it, de: i.name.de || i.name.it, en: i.name.en || i.name.de || i.name.it };
        events.push({ id, t, v: A.valli[0], p: i.luogo || pz[0][0].toUpperCase() + pz[0].slice(1), lat: pz[1], lon: pz[2], prec: "paese", c: guessCats(t.it + " " + t.de), st: "ok",
          dates: ds.map(d => ({ d, s: i.times?.[d] || "", e: "" })), src: { n: A.site, u: p.it, loc: { it: p.it, ...(p.de ? { de: p.de } : {}), ...(p.en ? { en: p.en } : {}) }, ap: 1 } });
        mine.push(events[events.length - 1]); st.nuovi++;
      }
    }
    log(`APT ${A.site}: ${st.pagine} pagine evento in sitemap, ${st.collegati}/${st.candidati} eventi collegati, ${st.incerti} incerti, ${st.nuovi} eventi nuovi aggiunti`);
  }
  return stats;
}

function guessCats(t) {
  const R = [["musica", /concert|music|band|dj|coro|chor|festival|show|gospel|orchestr|banda/i], ["sport", /hockey|sci\b|ski|gara|coppa|cup|race|corsa|run|trail|telemark|ciaspol/i],
    ["gusto", /mercat|markt|sagra|degust|gusto|vino|cena|formagg|puzzone/i], ["famiglie", /bambin|kinder|famil|babbo|santa|befana|nicol|krampus|magia|fata/i],
    ["tradizione", /tradiz|ladin|carneval|presep|natale|weihnacht|christmas|fiaccolat|canti della stella/i], ["natura", /escurs|alba|tramonto|malga|natura|geolog|dolomiti in cammino/i]];
  const out = []; for (const [c, re] of R) if (re.test(t) && out.length < 3) out.push(c); return out.length ? out : ["cultura"];
}

function addDays(d, n) { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
