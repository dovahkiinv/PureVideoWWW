/*
 * PureVideo — konta i synchronizacja (Firebase REST, bez SDK i bez buildu).
 *
 * Logowanie: e-mail + hasło (identitytoolkit), odświeżanie tokenu przez
 * securetoken. Dane: Firestore REST w dokumencie users/{uid}/web/state.
 *
 * Konfiguracja jest publiczna (klucz API Firebase taki jest z założenia),
 * a dostęp chronią reguły Firestore:
 *
 *   match /users/{uid}/web/{docId} {
 *     allow read, write: if request.auth != null && request.auth.uid == uid;
 *   }
 */

import { mergeState, detectRemovals, sameState, emptyState } from './sync-core.js?v=475a7e5a8c';

const DEFAULT_CONFIG = {
  apiKey: 'AIzaSyCqlezx_NNWwdQWINHdSL6JnNfOS6kjwKw',
  authDomain: 'purevideo-sync.firebaseapp.com',
  projectId: 'purevideo-sync',
  messagingSenderId: '1041522404807',
  appId: '1:1041522404807:web:6a90592960bbe6497c7de2',
};

const CFG = Object.assign({}, DEFAULT_CONFIG, window.__PV_FIREBASE__ || {});
const AUTH_BASE = 'https://identitytoolkit.googleapis.com/v1';
const TOKEN_URL = 'https://securetoken.googleapis.com/v1/token';
const FS_BASE = `https://firestore.googleapis.com/v1/projects/${CFG.projectId}/databases/(default)/documents`;

const SESSION_KEY = 'pv_sync_session_v1';
/* Klucze awaryjne — gdy moduł profili (profiles.js) nie jest wczytany. */
const LEGACY_REMOVED_KEY = 'pv_sync_removed_v1';
const PROFILES_DIRTY_KEY = 'pv_profiles_dirty_v1';
const PROFILE_STAMP_PREFIX = 'pv_profile_at_';

function profileStore() {
  return window.__PVProfiles && typeof window.__PVProfiles.key === 'function' ? window.__PVProfiles : null;
}

const PUSH_DEBOUNCE_MS = 1200;
const PULL_INTERVAL_MS = 90_000;

const AUTH_ERRORS = {
  EMAIL_EXISTS: 'Konto z tym adresem już istnieje — zaloguj się.',
  EMAIL_NOT_FOUND: 'Nie ma konta z tym adresem e-mail.',
  INVALID_PASSWORD: 'Błędne hasło.',
  INVALID_LOGIN_CREDENTIALS: 'Błędny e-mail lub hasło.',
  INVALID_EMAIL: 'To nie wygląda na poprawny adres e-mail.',
  MISSING_PASSWORD: 'Podaj hasło.',
  WEAK_PASSWORD: 'Hasło musi mieć co najmniej 6 znaków.',
  TOO_MANY_ATTEMPTS_TRY_LATER: 'Za dużo prób — odczekaj chwilę i spróbuj ponownie.',
  OPERATION_NOT_ALLOWED: 'Logowanie e-mailem jest wyłączone w projekcie Firebase (Authentication → Sign-in method).',
  EMAIL_NOT_VERIFIED: 'Najpierw potwierdź adres e-mail.',
};

const state = {
  session: null,
  status: 'signed-out', // signed-out | syncing | synced | error | offline
  message: '',
  lastSyncAt: null,
  lastList: null,
  lastProgress: null,
  pushTimer: 0,
  pullTimer: 0,
  busy: false,
  lastError: '',
};

/* ------------------------------------------------------------------ storage */

function listKey() {
  const store = profileStore();
  return (store && store.key('mylist')) || 'pv_mylist_v1';
}

function progressKey() {
  const store = profileStore();
  return (store && store.key('progress')) || 'pv_progress_v1';
}

function removedKey() {
  const store = profileStore();
  return (store && store.key('removed')) || LEGACY_REMOVED_KEY;
}

function profileId() {
  const store = profileStore();
  return (store && store.activeId()) || 'main';
}


function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed == null ? fallback : parsed;
  } catch {
    return fallback;
  }
}

function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

function readLocalState() {
  const removed = readJSON(removedKey(), null);
  return {
    myList: readJSON(listKey(), []),
    progress: readJSON(progressKey(), []),
    removed: {
      myList: (removed && removed.myList) || {},
      progress: (removed && removed.progress) || {},
    },
  };
}

