/*
 * Room sensors (presence + CO₂).
 * Production: radar + CO₂ sensor reported by the board. Here: a manual override per room
 * (set from the door screen / board) or, without override, values derived from the schedule.
 */
import { load, remove, save } from './storage.js';

const KEY = 'presence';
const AIR = [
  { max: 800, label: 'Air good' },
  { max: 1200, label: 'Air OK' },
  { max: Infinity, label: 'Air poor – open a window' },
];

function hash(text) {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) >>> 0;
  return h;
}

/** { [roomId]: { present: boolean, since: ISO } } */
export function getPresenceOverrides() {
  return load(KEY, {});
}

export function setPresence(roomId, present, at) {
  const all = getPresenceOverrides();
  if (all[roomId]?.present === present) return;
  all[roomId] = { present, since: at.toISOString() };
  save(KEY, all);
}

export function clearPresence(roomId) {
  const all = getPresenceOverrides();
  delete all[roomId];
  if (Object.keys(all).length) save(KEY, all);
  else remove(KEY);
}

export function airLabel(co2) {
  return AIR.find((level) => co2 <= level.max).label;
}

/** @returns {{ present: boolean, since: Date|null, co2: number, source: 'board' | 'schedule' }} */
export function readSensors(room, info, at) {
  const override = getPresenceOverrides()[room.id];
  let present = false;
  let since = null;

  if (override) {
    present = override.present;
    since = new Date(override.since);
  } else if (info.status === 'occupied') {
    present = true;
    since = new Date(info.reservation.checkedInAt);
  } else if (info.reservation) {
    since = new Date(info.reservation.start);
  }

  const minutes = since ? Math.max(0, (at - since) / 60_000) : 0;
  const baseline = 420 + (hash(room.id) % 60);
  const co2 = Math.round(present ? baseline + Math.min(700, minutes * 35) : baseline);

  return { present, since, co2, source: override ? 'board' : 'schedule' };
}
