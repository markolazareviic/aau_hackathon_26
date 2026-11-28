const PREFIX = 'campusRooms.';
const saveListeners = new Set();

export function fullKey(key) {
  return PREFIX + key;
}

export function load(key, fallback = null) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/** `silent`: don't notify save listeners (used when the value came from the cloud). */
export function save(key, value, { silent = false } = {}) {
  if (value === null || value === undefined) localStorage.removeItem(PREFIX + key);
  else localStorage.setItem(PREFIX + key, JSON.stringify(value));
  if (!silent) for (const listener of saveListeners) listener(key, value ?? null);
}

export function remove(key) {
  localStorage.removeItem(PREFIX + key);
  for (const listener of saveListeners) listener(key, null);
}

/** Called with (key, value) after every local save/remove; value is null when removed. */
export function onSave(listener) {
  saveListeners.add(listener);
  return () => saveListeners.delete(listener);
}

export function isStorageKey(fullKey, key) {
  return fullKey === null || fullKey === PREFIX + key;
}
