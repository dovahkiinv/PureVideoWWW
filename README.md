# PureVideoWWW

Statyczna wersja (build) interfejsu **PureVideo** — katalog filmów, seriali i animacji
w stylu Netflixa, z odtwarzaczem HLS. Cała treść jest serwowana z plików, bez backendu:

```
index.html            – wejście aplikacji (SPA)
assets/               – zbudowany JS + CSS
sync.js / sync-core.js – konta i synchronizacja (Firebase REST)
img-check.html        – diagnostyka źródeł obrazków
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

1. `image.tmdb.org` — bezpośrednio (oryginalny rozmiar),
2. `wsrv.nl` — darmowy proxy obrazków (w780),
3. `www.themoviedb.org` — ten sam plik z domeny serwisu (w780),
4. `external-content.duckduckgo.com` — proxy DuckDuckGo.

Dopiero gdy wszystkie zawiodą, renderowany jest kafelek zastępczy.

**Diagnostyka:** otwórz `img-check.html` na wdrożonej stronie
(`https://dovahkiinv.github.io/PureVideoWWW/img-check.html`) — ładuje ten sam plakat
z każdego źródła i pokazuje, które są osiągalne z Twojej sieci (plus kontrolne zdjęcie
z GitHuba, żeby odróżnić blokadę TMDB od braku internetu).

## Konta i synchronizacja (Firebase)

Strona ma opcjonalne konto e-mail/hasło, które kopiuje **Moją listę** i **postęp
oglądania** między urządzeniami. Bez logowania wszystko działa jak dotąd —
`localStorage` jest źródłem prawdy, chmura tylko lustrem.

- Klient: `sync.js`, `profiles.js` (Auth + Firestore po REST, bez SDK i bez buildu),
  czysta logika scalania: `sync-core.js`.
- Projekt Firebase: `purevideo-sync` (ten sam, którego używa aplikacja na PC/Android).
- Dokument: `users/{uid}/web/state` z polami `myListJson`, `progressJson`,
  `removedJson`, `updatedAtMillis`.
- Konfiguracja w `sync.js` (`DEFAULT_CONFIG`) jest publiczna; można ją nadpisać
  przez `window.__PV_FIREBASE__` przed wczytaniem skryptu.

### Co trzeba włączyć w konsoli Firebase

1. **Authentication → Sign-in method** → „E-mail/hasło” = *Enabled*.
2. **Authentication → Settings → Authorized domains** → dodaj `dovahkiinv.github.io`.
3. **Firestore → Rules** → dodaj i opublikuj:

```
match /users/{uid}/web/{docId} {
  allow read, write: if request.auth != null && request.auth.uid == uid;
}
```

Z CLI (w repo z `firebase.json`): `firebase deploy --only firestore:rules`.

### Scalanie i konflikty

- Wygrywa nowszy wpis (`syncAt` dla listy, `updatedAt` dla postępu).
- Usunięcia lecą jako **tombstone'y** (`removedJson`), więc skasowanie na telefonie
  nie wróci przy następnym scaleniu; tombstone'y wygasają po 90 dniach.
- Ponowne dodanie tytułu z nowszym `syncAt` przywraca go mimo tombstone'a.
- Push jest debounce'owany (~1,2 s), pull przy starcie, powrocie do karty i co 90 s.
- Jeśli pobranie z chmury zmieni dane, strona odświeża się raz (chyba że akurat
  leci wideo) — to najprostszy sposób, by React zobaczył nową listę.

### Diagnostyka

Przyciski i status siedzą w nagłówku, po lewej stronie przycisku
„Aplikacja Android / TV” („Zaloguj / sync” → panel, zębatka → ustawienia).
Na wąskich ekranach przenoszą się do prawego górnego rogu. Typowe błędy:

