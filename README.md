# Attorno al Sella – eventi

App (PWA) con gli eventi di Alto Adige, Trentino e Bellunese su una mappa.

## Com'è fatto

| Cartella | Cosa contiene |
|---|---|
| `docs/` | L'app vera e propria: `index.html`, la mappa (`mapdata.json`), gli eventi (`events.json`), icone, manifest e service worker. GitHub Pages pubblica questa cartella. |
| `scripts/update-events.mjs` | Lo script che ogni notte legge l'API di Open Data Hub e riscrive `docs/events.json`. Niente AI. |
| `.github/workflows/update-events.yml` | Fa girare lo script ogni notte e salva il risultato. |
| `data/extra.json` | Eventi da altre fonti (Trentino, Bellunese, locali). Vengono tenuti finché hanno date future. |
| `data/manual.json` | Eventi inseriti a mano. Hanno la precedenza su tutto. Stesso formato di `events.json`. |
| `data/overrides.json` | Per nascondere o annullare un evento: `{"odh-XXXXXXXX": {"hidden": true}}` oppure `{"odh-XXXXXXXX": {"st": "annullato"}}` |
| `data/valli-ref.json` | Punti noti con la loro valle: servono a dare la valle giusta ai nuovi eventi. |
| `data/link-cache.json` | Link Alta Badia già controllati (lo script lo aggiorna da solo). |
| `strumenti/genera-mappa.js` | Lo strumento che genera `mapdata.json` (curve di livello, strade, confini). |

## Messa online (una volta sola)

1. Su GitHub: **New repository** → nome per esempio `eventi-dolomiti` → **Public** → *Create repository*.
2. Nella pagina del repository vuoto: **uploading an existing file** → trascina **tutto il contenuto** di questa cartella (comprese le cartelle `docs`, `data`, `scripts`, `.github`) → **Commit changes**.
   - La cartella `.github` a volte è nascosta in Windows: in Esplora file attiva *Visualizza → Elementi nascosti*.
3. **Settings → Pages** → *Source*: **Deploy from a branch** → Branch **main**, cartella **/docs** → **Save**.
   Dopo 1–2 minuti l'app è su `https://TUO-NOME.github.io/eventi-dolomiti/`.
4. **Settings → Actions → General** → *Workflow permissions*: **Read and write permissions** → **Save**.
5. **Actions** → *Aggiorna eventi* → **Run workflow** per la prima prova. Il riepilogo appare nella pagina del run.

Da lì in poi gli eventi si aggiornano da soli ogni notte.

## Installare l'app sul telefono

Apri l'indirizzo con Chrome (Android) → menu ⋮ → **Installa app** / **Aggiungi a schermata Home**.
Su iPhone: Safari → Condividi → **Aggiungi alla schermata Home**.

## Dominio proprio (facoltativo)

Settings → Pages → *Custom domain* (es. `eventi.tuodominio.it`) e, dal fornitore del dominio, un record CNAME verso `TUO-NOME.github.io`.

## Fonti e licenze

- Open Data Hub (Alto Adige): dati con licenza CC0. Il link "Info" porta all'azienda di turismo (Alta Badia, Val Gardena), alla pagina dell'organizzatore quando è specifica, altrimenti a suedtirol.info.
- Strade e confini © OpenStreetMap contributors. Quote: Terrain Tiles (Mapzen / AWS).
