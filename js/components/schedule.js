import { blocksRoom, daySlots, overlaps } from '../services/bookingRules.js';
import { esc } from '../utils/dom.js';
import { formatTime } from '../utils/time.js';

const SLOT_LABELS = {
  free: 'Free',
  past: 'Past',
  mine: 'Yours',
  booked: 'Booked',
  occupied: 'In use',
  ghosted: 'Released',
};

const LEGEND = ['free', 'booked', 'occupied', 'ghosted', 'mine', 'past'];

function slotInfo(slot, dayReservations, at, userId) {
  const hits = dayReservations.filter(
    (r) => r.status !== 'cancelled' && overlaps(slot.start, slot.end, new Date(r.start), new Date(r.end)),
  );
  const active = hits.find(blocksRoom);
  const isPast = slot.end <= at;

  if (active) {
    let state = 'booked';
    if (active.userId === userId) state = 'mine';
    else if (active.checkedInAt) state = 'occupied';
    return { state, reservation: active, bookable: false, isPast };
  }

  const released = hits.find((r) => r.status === 'no-show');
  if (isPast) return { state: 'past', reservation: released ?? null, bookable: false, isPast };
  if (released) return { state: 'ghosted', reservation: released, bookable: true, isPast };
  return { state: 'free', reservation: null, bookable: true, isPast };
}

/**
 * Day schedule as a grid of 30-minute slot blocks.
 * Free (and released) future slots are buttons that preselect the booking form.
 */
export function scheduleGrid(day, dayReservations, at, { userId, selection = null, readOnly = false }) {
  const slots = daySlots(day).map((slot) => {
    const info = slotInfo(slot, dayReservations, at, userId);
    if (readOnly) info.bookable = false;
    const isNow = slot.start <= at && at < slot.end;
    const isSelected = selection && slot.start >= selection.start && slot.end <= selection.end;
    const startsReservation = info.reservation && Date.parse(info.reservation.start) >= slot.start.getTime();

    const label = startsReservation && info.state !== 'past' ? info.reservation.title : SLOT_LABELS[info.state];
    const classes = ['slot', `slot--${info.state}`];
    if (info.isPast) classes.push('is-past');
    if (isNow) classes.push('is-now');
    if (isSelected) classes.push('is-selected');

    const time = formatTime(slot.start);
    const title = `${time}–${formatTime(slot.end)}: ${SLOT_LABELS[info.state]}${info.reservation ? ` (${info.reservation.title})` : ''}`;

    return `
      <button type="button" class="${classes.join(' ')}" role="listitem"
              ${info.bookable ? `data-slot-start="${slot.start.toISOString()}"` : 'disabled'}
              title="${esc(title)}" aria-label="${esc(title)}${isSelected ? ', selected' : ''}">
        <span class="slot-time">${time}</span>
        <span class="slot-label">${esc(label)}</span>
      </button>`;
  });

  return `<div class="slot-grid" role="list">${slots.join('')}</div>`;
}

export function scheduleLegend() {
  return `
    <div class="slot-legend" aria-hidden="true">
      ${LEGEND.map((s) => `<span class="slot-legend-item"><span class="slot-swatch slot--${s}"></span>${SLOT_LABELS[s]}</span>`).join('')}
    </div>`;
}
