/*
 * Czysta logika scalania stanu dla synchronizacji PureVideo.
 * Brak zależności od DOM/networku — testowalna w Node.
 *
 * Stan:
 *   myList:   [{ id, title, ..., syncAt? }]
 *   progress: [{ item: { id, ... }, progressSeconds, durationSeconds, updatedAt }]
 *   removed:  { myList: { [id]: ts }, progress: { [id]: ts } }
 */

export const SCHEMA_VERSION = 1;
export const TOMBSTONE_TTL_MS = 90 * 24 * 60 * 60 * 1000;

export function emptyState() {
  return { myList: [], progress: [], removed: { myList: {}, progress: {} } };
}

const itemId = (entry) => {
  if (!entry || typeof entry !== 'object') return null;
  const id = entry.id != null ? entry.id : entry.item && entry.item.id;
  return id == null ? null : String(id);
};

const listTime = (entry) => {
  const t = Number(entry && (entry.syncAt || entry.updatedAt));
  return Number.isFinite(t) ? t : 0;
};

const progressTime = (entry) => {
  const t = Number(entry && entry.updatedAt);
  return Number.isFinite(t) ? t : 0;
};

function mergeTombstones(a, b) {
  const out = {};
  for (const src of [a || {}, b || {}]) {
    for (const [id, ts] of Object.entries(src)) {
      const v = Number(ts) || 0;
      if (!(id in out) || v > out[id]) out[id] = v;
    }
  }
  return out;
}

function mergeByKey(local, remote, timeOf) {
  const out = new Map();
  for (const entry of [...(remote || []), ...(local || [])]) {
    const id = itemId(entry);
    if (!id) continue;
    const prev = out.get(id);
    if (!prev || timeOf(entry) >= timeOf(prev)) out.set(id, entry);
  }
  return out;
}

function pruneTombstones(map, now) {
  const out = {};
  for (const [id, ts] of Object.entries(map || {})) {
    if (now - Number(ts) < TOMBSTONE_TTL_MS) out[id] = Number(ts);
  }
  return out;
}

/**
 * Scala dwa stany (lokalny + zdalny). Wygrywa nowszy wpis, usunięcia mają
 * pierwszeństwo tylko wtedy, gdy są nowsze niż wpis. Zwraca nowy stan +
 * informację, czy wynik różni się od lokalnego.
 */
export function mergeState(localState, remoteState, now = Date.now()) {
  const local = { ...emptyState(), ...(localState || {}) };
  const remote = { ...emptyState(), ...(remoteState || {}) };

  const removed = mergeTombstones(local.removed && local.removed.myList, remote.removed && remote.removed.myList);
  const removedProgress = mergeTombstones(
    local.removed && local.removed.progress,
    remote.removed && remote.removed.progress,
  );

  const listItems = mergeByKey(local.myList, remote.myList, listTime);
  const progressItems = mergeByKey(local.progress, remote.progress, progressTime);

  const myList = [];
  for (const [id, entry] of listItems) {
    const removedAt = removed[id];
    if (removedAt != null && removedAt >= listTime(entry)) continue;
    myList.push(entry);
  }

  const progress = [];
  for (const [id, entry] of progressItems) {
    const removedAt = removedProgress[id];
    if (removedAt != null && removedAt >= progressTime(entry)) continue;
    progress.push(entry);
  }

  progress.sort((a, b) => progressTime(b) - progressTime(a));

  const merged = {
    myList,
    progress,
    removed: {
      myList: pruneTombstones(removed, now),
      progress: pruneTombstones(removedProgress, now),
    },
  };

  return { state: merged, changed: !sameState(merged, local) };
}

export function sameState(a, b) {
  if (!a || !b) return a === b;
  return (
    canonical(a.myList) === canonical(b.myList) &&
    canonical(a.progress) === canonical(b.progress)
  );
}

function canonical(list) {
  return JSON.stringify(
    (list || [])
      .map((entry) => [itemId(entry), JSON.stringify(entry)])
      .sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0)),
  );
}

/**
 * Porównuje poprzednią i bieżącą listę, zwraca nowe tombstone'y dla usuniętych.
 */
export function detectRemovals(previousItems, nextItems, now = Date.now()) {
  const nextIds = new Set((nextItems || []).map(itemId).filter(Boolean));
  const out = {};
  for (const entry of previousItems || []) {
    const id = itemId(entry);
    if (id && !nextIds.has(id)) out[id] = now;
  }
  return out;
}
