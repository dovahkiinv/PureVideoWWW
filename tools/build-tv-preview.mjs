#!/usr/bin/env node
/*
 * Buduje tv-preview.html — statyczny podgląd interfejsu PureVideo w trybie
 * telewizyjnym (1920x1080, nawigacja strzałkami jak pilotem).
 *
 * Dane pochodzą z static-catalog.json i są wbudowane w plik, więc podgląd
 * działa też bez serwera HTTP (np. z file://).
 *
 * Użycie: node tools/build-tv-preview.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const catalog = JSON.parse(readFileSync(join(root, 'static-catalog.json'), 'utf8'));

const compact = (item) => ({
  t: item.title,
  p: item.poster,
  b: item.backdrop,
  g: item.genres || [],
  r: item.rating,
  y: item.year,
  s: !!item.isSeries,
  c: item.certification || '',
  d: item.description || '',
});

const home = catalog.catalogs.home;
const hero = compact(home.heroItems[0]);
const rows = home.rows.slice(0, 5).map((row) => ({
  title: row.title,
  items: row.items.slice(0, 12).map(compact),
}));

const top10 = [...catalog.allItems]
  .filter((item) => item.poster && item.rating)
  .sort((a, b) => b.rating - a.rating)
  .slice(0, 10)
  .map(compact);

rows.unshift({ title: 'Top 10 w tym tygodniu', items: top10, numbered: true });

const data = { hero, rows };
const escapeHtml = (value) => String(value == null ? '' : value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

const html = `<!DOCTYPE html>
<html lang="pl">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>PureVideo — podgląd Android TV</title>
<style>
  :root { color-scheme: dark; --focus: #ffffff; --accent: #e50914; }
  * { box-sizing: border-box; }
  html, body { margin: 0; height: 100%; background: #000; overflow: hidden; }
  body { display: grid; place-items: center; font-family: "Plus Jakarta Sans", system-ui, sans-serif; color: #f7f7f7; }

  .stage { position: relative; width: min(100vw, 177.7vh); height: min(56.25vw, 100vh); overflow: hidden;
    background: radial-gradient(circle at 70% 10%, #1c1c22 0%, #101013 45%, #0a0a0c 100%); }

  /* szyna nawigacji */
  .rail { position: absolute; inset: 0 auto 0 0; width: 8.6%; padding: 3.4% 0 0; display: flex; flex-direction: column;
    align-items: center; gap: 1.6%; background: linear-gradient(90deg, rgba(0,0,0,.55), rgba(0,0,0,0)); }
  .rail .logo { width: 46%; margin-bottom: 8%; border-radius: 22%; box-shadow: 0 8px 24px rgba(0,0,0,.5); }
  .nav { width: 74%; display: flex; flex-direction: column; align-items: center; gap: 5%; padding: 4% 0; border-radius: 14px;
    color: #9a9a9a; transition: background .18s, color .18s, transform .18s; }
  .nav svg { width: 46%; height: auto; }
  .nav span { font-size: 1.05vh; letter-spacing: .02em; margin-top: 12%; text-align: center; }
  .nav.focused { color: #fff; background: rgba(255,255,255,.1); box-shadow: inset 0 0 0 2px rgba(255,255,255,.85); transform: scale(1.04); }

  /* treść */
  .content { position: absolute; inset: 0 0 0 11%; padding: 3.2% 4% 0 0; display: flex; flex-direction: column; }
  .hero { position: relative; flex: 0 0 42%; border-radius: 18px; overflow: hidden; background: #141418; }
  .hero img { width: 100%; height: 100%; object-fit: cover; opacity: .82; }
  .hero .shade { position: absolute; inset: 0; background: linear-gradient(.08turn, rgba(8,8,10,.96) 18%, rgba(8,8,10,.35) 58%, rgba(8,8,10,.05) 85%); }
  .hero .text { position: absolute; left: 3.4%; bottom: 12%; max-width: 56%; }
  .hero .badge { display: inline-flex; align-items: center; gap: .5em; padding: .35em .7em; border-radius: 6px;
    background: rgba(255,255,255,.1); font-size: 1.05vh; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; }
  .hero h1 { margin: .5em 0 .35em; font-family: "Outfit", system-ui, sans-serif; font-size: 4.1vh; line-height: 1.1; letter-spacing: -.02em; }
  .hero .meta { color: #b9b9b9; font-size: 1.35vh; }
  .hero .desc { color: #d3d3d3; font-size: 1.25vh; line-height: 1.5; margin-top: .8em; max-width: 92%;
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .hero .actions { display: flex; gap: .8em; margin-top: 1.6em; }
  .btn { display: inline-flex; align-items: center; gap: .55em; padding: .85em 1.5em; border-radius: 999px; border: 0;
    font: 700 1.35vh/1 "Plus Jakarta Sans", system-ui, sans-serif; cursor: pointer; color: #0a0a0a; background: #fff; }
  .btn.ghost { background: rgba(255,255,255,.14); color: #fff; box-shadow: inset 0 0 0 1px rgba(255,255,255,.28); }
  .btn.focused { box-shadow: 0 0 0 3px #fff, 0 12px 30px rgba(0,0,0,.55); transform: scale(1.04); }

  /* rzędy */
  .rows { flex: 1; overflow: hidden; padding-top: 2.2%; }
  .row { margin-bottom: 1.9%; }
  .row h2 { margin: 0 0 .55em; font-size: 1.55vh; font-weight: 700; letter-spacing: .01em; }
  .row h2 em { color: #8f8f8f; font-style: normal; font-weight: 600; margin-left: .6em; font-size: .85em; }
  .track { display: flex; gap: .75%; transition: transform .22s ease; will-change: transform; }
  .card { position: relative; flex: 0 0 auto; width: 7.2%; border-radius: 10px; overflow: hidden; background: #1a1a1e;
    transition: transform .16s, box-shadow .16s; }
  .card img { width: 100%; aspect-ratio: 2/3; object-fit: cover; display: block; background: #24242a; }
  .card .rank { position: absolute; left: 4%; top: 2%; font: 800 3vh/1 "Outfit", system-ui, sans-serif; color: #fff;
    text-shadow: 0 2px 10px rgba(0,0,0,.8); }
  .card .cap { padding: 6% 7% 8%; font-size: 1.05vh; line-height: 1.35; color: #cfcfcf; }
  .card .cap b { display: block; color: #fff; font-size: 1.1vh; margin-bottom: .25em;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .card.focused { transform: scale(1.09); box-shadow: 0 0 0 3px #fff, 0 16px 34px rgba(0,0,0,.65); z-index: 2; }

  /* pasek podpowiedzi */
  .hints { position: absolute; left: 11%; right: 0; bottom: 0; display: flex; align-items: center; gap: 1.6%;
    padding: 1.1% 4% 1.4% 0; font-size: 1.15vh; color: #9c9c9c; }
  .hints kbd { display: inline-flex; align-items: center; justify-content: center; min-width: 2.1em; height: 2.1em;
    padding: 0 .45em; margin-right: .45em; border-radius: 6px; background: rgba(255,255,255,.12);
    box-shadow: inset 0 0 0 1px rgba(255,255,255,.2); color: #fff; font: 700 .95em/1 system-ui, sans-serif; }
  .hints .spacer { flex: 1; }
  .hints .tag { color: #e8e8e8; background: rgba(229,9,20,.18); box-shadow: inset 0 0 0 1px rgba(229,9,20,.45);
    padding: .45em .8em; border-radius: 999px; font-weight: 700; }

  .toast { position: absolute; left: 50%; bottom: 12%; transform: translate(-50%, 12px); padding: .9em 1.4em;
    border-radius: 12px; background: rgba(20,20,24,.96); box-shadow: 0 0 0 1px rgba(255,255,255,.14), 0 18px 40px rgba(0,0,0,.6);
    font-size: 1.3vh; opacity: 0; pointer-events: none; transition: opacity .18s, transform .18s; }
  .toast.show { opacity: 1; transform: translate(-50%, 0); }
  .note { position: absolute; right: 1.4%; top: 1.2%; font-size: 1vh; color: #7c7c7c; text-align: right; line-height: 1.5; }
</style>
</head>
<body>
<div class="stage" id="stage">
  <nav class="rail">
    <img class="logo" src="./icons/icon-192.png" alt="PureVideo" />
    <div class="nav f" tabindex="-1" data-kind="nav" data-label="Szukaj">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/></svg>
      <span>Szukaj</span>
    </div>
    <div class="nav f" tabindex="-1" data-kind="nav" data-label="Strona główna">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 10.5 12 3l9 7.5"/><path d="M5.5 9.5V21h13V9.5"/></svg>
      <span>Główna</span>
    </div>
    <div class="nav f" tabindex="-1" data-kind="nav" data-label="Filmy">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 4v16"/></svg>
      <span>Filmy</span>
    </div>
    <div class="nav f" tabindex="-1" data-kind="nav" data-label="Seriale">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="7" width="20" height="13" rx="2"/><path d="m8 3 4 4 4-4"/></svg>
      <span>Seriale</span>
    </div>
    <div class="nav f" tabindex="-1" data-kind="nav" data-label="Moja lista">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 5h16M4 12h16M4 19h10"/></svg>
      <span>Lista</span>
    </div>
    <div class="nav f" tabindex="-1" data-kind="nav" data-label="Ustawienia">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/></svg>
      <span>Ustawienia</span>
    </div>
  </nav>

  <div class="content">
    <section class="hero">
      <img src="${escapeHtml(hero.b || hero.p || '')}" alt="" />
      <div class="shade"></div>
      <div class="text">
        <span class="badge">${hero.s ? 'Serial' : 'Film'}${hero.c ? ' · ' + escapeHtml(hero.c) : ''}${hero.r ? ' · TMDB ' + hero.r.toFixed(1) : ''}</span>
        <h1>${escapeHtml(hero.t)}</h1>
        <div class="meta">${escapeHtml((hero.g || []).slice(0, 3).join(' · '))}${hero.y ? ' · ' + hero.y : ''}</div>
        <div class="desc">${escapeHtml(hero.d)}</div>
        <div class="actions">
          <button class="btn f" data-kind="action" data-label="Odtwórz ${escapeHtml(hero.t)}">▶ Odtwórz</button>
          <button class="btn ghost f" data-kind="action" data-label="Więcej informacji">Więcej informacji</button>
        </div>
      </div>
    </section>

    <div class="rows" id="rows"></div>
  </div>

  <div class="hints">
    <span><kbd>◀</kbd><kbd>▶</kbd><kbd>▲</kbd><kbd>▼</kbd> nawigacja</span>
    <span><kbd>OK</kbd> wybierz</span>
    <span><kbd>WSTECZ</kbd> powrót</span>
    <span class="spacer"></span>
    <span class="tag">Podgląd trybu TV</span>
  </div>

  <div class="note">1920 × 1080 · Android TV<br />ta sama strona, inny układ</div>
  <div class="toast" id="toast"></div>
</div>

<script>
const DATA = ${JSON.stringify(data)};

const rowsEl = document.getElementById('rows');
const toast = document.getElementById('toast');
let toastTimer = 0;

function showToast(text) {
  toast.textContent = text;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 1800);
}

function cardHtml(item, index, numbered) {
  return \`<div class="card f" tabindex="-1" data-kind="card" data-label="\${item.t}">
    \${numbered ? '<span class="rank">' + (index + 1) + '</span>' : ''}
    <img loading="lazy" src="\${item.p || ''}" alt="" />
    <div class="cap"><b>\${item.t}</b>\${item.y || ''}\${item.r ? ' · ' + item.r.toFixed(1) : ''}</div>
  </div>\`;
}

for (const row of DATA.rows) {
  const section = document.createElement('section');
  section.className = 'row';
  const heading = document.createElement('h2');
  heading.innerHTML = \`\${row.title}<em>\${row.items.length} tytułów</em>\`;
  const track = document.createElement('div');
  track.className = 'track';
  track.innerHTML = row.items.map((item, index) => cardHtml(item, index, !!row.numbered)).join('');
  section.appendChild(heading);
  section.appendChild(track);
  rowsEl.appendChild(section);
}

const focusables = () => [...document.querySelectorAll('.f')];
let current = document.querySelector('.card');

function setFocus(element) {
  if (!element) return;
  focusables().forEach((node) => node.classList.remove('focused'));
  element.classList.add('focused');
  current = element;
  const track = element.closest('.track');
  if (track) {
    const box = element.getBoundingClientRect();
    const trackBox = track.getBoundingClientRect();
    const shift = parseInt(track.dataset.shift || '0', 10);
    if (box.left < trackBox.left + 8) {
      track.dataset.shift = String(shift + Math.round(box.width * 1.1));
    } else if (box.right > trackBox.right - 8) {
      track.dataset.shift = String(Math.max(0, shift - Math.round(box.width * 1.1)));
    }
    track.style.transform = \`translateX(\${track.dataset.shift || 0}px)\`;
  }
  element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

setTimeout(() => setFocus(current), 60);

function centerOf(element) {
  const rect = element.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, rect };
}

function move(direction) {
  if (!current) return;
  const from = centerOf(current);
  const candidates = focusables().filter((node) => node !== current);
  let best = null;
  let bestScore = Infinity;
  for (const node of candidates) {
    const to = centerOf(node);
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    let primary = 0;
    let secondary = 0;
    if (direction === 'left') { if (dx > -4) continue; primary = -dx; secondary = Math.abs(dy); }
    if (direction === 'right') { if (dx < 4) continue; primary = dx; secondary = Math.abs(dy); }
    if (direction === 'up') { if (dy > -4) continue; primary = -dy; secondary = Math.abs(dx); }
    if (direction === 'down') { if (dy < 4) continue; primary = dy; secondary = Math.abs(dx); }
    // nachodzenie na osie jest ważniejsze niż odległość po skosie
    const score = primary + secondary * 2.2;
    if (score < bestScore) { bestScore = score; best = node; }
  }
  if (best) setFocus(best);
}

function activate(element) {
  const kind = element.dataset.kind;
  const label = element.dataset.label || '';
  if (kind === 'nav') showToast('Sekcja: ' + label);
  else if (kind === 'action') showToast(label.startsWith('Odtwórz') ? 'Odtwarzanie: ' + label.replace('Odtwórz ', '') : label);
  else showToast('Otwieram: ' + label);
}

document.addEventListener('keydown', (event) => {
  const key = event.key;
  if (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'ArrowUp' || key === 'ArrowDown') {
    event.preventDefault();
    move(key.replace('Arrow', '').toLowerCase());
  } else if (key === 'Enter' || key === ' ') {
    event.preventDefault();
    if (current) activate(current);
  } else if (key === 'Escape' || key === 'Backspace') {
    event.preventDefault();
    const home = document.querySelector('.card');
    if (home) setFocus(home);
    showToast('Powrót');
  }
});

document.addEventListener('mousemove', (event) => {
  const target = event.target.closest('.f');
  if (target && target !== current) setFocus(target);
});

document.addEventListener('click', (event) => {
  const target = event.target.closest('.f');
  if (target) { setFocus(target); activate(target); }
});
</script>
</body>
</html>
`;

writeFileSync(join(root, 'tv-preview.html'), html);
console.log('tv-preview.html zapisany —', (html.length / 1024).toFixed(1), 'KB,', rows.length, 'rzędów');
