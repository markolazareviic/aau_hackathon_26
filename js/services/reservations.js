import { BOOKING_RULES } from '../config.js';
import { ALL_ROOMS, getRoom } from '../data/campus.js';
import { createSeedReservations } from '../data/seedReservations.js';
import {
  canCancel,
  canCheckIn,
  freeUntil,
  getCheckInDeadline,
  getCheckInOpensAt,
  overlaps,
  validateBooking,
} from './bookingRules.js';
import { now } from './clock.js';
import { getPresenceOverrides } from './sensors.js';
import { getCurrentUser } from './session.js';
import { load, save } from './storage.js';
import { addMinutes, atTime, ceilToMinutes, dateKey, floorToMinutes, formatTime, isSameDay } from '../utils/time.js';

/*
 * Reservation shape:
 * { id, roomId, userId, title, start, end, status: 'active' | 'cancelled' | 'no-show',
 *   checkedInAt, checkInSource?: 'manual' | 'door' | 'sensor', releasedAt?, cancelledAt?,
 *   createdAt, source: 'seed' | 'user' | 'demo' }
 * 'seed' = sample bookings, 'demo' = the door-screen no-show demo. Neither belongs to a real person.
 */
const RESERVATIONS_KEY = 'reservations';
const SEED_DAY_KEY = 'seedDay';
const MIN_QUICK_BOOK_MINUTES = 15;
export const DEMO_OTHER_USER_ID = 'other-student';
// While set, the live board can't ghost rooms (demo shortcuts, see services/demoControls.js).
export const DEMO_HOLD_KEY = 'demoHold';

// Bookings for rooms that were removed from the campus model are dropped.
function readAll() {
  return load(RESERVATIONS_KEY, []).filter((r) => getRoom(r.roomId));
}

function writeAll(list) {
  save(RESERVATIONS_KEY, list);
}

