/*
 * Live refresh: views subscribe and re-render every second, and whenever another tab
 * (e.g. the door screen) changes shared data. Views use setHTML() so unchanged parts are not touched.
 */
const listeners = new Set();
const TICK_MS = 1000;

export function onLiveUpdate(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function notifyLive() {
  for (const listener of [...listeners]) listener();
}

window.addEventListener('storage', notifyLive);
setInterval(notifyLive, TICK_MS);