| Komunikat | Przyczyna |
| --- | --- |
| `Brak uprawnień do Firestore…` | brak reguły `users/{uid}/web` (punkt 3) |
| `Firebase odrzucił klucz API…` | restrykcje klucza (Android/iOS) — dodaj aplikację Web |
| `Logowanie e-mailem jest wyłączone…` | provider Email/Password wyłączony |

## Profile i ustawienia

Zębatka obok przycisku synchronizacji otwiera panel ustawień. Moduł `profiles.js`
jest źródłem prawdy dla listy profili — bundle czyta z niego tablicę zamiast
wbudowanej czwórki (`window.__PVProfiles.list()`).

### Co można zmienić

- **nazwę** (1–20 znaków), **kolor akcentu**, **odznakę** (2 znaki, domyślnie inicjały),
- **flagę „profil dziecięcy”**,
- **dodawać i usuwać profile** — maksymalnie 6; usunąć można każdy profil
  (także wbudowane `main`, `salon-tv`, `filmy`, `kids`), byle został przynajmniej jeden,
- **przełączać profil** (przycisk „Użyj” albo menu „Przełącz profil” w nagłówku),
- **czyścić dane** aktywnego profilu i **wylogować** konto.

Po zapisaniu zmian strona przeładowuje się, żeby React odczytał nową listę profili.

### Klucze w `localStorage`

| Klucz | Znaczenie |
| --- | --- |
| `pv_profiles_v2` | definicje profili (nazwa, akcent, odznaka, `isKids`) |
| `pv_profile_v1` | ID aktywnego profilu (zapisuje też sama aplikacja) |
| `pv_mylist_v2_<id>` | „Moja lista” danego profilu (≤ 60 pozycji) |
| `pv_progress_v2_<id>` | postęp oglądania danego profilu (≤ 20 pozycji) |
| `pv_removed_v2_<id>` | nagrobki usunięć tego profilu (90 dni) |
| `pv_mylist_v1`, `pv_progress_v1` | stare, wspólne klucze — kopiowane raz do aktywnego profilu, potem nietknięte (kopia bezpieczeństwa) |

### Synchronizacja profili

| Ścieżka Firestore | Zawartość |
| --- | --- |
| `users/{uid}/profiles/{profileId}` | `name`, `accent`, `badgeText`, `isKids`, `order`, `updatedAtMillis` |
| `users/{uid}/web/state` | lista i postęp profilu `main` (zgodność ze starszymi wersjami) |
| `users/{uid}/web/state_<id>` | lista i postęp pozostałych profili |

Reguły z sekcji wyżej już to pokrywają (`profiles/{profileId}` i `web/{docId}`
dopasowują dowolne ID), więc w konsoli Firebase nie trzeba nic zmieniać.
Konflikty rozstrzyga `updatedAtMillis` (last-write-wins) — zarówno dla danych, jak i dla definicji profili.

## PWA i tryb offline

Strona jest instalowalna jako aplikacja (Chrome/Edge/Android, „Dodaj do ekranu głównego”
na iOS i w przeglądarkach TV) i działa po pierwszym wejściu także bez sieci.

| Plik | Rola |
| --- | --- |
| `manifest.webmanifest` | nazwa, ikony 192/512 + maskable, `display: standalone`, `theme_color` |
| `sw.js` | service worker: cache powłoki, katalogu, strumieni i plakatów |
| `pwa.js` | rejestracja SW, pasek „Nowa wersja” i „Brak połączenia”, `window.__PVPWA` |
| `offline.html` | ekran zapasowy dla nawigacji bez sieci |
| `icons/*.png` | ikony 32/192/512/maskable + `apple-touch-icon` 180 |

### Strategie cache