function newId() {
  return crypto.randomUUID?.() ?? `res-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

// Demo data is regenerated once per day; reservations made by users are kept and win over seed data.
function ensureSeeded(at) {
  const today = dateKey(at);
  if (load(SEED_DAY_KEY) === today) return;

  const userReservations = readAll().filter((r) => r.source !== 'seed');
  const seed = createSeedReservations(ALL_ROOMS, at).filter(
    (s) =>
      !userReservations.some(
        (u) => u.roomId === s.roomId && u.status === 'active' &&
          overlaps(new Date(s.start), new Date(s.end), new Date(u.start), new Date(u.end)),
      ),
  );
  writeAll([...userReservations, ...seed]);
  save(SEED_DAY_KEY, today);
}

export function getReservations(at = now()) {
  ensureSeeded(at);
  return readAll();
}

// Presence detected by the room sensor during the check-in window counts as a check-in.
function applyPresence(reservation, presence, deadline, at) {
  if (!presence?.present) return false;
  const checkInAt = new Date(Math.max(Date.parse(presence.since), +getCheckInOpensAt(reservation)));
  if (checkInAt >= deadline || checkInAt > at) return false;
  reservation.checkedInAt = checkInAt.toISOString();
  reservation.checkInSource = 'sensor';
  return true;
}

/*
 * Bookings are NOT released on a timer: a reserved room stays reserved. Only the room's board decides
 * that nobody is there (releaseBySensor below). This only records sensor presence as a check-in.
 */
export function expireNoShows(at = now()) {
  const list = getReservations(at);
  const presence = getPresenceOverrides();
  let changed = false;

  for (const reservation of list) {
    if (reservation.status !== 'active' || reservation.checkedInAt) continue;
    if (getRoom(reservation.roomId)?.bookable === false) continue;

    const deadline = getCheckInDeadline(reservation);
    if (applyPresence(reservation, presence[reservation.roomId], deadline, at)) changed = true;
  }

  if (changed) writeAll(list);
  return list;
}

/**
 * Rooms with a live board: the board decides. When it reports EMPTY while a reservation is running
 * (checked in or not), that reservation is released right away and the room turns ghosted.
 * It stays ghosted until someone makes a new reservation. Returns true when something was released.
 */
export function releaseBySensor(roomId, at = now(), { force = false } = {}) {
  // Demo hold (Shift+Alt+R): the board may not ghost anything until the demo says so.
  if (!force && load(DEMO_HOLD_KEY)) return false;
  const list = getReservations(at);
  const t = at.getTime();
  const running = list.find(
    (r) => r.roomId === roomId && r.status === 'active' && Date.parse(r.start) <= t && t < Date.parse(r.end),
  );
  if (!running) return false;

  running.status = 'no-show';
  running.releasedAt = at.toISOString();
  writeAll(list);
  return true;
}

export function getRoomReservationsForDay(roomId, day, at = now()) {
  return expireNoShows(at)
    .filter((r) => r.roomId === roomId && isSameDay(new Date(r.start), day))
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}

export function getUserReservations(userId = getCurrentUser().id, at = now()) {
  return expireNoShows(at).filter((r) => r.userId === userId);
}

export function createReservation({ roomId, start, end, title, userId, source = 'user' }, at = now()) {
  if (!userId && getCurrentUser().isDemo) return { ok: false, error: 'Please log in to book a room.' };
  const ownerId = userId ?? getCurrentUser().id;
  const list = expireNoShows(at);
  const error = validateBooking({ roomId, userId: ownerId, start, end }, list, at);
  if (error) return { ok: false, error };

  const reservation = {
    id: newId(),
    roomId,
    userId: ownerId,
    title: title?.trim() || 'Booking',
    start: start.toISOString(),
    end: end.toISOString(),
    status: 'active',
    checkedInAt: null,
    createdAt: at.toISOString(),
    source,
  };
  writeAll([...list, reservation]);
  return { ok: true, reservation };
}

/** Your own bookings, plus demo data – the same rule the database enforces. */
export function canChange(reservation) {
  const user = getCurrentUser();
  if (user.isDemo) return false;
  return reservation.userId === user.id || reservation.source === 'seed' || reservation.source === 'demo';
}

function updateReservation(id, at, check, apply) {
  const list = expireNoShows(at);
  const reservation = list.find((r) => r.id === id);
  if (!reservation) return { ok: false, error: 'Reservation not found.' };
  if (!canChange(reservation)) {
    return { ok: false, error: 'Only the person who booked this room can change it. The room sensor checks people in automatically.' };
  }

  const error = check(reservation);
  if (error) return { ok: false, error };

  apply(reservation);
  writeAll(list);
  return { ok: true, reservation };
}

export function cancelReservation(id, at = now()) {
  return updateReservation(
    id,
    at,
    (r) => (canCancel(r, at) ? null : 'This reservation can no longer be cancelled.'),
    (r) => {
      r.status = 'cancelled';
      r.cancelledAt = at.toISOString();
    },
  );
}

export function checkIn(id, at = now(), source = 'manual') {
  return updateReservation(
    id,
    at,
    (r) => (canCheckIn(r, at) ? null : 'Check-in is not possible right now.'),
    (r) => {
      r.checkedInAt = at.toISOString();
      r.checkInSource = source;
    },
  );
}

/**
 * One-tap booking from now ("Book now" / "Use now" at the door).
 * Ends after ~`minutes`, but never after the next booking, closing time or the max duration.
 */
export function quickBook(roomId, { at = now(), minutes = 60, checkedIn = false, title = 'Booking' } = {}) {
  const list = expireNoShows(at);
  const start = new Date(at);
  start.setSeconds(0, 0);

  const until = freeUntil(roomId, start, list);
  const wanted = ceilToMinutes(addMinutes(start, minutes), BOOKING_RULES.slotMinutes);
  const latest = addMinutes(start, BOOKING_RULES.maxDurationMinutes);
  const end = floorToMinutes(new Date(Math.min(+wanted, +until, +latest)), BOOKING_RULES.slotMinutes);

  if ((end - start) / 60_000 < MIN_QUICK_BOOK_MINUTES) {
    return {
      ok: false,
      error: until <= start ? 'This room is not free right now.' : `This room is only free until ${formatTime(until)}.`,
    };
  }

  const result = createReservation({ roomId, start, end, title }, at);
  if (!result.ok || !checkedIn) return result;
  return checkIn(result.reservation.id, at, 'door');
}

/** Demo: someone else books the room from now and does not show up. Clears current bookings first. */
export function startDemoNoShow(roomId, at = now()) {
  const start = new Date(at);
  start.setSeconds(0, 0);
  const end = new Date(Math.min(
    +floorToMinutes(addMinutes(start, 90), BOOKING_RULES.slotMinutes),
    +atTime(start, BOOKING_RULES.closeHour),
  ));

  const list = expireNoShows(at);
  for (const r of list) {
    const clashes = overlaps(new Date(r.start), new Date(r.end), start, end);
    // Only sample/demo bookings are cleared – never a real person's booking.
    const isDemoData = r.source === 'seed' || r.source === 'demo';
    if (isDemoData && r.status === 'active' && clashes && (r.roomId === roomId || r.userId === DEMO_OTHER_USER_ID)) {
      r.status = 'cancelled';
      r.cancelledAt = at.toISOString();
    }
  }
  writeAll(list);

  return createReservation({ roomId, start, end, title: 'Study group', userId: DEMO_OTHER_USER_ID, source: 'demo' }, at);
}


/*
 * Demo video helpers (door screen → Demo scenario).
 * fillAllRoomsForDemo: every bookable room gets a checked-in demo booking from now (about 2 h,
 * never past midnight), so the whole map shows Reserved. Rooms with a real person's running booking
 * are left alone. Demo bookings belong to the demo "other student", never to a real person.
 */
export function fillAllRoomsForDemo(at = now(), minutes = 120) {
  const start = new Date(at);
  start.setSeconds(0, 0);
  const end = new Date(Math.min(+addMinutes(start, minutes), +atTime(start, BOOKING_RULES.closeHour)));
  const list = expireNoShows(at);
  const t = start.getTime();
  let filled = 0;

  for (const room of ALL_ROOMS.filter((r) => r.bookable)) {
    const runningNow = (r) => r.roomId === room.id && r.status === 'active' && Date.parse(r.start) <= t && t < Date.parse(r.end);
    const realBooking = list.find((r) => runningNow(r) && r.source === 'user');
    if (realBooking) continue;

    // Clear sample/demo bookings that would overlap the new one.
    for (const r of list) {
      if (r.roomId !== room.id || r.status !== 'active' || r.source === 'user') continue;
      if (overlaps(new Date(r.start), new Date(r.end), start, end)) {
        r.status = 'cancelled';
        r.cancelledAt = at.toISOString();
      }
    }

    list.push({
      id: newId(),
      roomId: room.id,
      userId: DEMO_OTHER_USER_ID,
      title: 'Study group',
      start: start.toISOString(),
      end: end.toISOString(),
      status: 'active',
      checkedInAt: start.toISOString(),
      checkInSource: 'door',
      createdAt: at.toISOString(),
      source: 'demo',
    });
    filled++;
  }

  writeAll(list);
  return filled;
}

/** Cancels all running and upcoming demo bookings (to reset between video takes). */
export function clearDemoBookings(at = now()) {
  const list = expireNoShows(at);
  let cleared = 0;
  for (const r of list) {
    if (r.source === 'demo' && r.status === 'active' && Date.parse(r.end) > at.getTime()) {
      r.status = 'cancelled';
      r.cancelledAt = at.toISOString();
      cleared++;
    }
  }
  writeAll(list);
  return cleared;
}