function writeLocalState(next) {
  writeJSON(listKey(), next.myList);
  writeJSON(progressKey(), next.progress);
  writeJSON(removedKey(), next.removed);
  state.lastList = next.myList;
  state.lastProgress = next.progress;
}

/* --------------------------------------------------------------------- auth */

function loadSession() {
  const session = readJSON(SESSION_KEY, null);
  if (!session || !session.refreshToken || !session.uid) return null;
  return session;
}

function saveSession(session) {
  state.session = session;
  if (session) writeJSON(SESSION_KEY, session);
  else {
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch {}
  }
}

function authMessage(payload, fallback) {
  const code = payload && payload.error && payload.error.message ? String(payload.error.message) : '';
  if (!code) return fallback;
  for (const [key, message] of Object.entries(AUTH_ERRORS)) {
    if (code.includes(key)) return message;
  }
  if (/API key not valid|API_KEY_INVALID/i.test(code)) {
    return 'Firebase odrzucił klucz API — sprawdź restrykcje klucza (Application restrictions) w Google Cloud.';
  }
  return fallback + ' (' + code + ')';
}

async function authRequest(path, body) {
  const response = await fetch(`${AUTH_BASE}/${path}?key=${encodeURIComponent(CFG.apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(authMessage(payload, 'Nie udało się zalogować.'));
  return payload;
}

async function refreshSession(session) {
  const response = await fetch(`${TOKEN_URL}?key=${encodeURIComponent(CFG.apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(session.refreshToken)}`,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.id_token) {
    const message = payload && payload.error && payload.error.message;
    const expired = message === 'TOKEN_EXPIRED' || message === 'INVALID_REFRESH_TOKEN' || message === 'USER_DISABLED';
    if (expired) saveSession(null);
    throw new Error(expired ? 'Sesja wygasła — zaloguj się ponownie.' : 'Nie udało się odświeżyć sesji.');
  }
  const next = {
    ...session,
    idToken: payload.id_token,
    refreshToken: payload.refresh_token || session.refreshToken,
    expiresAt: Date.now() + (Number(payload.expires_in) || 3600) * 1000,
  };
  saveSession(next);
  return next;
}

async function activeSession() {
  let session = state.session || loadSession();
  if (!session) return null;
  if (!session.expiresAt || session.expiresAt - Date.now() < 60_000) {
    session = await refreshSession(session);
  }
  state.session = session;
  return session;
}

async function signIn(email, password) {
  const payload = await authRequest('accounts:signInWithPassword', {
    email: String(email || '').trim(),
    password: String(password || ''),
    returnSecureToken: true,
  });
  const session = sessionFromPayload(payload);
  saveSession(session);
  return session;
}

async function signUp(email, password) {
  const payload = await authRequest('accounts:signUp', {
    email: String(email || '').trim(),
    password: String(password || ''),
    returnSecureToken: true,
  });
  const session = sessionFromPayload(payload);
  saveSession(session);
  return session;
}

async function sendPasswordReset(email) {
  await authRequest('accounts:sendOobCode', {
    requestType: 'PASSWORD_RESET',
    email: String(email || '').trim(),
  });
}

function sessionFromPayload(payload) {
  return {
    uid: payload.localId,
    email: payload.email,
    idToken: payload.idToken,
    refreshToken: payload.refreshToken,
    expiresAt: Date.now() + (Number(payload.expiresIn) || 3600) * 1000,
  };
}

/* ---------------------------------------------------------------- firestore */

function remoteDocId() {
  const id = profileId();
  return id === 'main' ? 'state' : `state_${id}`;
}

function remoteDocUrl(session) {
  return `${FS_BASE}/users/${session.uid}/web/${remoteDocId()}`;
}

function profilesUrl(session) {
  return `${FS_BASE}/users/${session.uid}/profiles`;
}

function fieldString(fields, name, fallback) {
  const value = fields && fields[name];
  if (!value || typeof value.stringValue !== 'string') return fallback;
  try {
    return JSON.parse(value.stringValue);
  } catch {
    return fallback;
  }
}

async function fetchRemote(session) {
  const response = await fetch(remoteDocUrl(session), {
    headers: { Authorization: `Bearer ${session.idToken}` },
  });
  if (response.status === 404) return emptyState();
  if (!response.ok) {
    if (response.status === 403) {
      throw new Error('Brak uprawnień do Firestore — dodaj regułę dla users/{uid}/web w konsoli Firebase.');
    }
    if (response.status === 401) throw new Error('Sesja wygasła — zaloguj się ponownie.');
    throw new Error(`Firestore: HTTP ${response.status}`);
  }
  const payload = await response.json().catch(() => ({}));
  const fields = payload.fields || {};
  const removed = fieldString(fields, 'removedJson', null) || {};
  return {
    myList: fieldString(fields, 'myListJson', []) || [],
    progress: fieldString(fields, 'progressJson', []) || [],
    removed: {
      myList: removed.myList || {},
      progress: removed.progress || {},
    },
  };
}

async function pushRemote(session, next) {
  const body = {
    fields: {
      myListJson: { stringValue: JSON.stringify(next.myList) },
      progressJson: { stringValue: JSON.stringify(next.progress) },
      removedJson: { stringValue: JSON.stringify(next.removed) },
      updatedAtMillis: { integerValue: String(Date.now()) },
      schemaVersion: { integerValue: '1' },
      client: { stringValue: 'web' },
    },
  };
  const response = await fetch(remoteDocUrl(session), {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${session.idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    if (response.status === 403) {
      throw new Error('Brak uprawnień do zapisu — sprawdź reguły Firestore dla users/{uid}/web.');
    }
    throw new Error(`Firestore: HTTP ${response.status}`);
  }
}

function profileStamp(id) {
  const value = readJSON(PROFILE_STAMP_PREFIX + id, 0);
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

async function pushProfiles(session, list) {
  const now = Date.now();
  for (let index = 0; index < list.length; index += 1) {
    const profile = list[index] || {};
    const id = String(profile.id || '').replace(/[^a-z0-9-]/gi, '').toLowerCase();
    if (!id) continue;
    const body = {
      fields: {
        name: { stringValue: String(profile.name || '') },
        accent: { stringValue: String(profile.accent || '') },
        badgeText: { stringValue: String(profile.badgeText || '') },
        isKids: { booleanValue: !!profile.isKids },
        order: { integerValue: String(index) },
        updatedAtMillis: { integerValue: String(now) },
        client: { stringValue: 'web' },
      },
    };
    const response = await fetch(`${profilesUrl(session)}/${id}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${session.idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      if (response.status === 403) {
        throw new Error('Brak uprawnień do profili — dodaj regułę users/{uid}/profiles w konsoli Firebase.');
      }
      throw new Error(`Firestore (profile): HTTP ${response.status}`);
    }
    writeJSON(PROFILE_STAMP_PREFIX + id, now);
  }
  writeJSON(PROFILES_DIRTY_KEY, false);
}

function fieldText(fields, name) {
  const value = fields && fields[name];
  return value && typeof value.stringValue === 'string' ? value.stringValue : '';
}

async function pullProfiles(session) {
  const response = await fetch(profilesUrl(session), {
    headers: { Authorization: `Bearer ${session.idToken}` },
  });
  if (!response.ok) return null;
  const payload = await response.json().catch(() => ({}));
  const documents = Array.isArray(payload.documents) ? payload.documents : [];
  return documents.map((doc) => {
    const fields = doc.fields || {};
    const id = String(doc.name || '').split('/').pop();
    const updatedAt = fields.updatedAtMillis && fields.updatedAtMillis.integerValue;
    return {
      id,
      name: fieldText(fields, 'name'),
      accent: fieldText(fields, 'accent'),
      badgeText: fieldText(fields, 'badgeText'),
      isKids: !!(fields.isKids && fields.isKids.booleanValue),
      updatedAtMillis: Number(updatedAt) || 0,
    };
  });
}

async function syncProfiles(session) {
  const store = profileStore();
  if (!store) return false;
  if (readJSON(PROFILES_DIRTY_KEY, false) === true) {
    await pushProfiles(session, store.list());
    return false;
  }
  const remote = await pullProfiles(session);
  if (remote && remote.length && store.applyRemote(remote)) {
    return true;
  }
  return false;
}

/* ------------------------------------------------------------------- sync IO */

function setStatus(status, message) {
  state.status = status;
  state.message = message || '';
  render();
}

function isVideoPlaying() {
  const video = document.querySelector('video');
  return !!video && !video.paused && !video.ended;
}

function applyIfChanged(merged, local) {
  if (!sameState(merged, local)) {
    writeLocalState(merged);
    if (!isVideoPlaying()) {
      location.reload();
      return true;
    }
  }
  return false;
}

async function syncNow(options = {}) {
  if (state.busy) return;
  const session = await activeSession().catch(() => null);
  if (!session) {
    setStatus('signed-out', 'Nie zalogowano — lista działa lokalnie');
    return;
  }
  state.busy = true;
  setStatus('syncing', 'Synchronizowanie…');
  try {
    const local = readLocalState();
    const remote = await fetchRemote(session);
    const { state: merged } = mergeState(local, remote);
    await pushRemote(session, merged);
    let profilesChanged = false;
    try {
      profilesChanged = await syncProfiles(session);
    } catch {}
    state.lastSyncAt = Date.now();
    const reloaded = applyIfChanged(merged, local);
    if (!reloaded) {
      writeLocalState(merged);
      setStatus('synced', 'Zsynchronizowano');
      if (profilesChanged) location.reload();
    }
  } catch (error) {
    const message = error && error.message ? error.message : 'Nie udało się zsynchronizować.';
    if (/Sesja wygasła|403|uprawnień/.test(message) === false && /Failed to fetch|NetworkError/i.test(message)) {
      setStatus('offline', 'Brak połączenia — zmiany zapisane lokalnie');
    } else {
      setStatus('error', message);
    }
  } finally {
    state.busy = false;
    render();
  }
}

function schedulePush() {
  if (!state.session) return;
  clearTimeout(state.pushTimer);
  state.pushTimer = setTimeout(() => {
    void syncNow();
  }, PUSH_DEBOUNCE_MS);
}

function setRemoval(kind, removals) {
  if (!removals || !Object.keys(removals).length) return;
  const removed = readJSON(removedKey(), { myList: {}, progress: {} });
  removed.myList = removed.myList || {};
  removed.progress = removed.progress || {};
  Object.assign(removed[kind], removals);
  writeJSON(removedKey(), removed);
}

/* ------------------------------------------------------------------ hooks */

function onMyListChange(nextList) {
  const previous = Array.isArray(state.lastList) ? state.lastList : readJSON(listKey(), []);
  setRemoval('myList', detectRemovals(previous, nextList));
  state.lastList = Array.isArray(nextList) ? nextList : [];
  schedulePush();
}

function onProgressChange(nextProgress) {
  const previous = Array.isArray(state.lastProgress) ? state.lastProgress : readJSON(progressKey(), []);
  setRemoval('progress', detectRemovals(previous, nextProgress));
  state.lastProgress = Array.isArray(nextProgress) ? nextProgress : [];
  schedulePush();
}

/* --------------------------------------------------------------------- UI */

const STYLE = `
.pv-sync-fab{position:fixed;right:20px;top:72px;z-index:70;display:inline-flex;align-items:center;gap:8px;
  height:36px;padding:0 13px;border-radius:999px;border:1px solid rgba(255,255,255,.14);background:rgba(18,18,18,.82);
  color:#f7f7f7;font:600 12px/1 "Plus Jakarta Sans",system-ui,sans-serif;backdrop-filter:blur(12px);cursor:pointer;
  box-shadow:0 10px 30px rgba(0,0,0,.45);transition:border-color .2s,transform .2s}
@media (max-width:767px){.pv-sync-fab{top:66px;right:12px;height:34px;padding:0 11px;font-size:11px}}
.pv-sync-fab:hover{border-color:rgba(255,255,255,.35);transform:translateY(-1px)}
.pv-sync-fab .pv-dot{width:7px;height:7px;border-radius:999px;background:#8a8a8a}
.pv-sync-fab[data-state=synced] .pv-dot{background:#2ecc71}
.pv-sync-fab[data-state=syncing] .pv-dot{background:#f5b301}
.pv-sync-fab[data-state=error] .pv-dot{background:#e50914}
.pv-sync-panel{position:fixed;inset:0;z-index:80;display:none;align-items:center;justify-content:center;padding:16px;
  background:rgba(0,0,0,.78);backdrop-filter:blur(6px)}
.pv-sync-panel.open{display:flex}
.pv-sync-card{width:100%;max-width:400px;border-radius:16px;border:1px solid rgba(255,255,255,.12);
  background:#181818;color:#f7f7f7;box-shadow:0 30px 90px rgba(0,0,0,.8);overflow:hidden;
  font:400 13px/1.5 "Plus Jakarta Sans",system-ui,sans-serif}
.pv-sync-head{display:flex;align-items:center;justify-content:space-between;padding:16px 18px;border-bottom:1px solid rgba(255,255,255,.08)}
.pv-sync-head h2{margin:0;font:800 15px/1.2 Outfit,system-ui,sans-serif;letter-spacing:.01em}
.pv-sync-close{background:none;border:0;color:#a8a8a8;font-size:20px;line-height:1;cursor:pointer}
.pv-sync-body{padding:16px 18px 6px;display:grid;gap:10px}
.pv-sync-body label{display:grid;gap:5px;font-size:12px;color:#a8a8a8}
.pv-sync-body input{height:38px;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:#101013;
  color:#f7f7f7;padding:0 12px;font:inherit;outline:none}
.pv-sync-body input:focus{border-color:rgba(229,9,20,.7)}
.pv-sync-btn{height:38px;border-radius:10px;border:0;background:#e50914;color:#fff;font:700 13px/1 inherit;cursor:pointer}
.pv-sync-btn.secondary{background:rgba(255,255,255,.1);color:#f7f7f7}
.pv-sync-btn:disabled{opacity:.55;cursor:default}
.pv-sync-row{display:flex;gap:8px}
.pv-sync-row .pv-sync-btn{flex:1}
.pv-sync-status{margin:10px 0 0;padding:10px 12px;border-radius:10px;background:rgba(255,255,255,.05);
  color:#c9c9c9;font-size:12px;line-height:1.45;word-break:break-word}
.pv-sync-status.error{background:rgba(229,9,20,.14);color:#ffb4b4}
.pv-sync-status.ok{background:rgba(46,204,113,.14);color:#b6f0cd}
.pv-sync-foot{padding:12px 18px 16px;color:#7a7a7a;font-size:11px;line-height:1.5}
.pv-sync-who{color:#f7f7f7;font-weight:600}
`;

const ICON_CLOUD = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 19a4.5 4.5 0 0 0 .5-8.97A6 6 0 0 0 6.1 9.6 4 4 0 0 0 6.5 19z"/></svg>`;

let ui = null;

/**
 * Znajduje przycisk "Aplikacja Android / TV" w nagłówku.
 * React renderuje się po starcie modułu, a markup może się zmieniać przy scrollu,
 * więc szukamy po tekście i wybieramy najmniejszy klikalny element.
 */
function findHeaderAnchor() {
  const nodes = document.querySelectorAll('button, a, [role="button"], div, span');
  const matches = [];
  for (const node of nodes) {
    const text = (node.textContent || '').replace(/\s+/g, ' ').trim();
    if (!/aplikacja/i.test(text) || !/android/i.test(text)) continue;
    if (text.length > 40) continue;
    const rect = node.getBoundingClientRect();
    if (rect.width < 60 || rect.height < 16 || rect.height > 64) continue;
    matches.push({ node, area: rect.width * rect.height });
  }
  if (!matches.length) return null;
  const clickable = matches.filter(({ node }) => {
    const tag = node.tagName;
    return tag === 'BUTTON' || tag === 'A' || node.getAttribute('role') === 'button';
  });
  const pool = clickable.length ? clickable : matches;
  pool.sort((a, b) => a.area - b.area);
  return pool[0].node;
}

/** Ustawia przycisk tuż po lewej stronie "Aplikacja Android / TV", a gdy go nie ma — w prawy górny róg. */
function placeFab() {
  if (!ui) return;
  const fab = ui.fab;
  const anchorNode = findHeaderAnchor();
  const rect = anchorNode ? anchorNode.getBoundingClientRect() : null;
  const fabWidth = fab.offsetWidth || 132;
  const fabHeight = fab.offsetHeight || 34;
  if (rect && rect.width > 0 && rect.left - fabWidth - 12 > 8) {
    fab.style.left = Math.round(rect.left - fabWidth - 12) + 'px';
    fab.style.top = Math.round(rect.top + (rect.height - fabHeight) / 2) + 'px';
    fab.style.right = 'auto';
  } else {
    fab.style.left = 'auto';
    fab.style.right = '20px';
    fab.style.top = '72px';
  }
}


function mountUI() {
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.appendChild(style);

  const fab = document.createElement('button');
  fab.type = 'button';
  fab.className = 'pv-sync-fab';
  fab.innerHTML = `${ICON_CLOUD}<span class="pv-dot"></span><span class="pv-sync-label">Synchronizacja</span>`;
  fab.addEventListener('click', () => openPanel());

  const panel = document.createElement('div');
  panel.className = 'pv-sync-panel';
  panel.addEventListener('click', (event) => {
    if (event.target === panel) closePanel();
  });

  document.body.appendChild(fab);
  document.body.appendChild(panel);
  ui = { fab, panel };
  placeFab();
  // React montuje nagłówek po starcie modułu — próbujemy kilka razy
  [250, 700, 1500, 3000].forEach((delay) => setTimeout(placeFab, delay));
  window.addEventListener('load', placeFab);
  let scheduled = 0;
  const schedule = () => {
    if (scheduled) return;
    scheduled = requestAnimationFrame(() => {
      scheduled = 0;
      placeFab();
    });
  };
  window.addEventListener('resize', schedule);
  window.addEventListener('scroll', schedule, { passive: true });
  // nagłówek Reacta przerysowuje się przy scrollu — pilnujemy, żeby nie zgubić pozycji
  try {
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  } catch {}
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && panel.classList.contains('open')) closePanel();
  });
  render();
}

