import { ALL_ROOMS } from '../data/campus.js';
import { getCheckInDeadline } from './bookingRules.js';
import { now } from './clock.js';
import { expireNoShows } from './reservations.js';
import { getPresenceOverrides } from './sensors.js';
import { atTime } from '../utils/time.js';

/*
 * Room status at a given moment:
 *  free     – no reservation right now
 *  booked   – reservation running, waiting for check-in (still within grace period)
 *  ghosted  – reservation was auto-cancelled (no-show); room is actually free to use
 * There is no separate "occupied" status: a checked-in reservation stays "booked" (shown as
 * "Reserved") with checkedIn: true. A ghosted room where the sensor detects someone is also
 * "booked" with walkIn: true – whoever walks in first has it; no booking is created.
 */
function computeStatus(reservations, at, presence) {
  const t = at.getTime();
  const endOfDay = atTime(at, 23, 59).getTime();

  const running = reservations.filter(
    (r) => r.status !== 'cancelled' && Date.parse(r.start) <= t && t < Date.parse(r.end),
  );
  const next =
    reservations
      .filter((r) => r.status === 'active' && Date.parse(r.start) > t && Date.parse(r.start) <= endOfDay)
      .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))[0] ?? null;

  const active = running.find((r) => r.status === 'active');
  if (active) {
    if (active.checkedInAt) return { status: 'booked', reservation: active, checkedIn: true, next };
    return { status: 'booked', reservation: active, checkInDeadline: getCheckInDeadline(active), next };
  }

  const noShow = running.find((r) => r.status === 'no-show');
  if (noShow) {
    if (presence?.present) return { status: 'booked', reservation: noShow, walkIn: true, next };
    return { status: 'ghosted', reservation: noShow, next };
  }

  return { status: 'free', reservation: null, next };
}

export function buildStatusIndex(at = now()) {
  const byRoom = new Map();
  for (const reservation of expireNoShows(at)) {
    if (!byRoom.has(reservation.roomId)) byRoom.set(reservation.roomId, []);
    byRoom.get(reservation.roomId).push(reservation);
  }

  const presence = getPresenceOverrides();
  const index = new Map();
  for (const room of ALL_ROOMS) {
    index.set(room.id, computeStatus(byRoom.get(room.id) ?? [], at, presence[room.id]));
  }
  return index;
}

export function countStatuses(rooms, statusIndex) {
  const counts = { free: 0, booked: 0, ghosted: 0 };
  for (const room of rooms) counts[statusIndex.get(room.id).status]++;
  return counts;
}
