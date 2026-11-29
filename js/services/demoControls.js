/*
 * Demo shortcuts for the pitch and the recording (desktop keyboard):
 *   Shift + Alt + R  – every room Reserved (demo bookings, 2 h). Overrides free and ghosted rooms, and
 *                      puts the board on hold so it can't ghost a room before you want it to.
 *   Shift + Alt + G  – ghost Study Room 1 now ("nobody showed up"), as if the board reported it empty.
 *   Shift + Alt + C  – clear the demo bookings and lift the hold (back to normal).
 * The same actions are available in the browser console as window.uniDemo.reserveAll() / .ghost() / .clear().
 * Demo bookings belong to the demo "other student", never to a real person, and sync to the database.
 */
import { showToast } from '../components/toast.js';
import { getRoom } from '../data/campus.js';
import { now } from './clock.js';
import { notifyLive } from './live.js';
import { DEMO_HOLD_KEY, clearDemoBookings, fillAllRoomsForDemo, releaseBySensor } from './reservations.js';
import { remove, save } from './storage.js';

const DEMO_ROOM = 'Z.0.01';

function reserveAll() {
  save(DEMO_HOLD_KEY, true);
  const filled = fillAllRoomsForDemo(now());
  notifyLive();
  showToast(`Demo: all rooms reserved (${filled} demo booking${filled === 1 ? '' : 's'}).`, 'info');
}

function ghost(roomId = DEMO_ROOM) {
  const done = releaseBySensor(roomId, now(), { force: true });
  notifyLive();
  if (!done) showToast(`Demo: ${getRoom(roomId)?.label ?? roomId} has no running booking to ghost.`, 'error');
}

function clear() {
  remove(DEMO_HOLD_KEY);
  const cleared = clearDemoBookings(now());
  notifyLive();
  showToast(`Demo: ${cleared} demo booking${cleared === 1 ? '' : 's'} cleared.`, 'info');
}

export function initDemoControls() {
  window.uniDemo = { reserveAll, ghost, clear };
  window.addEventListener('keydown', (event) => {
    if (!event.shiftKey || !event.altKey || event.ctrlKey || event.metaKey) return;
    const action = { KeyR: reserveAll, KeyG: ghost, KeyC: clear }[event.code];
    if (!action) return;
    event.preventDefault();
    action();
  });
}
