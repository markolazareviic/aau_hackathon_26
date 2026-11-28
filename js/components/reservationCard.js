/*
 * One booking in "My bookings" (and on the room page): date tile, room, time, status and actions.
 * The whole card is clickable (data-open-room); the buttons inside do their own thing.
 */
import { BOOKING_RULES } from '../config.js';
import { getRoom } from '../data/campus.js';
import {
  canCancel,
  canCheckIn,
  getCheckInDeadline,
  getCheckInOpensAt,
  reservationState,
} from '../services/bookingRules.js';
import { esc } from '../utils/dom.js';
import { formatDayLabel, formatDuration, formatTime, isSameDay } from '../utils/time.js';

const STATE_LABELS = {
  upcoming: 'Upcoming',
  'check-in-open': 'Check in now',
  'checked-in': 'Checked in',
  completed: 'Completed',
  released: 'Released · no-show',
  cancelled: 'Cancelled',
};

function hint(reservation, state) {
  switch (state) {
    case 'upcoming':
      return `Check-in opens at ${formatTime(getCheckInOpensAt(reservation))}`;
    case 'check-in-open':
      return `Check in by ${formatTime(getCheckInDeadline(reservation))}, or it is released`;
    case 'checked-in':
      return reservation.checkInSource === 'sensor' ? 'Checked in automatically by the room sensor' : 'You are checked in';
    case 'released':
      return `Nobody checked in within ${BOOKING_RULES.noShowGraceLabel}`;
    default:
      return '';
  }
}

export function reservationCard(reservation, at, { showRoom = true } = {}) {
  const room = getRoom(reservation.roomId);
  const start = new Date(reservation.start);
  const end = new Date(reservation.end);
  const state = reservationState(reservation, at);
  const hintText = hint(reservation, state);
  const minutes = Math.round((end - start) / 60_000);

  const dayWord = isSameDay(start, at) ? 'Today' : formatDayLabel(start, at) === 'Tomorrow' ? 'Tmrw' : start.toLocaleDateString('en-GB', { weekday: 'short' });

  const actions = [
    canCheckIn(reservation, at) &&
      `<button type="button" class="btn btn--small" data-action="check-in" data-id="${esc(reservation.id)}">Check in</button>`,
    canCancel(reservation, at) &&
      `<button type="button" class="btn btn--small btn--ghost booking-cancel" data-action="cancel" data-id="${esc(reservation.id)}">Cancel</button>`,
  ].filter(Boolean);

  return `
    <article class="booking-item booking-item--${state}"${room ? ` data-open-room="${esc(room.id)}" tabindex="0" role="button"
             aria-label="${esc(room.label)}, ${esc(formatDayLabel(start, at))} ${formatTime(start)} to ${formatTime(end)}"` : ''}>
      <div class="booking-date" aria-hidden="true">
        <span>${esc(dayWord)}</span>
        <strong>${start.getDate()}</strong>
      </div>
      <div class="booking-main">
        <div class="booking-top">
          ${showRoom && room ? `<strong class="booking-room">${esc(room.label)}</strong>` : ''}
          <span class="booking-state booking-state--${state}">${STATE_LABELS[state]}</span>
        </div>
        <div class="booking-time">${formatTime(start)}–${formatTime(end)} <span class="muted">· ${formatDuration(minutes)}</span></div>
        ${hintText ? `<div class="booking-hint muted">${esc(hintText)}</div>` : ''}
      </div>
      ${actions.length ? `<div class="booking-actions">${actions.join('')}</div>` : ''}
    </article>`;
}
