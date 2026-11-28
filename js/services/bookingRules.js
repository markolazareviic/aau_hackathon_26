/* Pure booking rules: slots, validation, check-in window, reservation state. No storage access here. */
import { BOOKING_RULES as RULES } from '../config.js';
import { getRoom } from '../data/campus.js';
import { addDays, addMinutes, atTime, floorToMinutes, formatTime, startOfDay } from '../utils/time.js';

export function bookableDays(at) {
  const today = startOfDay(at);
  return Array.from({ length: RULES.maxDaysAhead + 1 }, (_, i) => addDays(today, i));
}

export function daySlots(day) {
  const slots = [];
  const close = atTime(day, RULES.closeHour);
  for (let t = atTime(day, RULES.openHour); t < close; t = addMinutes(t, RULES.slotMinutes)) {
    slots.push({ start: t, end: addMinutes(t, RULES.slotMinutes) });
  }
  return slots;
}

export function overlaps(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd;
}

// Only active reservations block a room; cancelled and released (no-show) ones free it again.
export function blocksRoom(reservation) {
  return reservation.status === 'active';
}

// Grace period starts at the booking start, or at creation time for bookings made after their start.
export function getCheckInDeadline(reservation) {
  const start = Date.parse(reservation.start);
  const created = Date.parse(reservation.createdAt) || start;
  const deadline = new Date(Math.max(start, created) + RULES.noShowGraceSeconds * 1000);
  const end = new Date(reservation.end);
  return deadline < end ? deadline : end;
}

export function getCheckInOpensAt(reservation) {
  return addMinutes(new Date(reservation.start), -RULES.checkInOpensMinutesBefore);
}

export function canCheckIn(reservation, at) {
  return (
    reservation.status === 'active' &&
    !reservation.checkedInAt &&
    at >= getCheckInOpensAt(reservation) &&
    at < getCheckInDeadline(reservation) &&
    at < new Date(reservation.end)
  );
}

export function canCancel(reservation, at) {
  return reservation.status === 'active' && !reservation.checkedInAt && at < new Date(reservation.end);
}

function isFree(start, end, roomReservations) {
  return !roomReservations.some(
    (r) => blocksRoom(r) && overlaps(start, end, new Date(r.start), new Date(r.end)),
  );
}

/** Until when a room stays free from `from` (returns `from` itself if it is busy or closed). */
export function freeUntil(roomId, from, reservations) {
  const open = atTime(from, RULES.openHour);
  const close = atTime(from, RULES.closeHour);
  if (from < open || from >= close) return from;

  let until = close;
  for (const r of reservations) {
    if (r.roomId !== roomId || !blocksRoom(r)) continue;
    const start = new Date(r.start);
    if (start <= from && from < new Date(r.end)) return from;
    if (start > from && start < until) until = start;
  }
  return until;
}

/** Start times (slot starts) that are not in the past and not blocked, for one room and day. */
export function availableStartTimes(day, roomReservations, at) {
  const earliest = floorToMinutes(at, RULES.slotMinutes);
  return daySlots(day)
    .filter((slot) => slot.start >= earliest && isFree(slot.start, slot.end, roomReservations))
    .map((slot) => slot.start);
}

/** End times for a given start: slot steps up to max duration, closing time or the next booking. */
export function availableEndTimes(start, roomReservations) {
  const close = atTime(start, RULES.closeHour);
  const latest = addMinutes(start, RULES.maxDurationMinutes);
  const ends = [];
  for (let end = addMinutes(start, RULES.slotMinutes); end <= close && end <= latest; end = addMinutes(end, RULES.slotMinutes)) {
    if (!isFree(start, end, roomReservations)) break;
    ends.push(end);
  }
  return ends;
}

/** upcoming | check-in-open | checked-in | completed | released | cancelled */
export function reservationState(reservation, at) {
  if (reservation.status === 'cancelled') return 'cancelled';
  if (reservation.status === 'no-show') return 'released';
  if (at >= new Date(reservation.end)) return reservation.checkedInAt ? 'completed' : 'released';
  if (reservation.checkedInAt) return 'checked-in';
  if (at >= getCheckInOpensAt(reservation)) return 'check-in-open';
  return 'upcoming';
}

export function isCurrentOrUpcoming(reservation, at) {
  return ['upcoming', 'check-in-open', 'checked-in'].includes(reservationState(reservation, at));
}

const range = (r) => `${formatTime(new Date(r.start))}–${formatTime(new Date(r.end))}`;

/** Returns an error message, or null when the booking is allowed. */
export function validateBooking({ roomId, userId, start, end }, reservations, at) {
  if (!(start instanceof Date) || !(end instanceof Date) || Number.isNaN(+start) || Number.isNaN(+end)) {
    return 'Please choose a start and end time.';
  }
  if (end <= start) return 'End time must be after start time.';
  if (getRoom(roomId)?.bookable === false) return 'This room is used for teaching and cannot be booked.';
  // "Book now" may start at the current minute; future bookings must start on a slot boundary.
  if ((start > at && start.getMinutes() % RULES.slotMinutes) || end.getMinutes() % RULES.slotMinutes) {
    return `Times must be in ${RULES.slotMinutes}-minute steps.`;
  }

  const day = startOfDay(start);
  if (start < atTime(day, RULES.openHour) || end > atTime(day, RULES.closeHour)) {
    return `Rooms can be booked between ${RULES.openHour}:00 and ${RULES.closeHour}:00.`;
  }
  if ((end - start) / 60_000 > RULES.maxDurationMinutes) {
    return `A booking can be at most ${RULES.maxDurationMinutes / 60} hours long.`;
  }
  if (start < floorToMinutes(at, RULES.slotMinutes)) return 'You cannot book a time in the past.';
  if (day > addDays(startOfDay(at), RULES.maxDaysAhead)) {
    return `You can book at most ${RULES.maxDaysAhead} days ahead.`;
  }

  const conflicts = (r) => blocksRoom(r) && overlaps(start, end, new Date(r.start), new Date(r.end));

  const roomConflict = reservations.find((r) => r.roomId === roomId && conflicts(r));
  if (roomConflict) return `This room is already reserved ${range(roomConflict)}.`;

  const userConflict = reservations.find((r) => r.userId === userId && conflicts(r));
  if (userConflict) return `You already have a booking at that time (${getRoom(userConflict.roomId)?.label ?? userConflict.roomId}, ${range(userConflict)}).`;

  return null;
}