function openPanel() {
  render();
  ui.panel.classList.add('open');
}

function closePanel() {
  ui.panel.classList.remove('open');
}

function statusLabel() {
  if (state.status === 'syncing') return 'Synchronizowanie…';
  if (state.status === 'synced') {
    const at = state.lastSyncAt ? new Date(state.lastSyncAt) : null;
    const hhmm = at ? at.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' }) : '';
    return hhmm ? `Zsynchronizowano ${hhmm}` : 'Zsynchronizowano';
  }
  if (state.status === 'error') return 'Błąd synchronizacji';
  if (state.status === 'offline') return 'Offline';
  return 'Synchronizacja';
}

function render() {
  if (!ui) return;
  const signedIn = !!state.session;
  ui.fab.dataset.state = state.status;
  const label = ui.fab.querySelector('.pv-sync-label');
  if (label) label.textContent = signedIn ? statusLabel() : 'Zaloguj / sync';

  const errorBox = state.status === 'error' && state.message
    ? `<div class="pv-sync-status error">${escapeHtml(state.message)}</div>`
    : state.message
      ? `<div class="pv-sync-status">${escapeHtml(state.message)}</div>`
      : '';

  ui.panel.innerHTML = `
    <div class="pv-sync-card" role="dialog" aria-modal="true" aria-label="Konto i synchronizacja">
      <div class="pv-sync-head">
        <h2>Konto i synchronizacja</h2>
        <button class="pv-sync-close" type="button" aria-label="Zamknij">×</button>
      </div>
      ${signedIn ? signedInView() : signedOutView()}
      <div class="pv-sync-foot">
        Lista i postęp oglądania zostają w przeglądarce; konto tylko je kopiuje między urządzeniami.
        ${errorBox}
      </div>
    </div>`;

  ui.panel.querySelector('.pv-sync-close').addEventListener('click', closePanel);

  if (signedIn) {
    ui.panel.querySelector('[data-action="sync"]').addEventListener('click', () => void syncNow());
    ui.panel.querySelector('[data-action="signout"]').addEventListener('click', () => {
      saveSession(null);
      state.status = 'signed-out';
      state.message = 'Wylogowano — lista nadal działa lokalnie.';
      render();
    });
  } else {
    const email = ui.panel.querySelector('#pv-sync-email');
    const password = ui.panel.querySelector('#pv-sync-password');
    const buttons = [...ui.panel.querySelectorAll('button[data-action]')];

    const run = async (action) => {
      const address = (email && email.value || '').trim();
      const secret = password && password.value || '';
      if (!address) {
        state.status = 'error';
        state.message = 'Podaj adres e-mail.';
        render();
        return;
      }
      buttons.forEach((b) => (b.disabled = true));
      state.status = 'syncing';
      state.message = action === 'signup' ? 'Tworzę konto…' : action === 'reset' ? 'Wysyłam e-mail…' : 'Logowanie…';
      render();
      try {
        if (action === 'reset') {
          await sendPasswordReset(address);
          state.status = 'signed-out';
          state.message = 'Wysłano link do resetu hasła na ' + address + '.';
          render();
          return;
        }
        if (action === 'signup') await signUp(address, secret);
        else await signIn(address, secret);
        state.status = 'syncing';
        state.message = 'Pobieram dane z chmury…';
        render();
        const session = await activeSession();
        const local = readLocalState();
        const remote = await fetchRemote(session);
        const { state: merged } = mergeState(local, remote);
        await pushRemote(session, merged);
        state.lastSyncAt = Date.now();
        writeLocalState(merged);
        state.status = 'synced';
        state.message = sameState(merged, local)
          ? 'Zalogowano. Lista jest już aktualna.'
          : 'Zalogowano. Wciągnięto dane z chmury — odświeżam stronę…';
        render();
        if (!sameState(merged, local) && !isVideoPlaying()) {
          setTimeout(() => location.reload(), 500);
        }
      } catch (error) {
        state.status = 'error';
        state.message = (error && error.message) || 'Coś poszło nie tak.';
        render();
      } finally {
        buttons.forEach((b) => (b.disabled = false));
      }
    };

    ui.panel.querySelectorAll('button[data-action]').forEach((button) => {
      button.addEventListener('click', () => void run(button.dataset.action));
    });
    const form = ui.panel.querySelector('form');
    if (form) {
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        void run('signin');
      });
    }
  }
}

