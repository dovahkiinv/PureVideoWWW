/*
 * PureVideo — profile i ustawienia (bez frameworka, bez backendu).
 *
 * Ten moduł jest źródłem prawdy dla listy profili: nazw, kolorów akcentu,
 * odznak i flagi "profil dziecięcy". Bundle aplikacji czyta z niego tablicę
 * profili (window.__PVProfiles.list()) zamiast wbudowanej na sztywno czwórki,
 * a dane ("Moja lista", postęp, nagrobki) są trzymane per profil:
 *
 *   pv_mylist_v2_<id>, pv_progress_v2_<id>, pv_removed_v2_<id>
 *
 * Aktywny profil nadal w pv_profile_v1 (zgodność z tym, co zapisuje aplikacja).
 * Stare, wspólne klucze pv_mylist_v1 / pv_progress_v1 są raz kopiowane do
 * aktywnego profilu, a potem zostają nietknięte jako kopia bezpieczeństwa.
 *
 * Synchronizacja nazw profili i danych odbywa się w sync.js (Firebase REST):
 *   users/{uid}/profiles/{profileId}   — definicje profili
 *   users/{uid}/web/state[_<id>]       — lista i postęp danego profilu
 */

(function () {
  'use strict';

  if (window.__PVProfiles) return;

  const PROFILES_KEY = 'pv_profiles_v2';
  const ACTIVE_KEY = 'pv_profile_v1';
  const LEGACY_MYLIST = 'pv_mylist_v1';
  const LEGACY_PROGRESS = 'pv_progress_v1';
  const MAX_PROFILES = 6;
  const MAX_NAME = 20;

  const ACCENTS = ['#e50914', '#2563eb', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4', '#94a3b8'];

  const DEFAULTS = [
    { id: 'main', name: 'Główny', accent: '#e50914', badgeText: 'PV', isDefault: true },
    { id: 'salon-tv', name: 'Salon TV', accent: '#2563eb', badgeText: 'TV', isDefault: true },
    { id: 'filmy', name: 'Kino', accent: '#10b981', badgeText: 'HD', isDefault: true },
    { id: 'kids', name: 'Dzieci', accent: '#f59e0b', badgeText: 'JR', isDefault: true, isKids: true },
  ];

  /* ------------------------------------------------------------- helpers */

  function safeParse(raw, fallback) {
    if (!raw) return fallback;
    try {
      const parsed = JSON.parse(raw);
      return parsed == null ? fallback : parsed;
    } catch {
      return fallback;
    }
  }

  function sanitizeId(value) {
    return String(value == null ? '' : value)
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '')
      .slice(0, 24);
  }

  function initials(name) {
    const parts = String(name || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2);
    const letters = parts.map((part) => part[0] || '').join('');
    return (letters || 'PV').toUpperCase().slice(0, 2);
  }

  function normalize(profile, fallbackId) {
    const id = sanitizeId(profile && profile.id) || fallbackId || 'p-' + Date.now().toString(36);
    const name = String((profile && profile.name) || 'Profil').trim().slice(0, MAX_NAME) || 'Profil';
    const accentRaw = String((profile && profile.accent) || '').trim();
    const accent = /^#[0-9a-f]{6}$/i.test(accentRaw) ? accentRaw.toLowerCase() : ACCENTS[0];
    const badgeRaw = String((profile && profile.badgeText) || '').trim().slice(0, 2);
    return {
      id,
      name,
      accent,
      badgeText: (badgeRaw || initials(name)).toUpperCase(),
      isKids: !!(profile && profile.isKids),
      isDefault: !!(profile && profile.isDefault),
    };
  }

  function readStore() {
    const raw = safeParse(localStorage.getItem(PROFILES_KEY), null);
    if (!Array.isArray(raw) || !raw.length) return DEFAULTS.map((p) => normalize(p));
    const seen = new Set();
    const out = [];
    for (const item of raw) {
      const normalized = normalize(item);
      if (seen.has(normalized.id)) continue;
      seen.add(normalized.id);
      out.push(normalized);
    }
    return out.length ? out : DEFAULTS.map((p) => normalize(p));
  }

  const profiles = readStore();

  function writeStore() {
    try {
      localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
    } catch {}
  }

  function activeId() {
    let id = null;
    try {
      id = localStorage.getItem(ACTIVE_KEY);
    } catch {}
    if (!id || !profiles.some((p) => p.id === id)) id = profiles[0].id;
    return id;
  }

  function active() {
    const id = activeId();
    return profiles.find((p) => p.id === id) || profiles[0];
  }

  /** Klucz localStorage dla danych bieżącego profilu. */
  function key(kind) {
    const id = activeId();
    if (kind === 'mylist') return 'pv_mylist_v2_' + id;
    if (kind === 'removed') return 'pv_removed_v2_' + id;
    return 'pv_progress_v2_' + id;
  }

  function legacyToProfile() {
    // Jednorazowa migracja wspólnej listy/postępu (sprzed wprowadzenia profili).
    try {
      const listKey = key('mylist');
      const progressKey = key('progress');
      if (localStorage.getItem(listKey) == null) {
        const legacy = localStorage.getItem(LEGACY_MYLIST);
        if (legacy != null) localStorage.setItem(listKey, legacy);
      }
      if (localStorage.getItem(progressKey) == null) {
        const legacy = localStorage.getItem(LEGACY_PROGRESS);
        if (legacy != null) localStorage.setItem(progressKey, legacy);
      }
    } catch {}
  }

  legacyToProfile();

  /* ------------------------------------------------------------ mutations */

  function notify(kind) {
    try {
      if (kind === 'profiles' && window.PVSync && window.PVSync.onProfilesChange) {
        window.PVSync.onProfilesChange(profiles);
      }
    } catch {}
  }

  function setActive(id) {
    const target = profiles.find((p) => p.id === id) || profiles[0];
    try {
      localStorage.setItem(ACTIVE_KEY, target.id);
    } catch {}
    return target;
  }

  function switchTo(id) {
    setActive(id);
    try {
      location.reload();
    } catch {}
  }

  function upsert(next) {
    const normalized = normalize(next, next && next.id);
    const index = profiles.findIndex((p) => p.id === normalized.id);
    if (index >= 0) {
      normalized.isDefault = profiles[index].isDefault;
      profiles[index] = normalized;
    } else {
      if (profiles.length >= MAX_PROFILES) throw new Error('Możesz mieć maksymalnie ' + MAX_PROFILES + ' profile.');
      profiles.push(normalized);
    }
    writeStore();
    notify('profiles');
    return normalized;
  }

  function nextName() {
    let index = 1;
    const taken = new Set(profiles.map((p) => p.name.toLowerCase()));
    while (taken.has(('profil ' + index).toLowerCase())) index += 1;
    return 'Profil ' + index;
  }

  function create(name, accent) {
    if (profiles.length >= MAX_PROFILES) throw new Error('Możesz mieć maksymalnie ' + MAX_PROFILES + ' profile.');
    const id = 'p-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    return upsert({ id, name: name || nextName(), accent: accent || ACCENTS[4], isKids: false });
  }

  function remove(id) {
    const target = profiles.find((p) => p.id === id);
    if (!target) return false;
    if (profiles.length <= 1) throw new Error('Musi zostać przynajmniej jeden profil.');
    const wasActive = activeId() === id;
    const index = profiles.findIndex((p) => p.id === id);
    profiles.splice(index, 1);
    try {
      localStorage.removeItem('pv_mylist_v2_' + id);
      localStorage.removeItem('pv_progress_v2_' + id);
      localStorage.removeItem('pv_removed_v2_' + id);
    } catch {}
    if (wasActive) setActive(profiles[0].id);
    writeStore();
    notify('profiles');
    return true;
  }

  function applyRemote(list) {
    // Scalanie definicji profili przysłanych z Firestore (last-write-wins po updatedAtMillis).
    if (!Array.isArray(list) || !list.length) return false;
    let changed = false;
    for (const remote of list) {
      const id = sanitizeId(remote && remote.id);
      if (!id) continue;
      const index = profiles.findIndex((p) => p.id === id);
      const incoming = normalize(remote, id);
      const incomingAt = Number(remote && remote.updatedAtMillis) || 0;
      if (index < 0) {
        if (profiles.length >= MAX_PROFILES) continue;
        incoming.isDefault = false;
        profiles.push(incoming);
        changed = true;
        continue;
      }
      const current = profiles[index];
      incoming.isDefault = current.isDefault;
      const currentAt = Number(localStorage.getItem('pv_profile_at_' + id)) || 0;
      if (incomingAt > currentAt &&
        (current.name !== incoming.name || current.accent !== incoming.accent ||
          current.badgeText !== incoming.badgeText || current.isKids !== incoming.isKids)) {
        profiles[index] = incoming;
        try {
          localStorage.setItem('pv_profile_at_' + id, String(incomingAt));
        } catch {}
        changed = true;
      }
    }
    if (changed) writeStore();
    return changed;
  }

  /* --------------------------------------------------------- settings UI */

  const STYLE = `
.pv-set-fab{position:fixed;right:20px;top:72px;z-index:71;display:inline-flex;align-items:center;justify-content:center;
  width:40px;height:40px;border-radius:999px;border:1px solid rgba(255,255,255,.26);background:rgba(28,28,28,.92);
  color:#fff;backdrop-filter:blur(12px);cursor:pointer;box-shadow:0 8px 26px rgba(0,0,0,.55);transition:transform .2s,border-color .2s,background .2s}
.pv-set-fab:hover{transform:rotate(30deg);border-color:#e50914;background:rgba(229,9,20,.22)}
.pv-set-backdrop{position:fixed;inset:0;z-index:90;background:rgba(0,0,0,.66);backdrop-filter:blur(4px);display:flex;
  align-items:center;justify-content:center;padding:16px}
.pv-set-modal{width:100%;max-width:520px;max-height:88vh;overflow:auto;border-radius:20px;border:1px solid rgba(255,255,255,.12);
  background:#151515;color:#f7f7f7;font:400 13px/1.5 "Plus Jakarta Sans",system-ui,sans-serif;box-shadow:0 30px 80px rgba(0,0,0,.7)}
.pv-set-head{display:flex;align-items:center;justify-content:space-between;padding:16px 18px;border-bottom:1px solid rgba(255,255,255,.08)}
.pv-set-head h2{margin:0;font:700 15px/1 "Outfit",system-ui,sans-serif}
.pv-set-close{background:none;border:0;color:#9a9a9a;font-size:18px;cursor:pointer;line-height:1}
.pv-set-body{padding:14px 18px 18px}
.pv-set-label{font:600 10px/1 "Plus Jakarta Sans",system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#8a8a8a;margin:14px 0 8px}
.pv-set-row{display:flex;align-items:center;gap:10px;padding:8px;border-radius:12px;border:1px solid rgba(255,255,255,.07);margin-bottom:6px}
.pv-set-row.is-active{border-color:rgba(229,9,20,.55);background:rgba(229,9,20,.08)}
.pv-set-badge{width:30px;height:30px;border-radius:9px;display:flex;align-items:center;justify-content:center;
  font:800 11px/1 "Outfit",system-ui,sans-serif;color:#fff;flex:0 0 auto}
.pv-set-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.pv-set-mini{padding:5px 9px;border-radius:8px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);
  color:#e8e8e8;font:600 11px/1 "Plus Jakarta Sans",system-ui,sans-serif;cursor:pointer}
.pv-set-mini:hover{background:rgba(255,255,255,.14)}
.pv-set-mini.danger{color:#ff8b8b;border-color:rgba(255,80,80,.32)}
.pv-set-mini.primary{background:#e50914;border-color:#e50914;color:#fff}
.pv-set-mini[disabled]{opacity:.45;cursor:not-allowed}
.pv-set-form{padding:10px;border-radius:12px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.03);margin-bottom:8px}
.pv-set-input{width:100%;box-sizing:border-box;padding:8px 10px;border-radius:9px;border:1px solid rgba(255,255,255,.16);
  background:#0f0f0f;color:#fff;font:500 13px/1.3 "Plus Jakarta Sans",system-ui,sans-serif}
.pv-set-inline{display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap}
.pv-set-swatch{width:22px;height:22px;border-radius:50%;border:2px solid transparent;cursor:pointer}
.pv-set-swatch.on{border-color:#fff}
.pv-set-hint{color:#9a9a9a;font-size:11px;margin-top:6px}
.pv-set-status{color:#c9c9c9;font-size:12px;margin-bottom:8px}
.pv-set-actions{display:flex;gap:8px;flex-wrap:wrap}
@media (max-width:767px){.pv-set-fab{top:66px;right:12px;width:38px;height:38px}}
`;

  let ui = null;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function syncLine() {
    const sync = window.PVSync;
    if (!sync) return 'Moduł synchronizacji nieaktywny — profile zapisują się tylko lokalnie.';
    const email = sync.email || '';
    if (!email) return 'Nie zalogowano — profile zapisują się tylko lokalnie.';
    const status = sync.status || {};
    if (status.status === 'synced' && status.lastSyncAt) {
      const at = new Date(status.lastSyncAt).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
      return 'Zsynchronizowano ' + at + ' · ' + email;
    }
    if (status.message) return status.message + ' · ' + email;
    return 'Zalogowano jako ' + email + ' — synchronizacja gotowa.';
  }

  function buildForm(profile) {
    const form = el('div', 'pv-set-form');
    const isNew = !profile;
    const draft = profile
      ? { ...profile }
      : { id: null, name: '', accent: ACCENTS[4], badgeText: '', isKids: false };

    const nameInput = el('input', 'pv-set-input');
    nameInput.type = 'text';
    nameInput.maxLength = MAX_NAME;
    nameInput.placeholder = isNew ? nextName() : 'Nazwa profilu';
    nameInput.value = draft.name;
    form.appendChild(nameInput);

    const inline = el('div', 'pv-set-inline');
    const swatches = [];
    for (const color of ACCENTS) {
      const button = el('button', 'pv-set-swatch' + (draft.accent === color ? ' on' : ''));
      button.type = 'button';
      button.style.background = color;
      button.title = color;
      button.addEventListener('click', () => {
        draft.accent = color;
        swatches.forEach((s) => s.classList.toggle('on', s.dataset.color === color));
      });
      button.dataset.color = color;
      swatches.push(button);
      inline.appendChild(button);
    }
    form.appendChild(inline);

    const badgeInput = el('input', 'pv-set-input');
    badgeInput.type = 'text';
    badgeInput.maxLength = 2;
    badgeInput.placeholder = 'Odznaka (2 znaki)';
    badgeInput.value = draft.badgeText;
    badgeInput.style.maxWidth = '150px';
    badgeInput.style.marginTop = '8px';
    form.appendChild(badgeInput);

    const kidsLabel = el('label', 'pv-set-inline');
    kidsLabel.style.cursor = 'pointer';
    const kidsBox = document.createElement('input');
    kidsBox.type = 'checkbox';
    kidsBox.checked = !!draft.isKids;
    kidsLabel.appendChild(kidsBox);
    kidsLabel.appendChild(el('span', null, 'Profil dziecięcy'));
    form.appendChild(kidsLabel);

    nameInput.addEventListener('input', () => {
      if (!badgeInput.dataset.touched) {
        badgeInput.value = initials(nameInput.value);
      }
    });
    badgeInput.addEventListener('input', () => {
      badgeInput.dataset.touched = '1';
    });

    const actions = el('div', 'pv-set-inline');
    const save = el('button', 'pv-set-mini primary', isNew ? 'Dodaj profil' : 'Zapisz zmiany');
    save.type = 'button';
    const cancel = el('button', 'pv-set-mini', 'Anuluj');
    cancel.type = 'button';
    actions.appendChild(save);
    actions.appendChild(cancel);
    form.appendChild(actions);

    const hint = el('div', 'pv-set-hint', 'Nazwa zapisuje się w tym urządzeniu i — po zalogowaniu — na koncie Firebase.');
    form.appendChild(hint);

    save.addEventListener('click', () => {
      try {
        const name = nameInput.value.trim().slice(0, MAX_NAME);
        if (!name) throw new Error('Podaj nazwę profilu.');
        if (isNew) {
          create(name, draft.accent);
        } else {
          upsert({
            ...profile,
            name,
            accent: draft.accent,
            badgeText: badgeInput.value.trim() || initials(name),
            isKids: kidsBox.checked,
          });
        }
        toast(isNew ? 'Dodano profil' : 'Zapisano zmiany');
        render();
        setTimeout(() => {
          try {
            location.reload();
          } catch {}
        }, 350);
      } catch (error) {
        toast(error.message || 'Nie udało się zapisać', true);
      }
    });
    cancel.addEventListener('click', () => render());

    return form;
  }

  let editing = null;
  let adding = false;
  let toastText = '';
  let toastError = false;

  function toast(text, isError) {
    toastText = text;
    toastError = !!isError;
    render();
    setTimeout(() => {
      toastText = '';
      render();
    }, 2600);
  }

  function render() {
    if (!ui) return;
    const body = ui.body;
    body.textContent = '';

    // --- profile
    body.appendChild(el('div', 'pv-set-label', 'Profile'));
    for (const profile of profiles) {
      const isActive = profile.id === activeId();
      if (editing === profile.id) {
        body.appendChild(buildForm(profile));
        continue;
      }
      const row = el('div', 'pv-set-row' + (isActive ? ' is-active' : ''));
      const badge = el('div', 'pv-set-badge', profile.badgeText);
      badge.style.background = profile.accent;
      row.appendChild(badge);
      const name = el('div', 'pv-set-name', profile.name + (profile.isKids ? ' · dzieci' : ''));
      row.appendChild(name);

      const edit = el('button', 'pv-set-mini', 'Zmień');
      edit.type = 'button';
      edit.addEventListener('click', () => {
        adding = false;
        editing = profile.id;
        render();
      });
      row.appendChild(edit);

      if (!isActive) {
        const use = el('button', 'pv-set-mini primary', 'Użyj');
        use.type = 'button';
        use.addEventListener('click', () => switchTo(profile.id));
        row.appendChild(use);
      }

      if (profiles.length > 1) {
        const del = el('button', 'pv-set-mini danger', 'Usuń');
        del.type = 'button';
        del.addEventListener('click', () => {
          if (!window.confirm('Usunąć profil „' + profile.name + '” wraz z jego listą i postępem?')) return;
          try {
            remove(profile.id);
            toast('Usunięto profil');
            render();
            setTimeout(() => {
              try {
                location.reload();
              } catch {}
            }, 350);
          } catch (error) {
            toast(error.message || 'Nie udało się usunąć', true);
          }
        });
        row.appendChild(del);
      }
      body.appendChild(row);
    }

    if (adding) {
      body.appendChild(buildForm(null));
    } else {
      const add = el('button', 'pv-set-mini', 'Dodaj profil');
      add.type = 'button';
      add.disabled = profiles.length >= MAX_PROFILES;
      add.title = add.disabled ? 'Limit ' + MAX_PROFILES + ' profili' : '';
      add.addEventListener('click', () => {
        editing = null;
        adding = true;
        render();
      });
      body.appendChild(add);
    }

    // --- dane
    body.appendChild(el('div', 'pv-set-label', 'Dane i synchronizacja'));
    body.appendChild(el('div', 'pv-set-status', syncLine()));
    const dataActions = el('div', 'pv-set-actions');
    const syncNow = el('button', 'pv-set-mini', 'Synchronizuj teraz');
    syncNow.type = 'button';
    syncNow.addEventListener('click', () => {
      if (window.PVSync && window.PVSync.syncNow) {
        window.PVSync.syncNow();
        toast('Synchronizacja uruchomiona');
      } else {
        toast('Moduł synchronizacji nieaktywny', true);
      }
    });
    dataActions.appendChild(syncNow);

    const wipe = el('button', 'pv-set-mini danger', 'Wyczyść dane tego profilu');
    wipe.type = 'button';
    wipe.addEventListener('click', () => {
      const current = active();
      if (!window.confirm('Usunąć listę i postęp profilu „' + current.name + '” na tym urządzeniu?')) return;
      try {
        localStorage.removeItem(key('mylist'));
        localStorage.removeItem(key('progress'));
        localStorage.removeItem(key('removed'));
      } catch {}
      toast('Wyczyszczono dane profilu');
      setTimeout(() => {
        try {
          location.reload();
        } catch {}
      }, 350);
    });
    dataActions.appendChild(wipe);

    if (window.PVSync && window.PVSync.email) {
      const signOut = el('button', 'pv-set-mini', 'Wyloguj');
      signOut.type = 'button';
      signOut.addEventListener('click', () => {
        if (!window.confirm('Wylogować konto na tym urządzeniu? Listy i profile zostaną.')) return;
        window.PVSync.signOut();
        toast('Wylogowano');
      });
      dataActions.appendChild(signOut);
    }

    body.appendChild(dataActions);

    // --- info
    body.appendChild(el('div', 'pv-set-label', 'O aplikacji'));
    body.appendChild(el('div', 'pv-set-hint',
      'PureVideo WWW · profile trzymane lokalnie (localStorage) i synchronizowane przez Firebase REST. ' +
      'Kod: github.com/dovahkiinv/PureVideoWWW'));
    if (toastText) {
      const note = el('div', 'pv-set-hint', toastText);
      note.style.color = toastError ? '#ff8b8b' : '#5fd48a';
      note.style.marginTop = '8px';
      body.appendChild(note);
    }
  }

  function mountUI() {
    if (ui) return;
    const style = document.createElement('style');
    style.textContent = STYLE;
    document.head.appendChild(style);

    const fab = el('button', 'pv-set-fab');
    fab.type = 'button';
    fab.title = 'Ustawienia i profile';
    fab.setAttribute('aria-label', 'Ustawienia i profile');
    fab.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/>' +
      '<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 ' +
      '1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 ' +
      '1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 ' +
      '4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 ' +
      '1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 ' +
      '1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';
    fab.addEventListener('click', openPanel);

    const backdrop = el('div', 'pv-set-backdrop');
    backdrop.style.display = 'none';
    const modal = el('div', 'pv-set-modal');
    const head = el('div', 'pv-set-head');
    head.appendChild(el('h2', null, 'Ustawienia'));
    const close = el('button', 'pv-set-close', '×');
    close.type = 'button';
    close.addEventListener('click', closePanel);
    head.appendChild(close);
    const body = el('div', 'pv-set-body');
    modal.appendChild(head);
    modal.appendChild(body);
    backdrop.appendChild(modal);
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) closePanel();
    });

    document.body.appendChild(fab);
    document.body.appendChild(backdrop);
    ui = { fab, backdrop, body };
    placeFab();
    [250, 700, 1500, 3000].forEach((delay) => setTimeout(placeFab, delay));
    window.addEventListener('resize', placeFab);
    window.addEventListener('scroll', placeFab, { passive: true });
    window.addEventListener('load', () => {
      placeFab();
      watchSyncPill();
    });
    setTimeout(watchSyncPill, 600);
    try {
      new MutationObserver(() => placeFab()).observe(document.body, { childList: true, subtree: true });
    } catch {}
    render();
  }

  /** Ustawia zębatkę po lewej stronie przycisku synchronizacji. */
  function placeNow() {
    if (!ui) return;
    const fab = ui.fab;
    const sync = document.querySelector('.pv-sync-fab');
    if (sync) {
      const rect = sync.getBoundingClientRect();
      const width = fab.offsetWidth || 40;
      const height = fab.offsetHeight || 40;
      if (rect.width > 0 && rect.left - width - 10 > 8) {
        fab.style.left = Math.round(rect.left - width - 10) + 'px';
        fab.style.top = Math.round(rect.top + (rect.height - height) / 2) + 'px';
        fab.style.right = 'auto';
        return;
      }
    }
    fab.style.left = 'auto';
    fab.style.right = '20px';
    fab.style.top = '72px';
  }

  // sync.js przelicza swoją pozycję w tej samej klatce co mutacja DOM — dlatego
  // mierzymy drugi raz w requestAnimationFrame, żeby złapać już finalne miejsce.
  function placeFab() {
    placeNow();
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(placeNow);
  }

  function watchSyncPill() {
    const sync = document.querySelector('.pv-sync-fab');
    if (!sync || typeof ResizeObserver !== 'function') return;
    try {
      new ResizeObserver(() => placeNow()).observe(sync);
    } catch {}
  }

  function openPanel() {
    if (!ui) mountUI();
    editing = null;
    adding = false;
    render();
    ui.backdrop.style.display = 'flex';
  }

  function closePanel() {
    if (!ui) return;
    ui.backdrop.style.display = 'none';
    editing = null;
    adding = false;
  }

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closePanel();
  });

  /* ------------------------------------------------------ profil watcher */

  // Aplikacja sama przełącza profil (menu „Przełącz profil”) zapisując pv_profile_v1.
  // Łapiemy zmianę i przeładowujemy widok, żeby lista i postęp były właściwe.
  let lastActive = null;
  try {
    lastActive = localStorage.getItem(ACTIVE_KEY);
  } catch {}
  setInterval(() => {
    let current = null;
    try {
      current = localStorage.getItem(ACTIVE_KEY);
    } catch {}
    if (current && current !== lastActive) {
      lastActive = current;
      try {
        location.reload();
      } catch {}
    }
  }, 1000);

  window.__PVProfiles = {
    list: () => profiles,
    active,
    activeId,
    key,
    setActive,
    switchTo,
    upsert,
    create,
    remove,
    applyRemote,
    openSettings: openPanel,
    maxProfiles: MAX_PROFILES,
  };

  function boot() {
    if (document.body) mountUI();
    else document.addEventListener('DOMContentLoaded', mountUI, { once: true });
  }

  boot();
})();
