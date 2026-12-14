# PureVideoWWW

Statyczna wersja (build) interfejsu **PureVideo** — katalog filmów, seriali i animacji
w stylu Netflixa, z odtwarzaczem HLS. Cała treść jest serwowana z plików, bez backendu:

```
index.html            – wejście aplikacji (SPA)
assets/               – zbudowany JS + CSS
static-catalog.json   – katalog (zakładki home / movies / series / anime + wyszukiwanie)
streams/ID.json       – szczegóły tytułu: obsada, źródła wideo, sezony, odcinki
favicon.svg
.nojekyll             – wyłącza przetwarzanie Jekyll na GitHub Pages
```

## Uruchomienie lokalne

Dowolny serwer plików statycznych, np.:

```bash
python3 -m http.server 8080
# http://localhost:8080
```

Nie otwieraj `index.html` przez `file://` — przeglądarka zablokuje `fetch()`
plików JSON.

## Jak działa pobieranie danych

Aplikacja działa w trybie **statycznym** (czyta `static-catalog.json` i `streams/*.json`).
Jeśli strona jest hostowana razem z backendem API (`/api/catalog`, `/api/title/...`),
tryb API włącza się jedną linijką przed głównym skryptem w `index.html`:

```html
<script>window.__PV_API__ = true;</script>
```

Bez tej flagi aplikacja nie odpytuje `/api/*`, więc działa na każdym hostingu
statycznym (GitHub Pages, Netlify, Cloudflare Pages, własna domena).

## Deploy na GitHub Pages

Pages serwuje ten branch z katalogu głównego (`/`). Wystarczy włączyć
*Settings → Pages → Source: Deploy from a branch → main / (root)*.

## Znane ograniczenia

- Eksport zawiera odcinki tylko **pierwszego sezonu** dla seriali — pozostałe sezony
  nie mają danych, więc selektor sezonów pokazuje wyłącznie sezony z odcinkami.
- Źródła wideo to zewnętrzne linki HLS (vidneo.cc). Jeśli dostawca je zmieni lub
  zablokuje, odtwarzanie nie zadziała — to nie jest problemem tej strony.
- Plakaty i tła pochodzą z `image.tmdb.org`, więc wymagają internetu.