| Zasób | Strategia |
| --- | --- |
| nawigacje (HTML) | network-first → cache powłoki → `offline.html` |
| `static-catalog.json` | stale-while-revalidate (start z cache, świeżość w tle) |
| `streams/<id>.json` | network-first → cache (offline pokaże ostatnio odwiedzone) |
| JS/CSS/ikony | cache-first (URL-e mają `?v=<hash>`, więc cache nie „zakleszcza” wersji) |
| plakaty (`image.tmdb.org`, `wsrv.nl`, `themoviedb.org`, DuckDuckGo) | cache-first, limit 160 obrazków |
| `identitytoolkit` / `firestore` / `securetoken` | **nigdy** nie cache'owane (logowanie i sync zawsze na żywo) |

Cache ma limit: 160 obrazków i 80 plików runtime (najstarsze wypadają).

### Aktualizacja aplikacji

`sw.js` ma `VERSION` i listę `SHELL` nadpisywane przez `tools/version-assets.mjs`,
więc każdy deploy unieważnia stare cache. Gdy w tle pojawi się nowa wersja,
`pwa.js` pokazuje pasek **„Nowa wersja PureVideo jest gotowa — Odśwież”**.

```js
// konsola: przydatne przy testach
await __PVPWA.update();        // sprawdź nową wersję
await __PVPWA.clearCaches();   // wyczyść cache (pv-*)
```

### Testowanie offline

1. Otwórz stronę, przejdź po kilku tytułach (żeby wpadły do cache).
2. DevTools → **Application → Service Workers** → zaznacz **Offline**.
3. Odśwież — powinien wstać katalog z cache, a wejście w nieodwiedzony tytuł
   pokaże `offline.html` lub pusty odtwarzacz.

## Tryb TV i aplikacja na Android TV

Interfejs telewizyjny to **ta sama strona w innym układzie** — nie osobna aplikacja.
Podgląd projektu (działa w przeglądarce, nawigacja strzałkami jak pilotem):

```bash
node tools/build-tv-preview.mjs     # generuje tv-preview.html z static-catalog.json
python3 -m http.server 8080         # http://localhost:8080/tv-preview.html
```

`tv-preview.html` jest samodzielny (dane katalogu wbudowane), więc otwiera się też z `file://`.

### Różnice wobec wersji desktop

| Element | WWW | Android TV |
| --- | --- | --- |
| Nawigacja | górny pasek | lewa szyna ikon |
| Sterowanie | mysz / hover | fokus + pierścień, strzałki pilota |
| Karty | powiększenie na hover | fokus + auto-przewijanie rzędu |
| Hero | pełna wysokość | ok. 42% wysokości, żeby zmieściły się rzędy |
| Jednostki | `px` / `vw` | skalowanie od wysokości (`vh`), 1920×1080 lub 4K |
| Podpowiedzi | brak | pasek ◀ ▶ ▲ ▼ / OK / WSTECZ |

### Banner dla launchera TV

Android TV wymaga w manifeście `android:banner` w rozmiarze **320×180**:

```bash
pip install pillow
python3 tools/generate-tv-banner.py   # icons/tv-banner-320x180.png + 640x360
```

### Docelowa aplikacja (APK)

APK to wrapper (Capacitor/WebView) ładujący tę stronę, z manifestem zawierającym
`LEANBACK_LAUNCHER`, banner i `uses-feature android.software.leanback` (wartość `false`,
żeby ten sam plik działał też na telefonie). Odtwarzanie idzie przez `hls.js` (MSE),
które obsługuje WebView Androida. Build musi się odbywać poza tą maszyną
(brak JDK/Android SDK) — np. w GitHub Actions.

## Zgodność ze starymi WebView (telewizory)

Bundle aplikacji zawiera składnię ES2020 (`?.`, `??`, `||=`), której nie parsują
WebView sprzed Chrome 85 — a takie właśnie bywają w telewizorach z Androidem
i w emulatorach Android TV. Objaw: czarny ekran, mimo że działa np. zębatka ustawień.

Rozwiązanie: **dwa warianty** ładowane przez inline loader w `index.html` (ES5):