function signedOutView() {
  return `
    <form class="pv-sync-body" autocomplete="on">
      <label>E-mail
        <input id="pv-sync-email" name="email" type="email" autocomplete="username" placeholder="ty@example.com" />
      </label>
      <label>Hasło (min. 6 znaków)
        <input id="pv-sync-password" name="password" type="password" autocomplete="current-password" placeholder="••••••••" />
      </label>
      <button class="pv-sync-btn" type="submit" data-action="signin">Zaloguj</button>
      <div class="pv-sync-row">
        <button class="pv-sync-btn secondary" type="button" data-action="signup">Załóż konto</button>
        <button class="pv-sync-btn secondary" type="button" data-action="reset">Reset hasła</button>
      </div>
    </form>`;
}

function signedInView() {
  const email = state.session && state.session.email ? state.session.email : '';
  const at = state.lastSyncAt ? new Date(state.lastSyncAt).toLocaleString('pl-PL') : 'jeszcze nie w tej sesji';
  return `
    <div class="pv-sync-body">
      <div>Zalogowano jako <span class="pv-sync-who">${escapeHtml(email)}</span></div>
      <div style="color:#a8a8a8">Ostatnia synchronizacja: ${escapeHtml(at)}</div>
      <button class="pv-sync-btn" type="button" data-action="sync">Synchronizuj teraz</button>
      <button class="pv-sync-btn secondary" type="button" data-action="signout">Wyloguj</button>
    </div>`;
}

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ------------------------------------------------------------------- boot */

