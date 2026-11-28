/*
 * Single source of "now" for the whole app.
 * The demo clock can run faster (e.g. ×60: 15 minutes pass in 15 seconds) or jump ahead.
 * State lives in localStorage so the door screen and the app (other tabs) share the same time.
 */
import { isStorageKey, load, remove, save } from './storage.js';

const KEY = 'demoClock';
let cache;

function state() {
  if (cache === undefined) cache = load(KEY, null);
  return cache;
}

window.addEventListener('storage', (event) => {
  if (isStorageKey(event.key, KEY)) cache = undefined;
});

export function now() {
  const s = state();
  if (!s) return new Date();
  return new Date(s.anchorSim + (Date.now() - s.anchorReal) * s.speed);
}

function set(next) {
  cache = next;
  save(KEY, next);
}

export function isDemoClock() {
  return state() !== null;
}

export function getClockSpeed() {
  return state()?.speed ?? 1;
}

export function setClockSpeed(speed) {
  set({ speed, anchorReal: Date.now(), anchorSim: now().getTime() });
}

export function jumpMinutes(minutes) {
  set({ speed: getClockSpeed(), anchorReal: Date.now(), anchorSim: now().getTime() + minutes * 60_000 });
}

export function resetClock() {
  cache = null;
  remove(KEY);
}
