/*
 * PureVideo — rejestracja service workera i drobne UI PWA.
 *
 * - rejestruje ./sw.js (scope: cała strona),
 * - pokazuje pasek „Nowa wersja — odśwież”, gdy w tle pojawi się nowy SW,
 * - pokazuje pasek „Brak połączenia”, gdy przeglądarka zgubi sieć,
 * - udostępnia window.__PVPWA (install / update / clearCaches).
 */

(function () {
  'use strict';

  if (window.__PVPWA) return;

  const isProd = (() => {
    try {
      return location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    } catch {
      return false;
    }
  })();

  const STYLE = `
.pv-pwa-bar{position:fixed;left:50%;transform:translateX(-50%);bottom:16px;z-index:95;display:flex;align-items:center;gap:10px;
  padding:9px 10px 9px 14px;border-radius:999px;border:1px solid rgba(255,255,255,.16);background:rgba(20,20,20,.95);
  color:#f7f7f7;font:600 12px/1 "Plus Jakarta Sans",system-ui,sans-serif;box-shadow:0 12px 36px rgba(0,0,0,.55);
  backdrop-filter:blur(12px);max-width:calc(100vw - 24px)}
.pv-pwa-bar[hidden]{display:none}
.pv-pwa-bar .dot{width:8px;height:8px;border-radius:50%;background:#e50914;flex:0 0 auto}
.pv-pwa-bar .msg{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pv-pwa-bar button{border:0;border-radius:999px;padding:7px 12px;background:#e50914;color:#fff;
  font:700 11px/1 "Plus Jakarta Sans",system-ui,sans-serif;cursor:pointer}
.pv-pwa-bar button.ghost{background:rgba(255,255,255,.12)}
.pv-pwa-bar button:hover{filter:brightness(1.12)}
@media (max-width:520px){.pv-pwa-bar{font-size:11px;padding:8px 8px 8px 12px}}
`;

  let bar = null;
  let barText = null;
  let barAction = null;
  let registration = null;

  function ensureBar() {
    if (bar) return bar;
    const style = document.createElement('style');
    style.textContent = STYLE;
    document.head.appendChild(style);

    bar = document.createElement('div');
    bar.className = 'pv-pwa-bar';
    bar.hidden = true;

    const dot = document.createElement('span');
    dot.className = 'dot';

    barText = document.createElement('span');
    barText.className = 'msg';

    barAction = document.createElement('button');
    barAction.type = 'button';

    bar.appendChild(dot);
    bar.appendChild(barText);
    bar.appendChild(barAction);
    document.body.appendChild(bar);
    return bar;
  }

  function showBar(message, actionLabel, action) {
    if (!document.body) return;
    ensureBar();
    barText.textContent = message;
    if (actionLabel && action) {
      barAction.textContent = actionLabel;
      barAction.hidden = false;
      barAction.onclick = action;
    } else {
      barAction.hidden = true;
      barAction.onclick = null;
    }
    bar.hidden = false;
  }

  function hideBar() {
    if (bar) bar.hidden = true;
  }

  function showOnline() {
    hideBar();
  }

  function showOffline() {
    showBar('Brak połączenia — przeglądasz z pamięci podręcznej', 'Odśwież', () => location.reload());
  }

  function offerUpdate(worker) {
    if (!worker) return;
    showBar('Nowa wersja PureVideo jest gotowa', 'Odśwież', () => {
      try {
        worker.postMessage({ type: 'SKIP_WAITING' });
      } catch {}
    });
    let reloading = false;
    const reload = () => {
      if (reloading) return;
      reloading = true;
      location.reload();
    };
    worker.addEventListener('statechange', () => {
      if (worker.state === 'activated') reload();
    });
  }

  async function register() {
    if (!('serviceWorker' in navigator)) return null;
    try {
      registration = await navigator.serviceWorker.register('./sw.js', { scope: './' });

      // Nowy SW przejmuje stronę — zaproponuj odświeżenie.
      if (registration.waiting && navigator.serviceWorker.controller) {
        offerUpdate(registration.waiting);
      }
      registration.addEventListener('updatefound', () => {
        const installing = registration.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) {
            offerUpdate(registration.waiting || installing);
          }
        });
      });
      return registration;
    } catch (error) {
      // Rejestracja nigdy nie może wywalić aplikacji.
      if (window.console && console.warn) console.warn('PWA: rejestracja service workera nie udała się', error);
      return null;
    }
  }

  function boot() {
    if (!isProd) return;

    window.addEventListener('online', showOnline);
    window.addEventListener('offline', showOffline);
    if (navigator.onLine === false) showOffline();

    void register();

    // Instalacja z przeglądarki (Android/desktop Chrome).
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      window.__PVInstallPrompt = event;
      showBar('Zainstaluj PureVideo na urządzeniu', 'Zainstaluj', async () => {
        const prompt = window.__PVInstallPrompt;
        if (!prompt) return;
        hideBar();
        try {
          await prompt.prompt();
          window.__PVInstallPrompt = null;
        } catch {}
      });
    });

    window.addEventListener('appinstalled', () => {
      window.__PVInstallPrompt = null;
      hideBar();
    });
  }

  window.__PVPWA = {
    get registration() {
      return registration;
    },
    async update() {
      if (!registration) return false;
      await registration.update();
      return true;
    },
    async clearCaches() {
      try {
        const controller = navigator.serviceWorker && navigator.serviceWorker.controller;
        if (controller) controller.postMessage({ type: 'CLEAR_CACHES' });
        const names = await caches.keys();
        await Promise.all(names.filter((n) => n.startsWith('pv-')).map((n) => caches.delete(n)));
        return true;
      } catch {
        return false;
      }
    },
    showBar,
    hideBar,
  };

  if (document.body) boot();
  else document.addEventListener('DOMContentLoaded', boot, { once: true });
})();
