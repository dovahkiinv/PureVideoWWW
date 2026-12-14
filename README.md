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

## Plakaty się nie ładują? (`ERR_CONNECTION_RESET`)

Wszystkie plakaty i tła to linki do `image.tmdb.org`. Jeśli sieć blokuje ten host
(DNS, zapora, antywirus, filtr operatora), przeglądarka zrywa połączenie i kafelki
pokazują sam gradient z tytułem — dane katalogu są przy tym poprawne.

Aby to obejść, `MediaImage` próbuje kolejno kilku źródeł (pierwsze działające wygrywa):

1. `image.tmdb.org` — bezpośrednio,
2. `wsrv.nl` — darmowy proxy obrazków,
3. `external-content.duckduckgo.com` — proxy DuckDuckGo,
4. `cdn.statically.io` — proxy statically.io.

Dopiero gdy wszystkie zawiodą, renderowany jest kafelek zastępczy.

**Diagnostyka:** otwórz `img-check.html` na wdrożonej stronie
(`https://dovahkiinv.github.io/PureVideoWWW/img-check.html`) — ładuje ten sam plakat
z każdego źródła i pokazuje, które są osiągalne z Twojej sieci (plus kontrolne zdjęcie
z GitHuba, żeby odróżnić blokadę TMDB od braku internetu).

## Znane ograniczenia

- Eksport zawiera odcinki tylko **pierwszego sezonu** dla seriali — pozostałe sezony
  nie mają danych, więc selektor sezonów pokazuje wyłącznie sezony z odcinkami.
- Źródła wideo to zewnętrzne linki HLS (vidneo.cc). Jeśli dostawca je zmieni lub
  zablokuje, odtwarzanie nie zadziała — to nie jest problemem tej strony.
- Plakaty i tła pochodzą z `image.tmdb.org` (lub z proxy, gdy jest zablokowane),
  więc wymagają internetu.