function boot() {
  state.lastList = readJSON(listKey(), []);
  state.lastProgress = readJSON(progressKey(), []);
  state.session = loadSession();

  if (document.body) mountUI();
  else document.addEventListener('DOMContentLoaded', mountUI, { once: true });

  if (!state.session) {
    setStatus('signed-out', '');
    return;
  }

  setStatus('syncing', 'Synchronizowanie…');
  void syncNow();
  setInterval(() => {
    if (document.visibilityState === 'visible' && state.session) void syncNow();
  }, PULL_INTERVAL_MS);
  window.addEventListener('focus', () => {
    if (state.session) void syncNow();
  });
}

window.PVSync = {
  onMyListChange,
  onProgressChange,
  onProfilesChange(nextProfiles) {
    writeJSON(PROFILES_DIRTY_KEY, true);
    if (Array.isArray(nextProfiles)) {
      const now = Date.now();
      for (const profile of nextProfiles) {
        if (profile && profile.id) writeJSON(PROFILE_STAMP_PREFIX + profile.id, now);
      }
    }
    schedulePush();
  },
  signOut() {
    saveSession(null);
    state.status = 'signed-out';
    state.message = 'Wylogowano — dane zostają na urządzeniu.';
    render();
  },
  syncNow,
  open: () => {
    if (!ui) mountUI();
    openPanel();
  },
  get status() {
    return { ...state, session: undefined };
  },
  get email() {
    return state.session ? state.session.email || '' : '';
  },
};

boot();
