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
import { formatDayLabel, formatTime } from '../utils/time.js';

const STATE_BADGES = {
  upcoming: { label: 'Upcoming', variant: 'info' },
  'check-in-open': { label: 'Check in now', variant: 'booked' },
  'checked-in': { label: 'Checked in', variant: 'free' },
  completed: { label: 'Completed', variant: 'neutral' },
  released: { label: 'Released · no-show', variant: 'ghosted' },
  cancelled: { label: 'Cancelled', variant: 'neutral' },
};

function hint(reservation, state) {
  switch (state) {
    case 'upcoming':
      return `Check-in opens at ${formatTime(getCheckInOpensAt(reservation))}.`;
    case 'check-in-open':
      return `Check in by <strong>${formatTime(getCheckInDeadline(reservation))}</strong> or the booking is released automatically.`;
    case 'checked-in':
      return reservation.checkInSource === 'sensor'
        ? `Checked in automatically by the room sensor at ${formatTime(new Date(reservation.checkedInAt))}.`
        : `Checked in at ${formatTime(new Date(reservation.checkedInAt))}.`;
    case 'released':
      return `Nobody checked in within ${BOOKING_RULES.noShowGraceMinutes} minutes, so the room was released.`;
    default:
      return '';
  }
}

export function reservationCard(reservation, at, { showRoom = true } = {}) {
  const room = getRoom(reservation.roomId);
  const start = new Date(reservation.start);
  const state = reservationState(reservation, at);
  const badge = STATE_BADGES[state];
  const hintText = hint(reservation, state);

  const actions = [
    canCheckIn(reservation, at) &&
      `<button type="button" class="btn" data-action="check-in" data-id="${esc(reservation.id)}">Check in</button>`,
    canCancel(reservation, at) &&
      `<button type="button" class="btn btn--danger-ghost" data-action="cancel" data-id="${esc(reservation.id)}">Cancel</button>`,
  ].filter(Boolean);

  const roomLine = showRoom && room
    ? `<a class="reservation-room" href="#/room/${encodeURIComponent(room.id)}">${esc(room.label)}</a>
       <span class="muted">${esc(room.name)}</span>`
    : '';

  return `
    <article class="reservation-card reservation-card--${state}">
      <div class="reservation-head">
        <div class="reservation-when">
          <strong>${esc(formatDayLabel(start, at))} · ${formatTime(start)}–${formatTime(new Date(reservation.end))}</strong>
          <span class="muted">${esc(reservation.title)}</span>
        </div>
        <span class="badge badge--${badge.variant}">${badge.label}</span>
      </div>
      ${roomLine ? `<div class="reservation-room-line">${roomLine}</div>` : ''}
      ${hintText ? `<p class="reservation-hint">${hintText}</p>` : ''}
      ${actions.length ? `<div class="reservation-actions">${actions.join('')}</div>` : ''}
    </article>`;
}