| Warunek | Ładowane pliki |
| --- | --- |
| przeglądarka przechodzi test składni (`.?.`, `??`, `??=`, `||=`, `&&=`, klasy, opcjonalny `catch`, `Promise.allSettled`, `replaceAll`) | `assets/polyfills.js` → `pwa.js`, `profiles.js`, `sync.js`, `assets/index-uRAdpUCe.js` (moduły) |
| starszy WebView | `assets/polyfills.js` → `assets/legacy-app.js` → `assets/index-legacy.js` (klasyczne skrypty, ES2015) |

`assets/polyfills.js` (ES5) uzupełnia brakujące API: `String.prototype.replaceAll/at/padStart/padEnd/trimStart/trimEnd`,
`Array.prototype.at/findLast/findLastIndex/includes/flat/flatMap`, `Object.fromEntries/hasOwn/entries/values`,
`Promise.allSettled/any/finally`, `queueMicrotask`, `globalThis`, `structuredClone`, `AbortController`/`AbortSignal`,
`ResizeObserver`, `IntersectionObserver`, `Element.prototype.scrollTo` z obiektem opcji.

Próg docelowy to **Chromium 58+** — czyli WebView z Android TV 8.0 (np. Sony BRAVIA XG80/XG81/XG83,
KD-65XG8096), gdzie systemowy WebView bywa starszy niż 85 i moduły ES2020 nie mają prawa się sparsować.
Test: `node tools/tests/polyfills.test.mjs` (20 asercji na „starym silniku”).

Detekcja sprawdza **każdą** używaną konstrukcję, bo Chrome 80–84 zna `?.` i `??`,
ale nie `??=`/`||=`/`&&=` — sam test optional chainingu dawał fałszywe „nowoczesna”
i kończył się czarnym ekranem. Dodatkowo: jeśli `#root` jest pusty po 6 s,
strona **automatycznie** przechodzi na `?legacy=1` (jednorazowo, flaga w `sessionStorage`).

Przełączanie ręczne: `?legacy=1` (wymuś zgodność) i `?legacy=0` (wymuś nowoczesny).
Po 7 sekundach bez zawartości `#root` (albo pod `?diag=1`) pokazuje się **panel
diagnostyczny**: tryb, User-Agent, liczba elementów w `#root` i lista błędów JS.

Warianty legacy generuje się lokalnie (GitHub Pages nic nie buduje):

```bash
node tools/build-legacy.mjs          # assets/legacy-app.js + assets/index-legacy.js
node tools/version-assets.mjs        # hashe ?v= + wersja i SHELL w sw.js
```

Pliki legacy są commitowane — pamiętaj o ich przebudowie po każdej zmianie
`profiles.js`, `sync.js`, `pwa.js` lub bundla.

## Wersjonowanie plików (cache)

GitHub Pages cache'uje assety, a build ma stałe nazwy (`assets/index-uRAdpUCe.js`),
więc bez zmiany URL-a przeglądarka potrafi pokazywać starą wersję po deployu.
Po każdej zmianie w `assets/`, `sync.js` lub `sync-core.js` uruchom:

```bash
node tools/version-assets.mjs
```

Skrypt dopisuje `?v=<hash>` do `index.html` (bundle, CSS, `profiles.js`, `pwa.js`),
do importu `sync-core.js` w `sync.js`, a także **nadpisuje `VERSION` i listę `SHELL`
w `sw.js`** — dzięki temu service worker od razu unieważnia stare cache.

## Znane ograniczenia

- Eksport zawiera odcinki tylko **pierwszego sezonu** dla seriali — pozostałe sezony
  nie mają danych, więc selektor sezonów pokazuje wyłącznie sezony z odcinkami.
- Źródła wideo to zewnętrzne linki HLS (vidneo.cc). Jeśli dostawca je zmieni lub
  zablokuje, odtwarzanie nie zadziała — to nie jest problemem tej strony.
- Plakaty i tła pochodzą z `image.tmdb.org` (lub z proxy, gdy jest zablokowane),
  więc wymagają internetu.
