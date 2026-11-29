/*
 * Booking popup: opened by tapping a room on the map. Shows the room's live status and a calendar
 * to book it right there: days as columns (‹ › move through the week), 30-minute squares as rows.
 * Tap a square to select it (outline + round handle), drag the handle to set the length; when the
 * drag ends the block turns solid. Existing bookings show as blocks with their time range.
 * Uses a native <dialog> (Esc closes it, focus stays inside) and re-renders on live updates.
 */
import { BOOKING_RULES, ROOM_TYPES } from '../config.js';
import { getBuilding, getFloor, getRoom } from '../data/campus.js';
import { availableEndTimes, availableStartTimes, bookableDays, daySlots } from '../services/bookingRules.js';
import { now } from '../services/clock.js';
import { notifyLive, onLiveUpdate } from '../services/live.js';
import { createReservation, getReservations, getRoomReservationsForDay } from '../services/reservations.js';
import { buildStatusIndex } from '../services/roomStatus.js';
import { esc, setHTML } from '../utils/dom.js';
import { floorToMinutes, formatDayLabel, formatDuration, formatTime, isSameDay } from '../utils/time.js';
import { describeStatus, statusBadge } from './status.js';
import { showToast } from './toast.js';

const SLOT_MS = BOOKING_RULES.slotMinutes * 60_000;
const EDGE_SCROLL_PX = 28; // dragging this close to the grid edge scrolls it
let openDialog = null;

const icons = {
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  prev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>',
  next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>',
};

const has = (list, date) => list.some((d) => +d === +date);
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const visibleDayCount = () => (window.innerWidth < 480 ? 3 : 4);
const range = (start, end) => `${formatTime(new Date(start))}–${formatTime(new Date(end))}`;

// Text inside a block: title with the time range below (one line if the block is only one square).
function blockLabel(title, start, end) {
  const slots = Math.round((new Date(end) - new Date(start)) / SLOT_MS); // bookings store ISO strings
  return slots > 1
    ? `<span class="book-block-label"><strong>${esc(title)}</strong><span>${range(start, end)}</span></span>`
    : `<span class="book-block-label is-inline" title="${esc(title)}"><strong>${range(start, end)}</strong></span>`; // one square: just the time
}

/** @param {{ focusId?: string }} options  focusId: a booking to show and highlight (opened from My bookings) */
export function openBookingDialog(roomId, { focusId = null } = {}) {
  const room = getRoom(roomId);
  if (!room) return;
  const focus = focusId ? getReservations().find((r) => r.id === focusId && r.roomId === roomId) : null;
  openDialog?.close();

  const building = getBuilding(room.buildingCode);
  const floor = getFloor(room.buildingCode, room.level);
  const state = {
    day: focus ? new Date(focus.start) : now(), // day of the selection
    offset: 0, // index of the first visible day
    start: null,
    end: null,
    error: '',
    busy: false,
    scrollToStart: true,
    autoDay: !focus, // opened from My bookings: show that booking's day instead
    confirmed: false, // false while choosing (outline + handle), true once the length was dragged (solid)
    drag: null, // { pointerId, x } while the handle is being dragged
    ignoreClick: false,
    showDetails: false,
  };

  const dialog = document.createElement('dialog');
  dialog.className = 'book-dialog';
  dialog.setAttribute('aria-labelledby', 'book-dialog-title');
  dialog.innerHTML = `
    <div class="book-dialog-inner">
      <button type="button" class="book-dialog-back" data-close>${icons.prev}<span>Rooms</span></button>
      <header class="book-dialog-head">
        <div>
          <h2 id="book-dialog-title">${esc(room.label)}</h2>
          <p class="muted">${esc(ROOM_TYPES[room.type])} · ${room.seats} seats · ${esc(building.name)}, ${esc(floor.label)}</p>
        </div>
        <button type="button" class="book-dialog-close" data-close aria-label="Close">${icons.close}</button>
      </header>
      <div class="book-dialog-status" data-status></div>
      <div data-booking>
        <div class="book-dialog-nav" data-nav></div>
        <p class="book-cal-hint muted">Tap a square to pick the start, then drag the <span class="book-handle-icon"></span> to set the length.</p>
        <div class="book-grid-scroll" data-cal></div>
        <div class="book-details" data-details hidden></div>
        <div data-footer></div>
      </div>
      <div data-note hidden></div>
    </div>`;
  document.body.append(dialog);

  const el = {
    status: dialog.querySelector('[data-status]'),
    details: dialog.querySelector('[data-details]'),
    booking: dialog.querySelector('[data-booking]'),
    nav: dialog.querySelector('[data-nav]'),
    cal: dialog.querySelector('[data-cal]'), // stays in place, so its scroll position survives re-renders
    footer: dialog.querySelector('[data-footer]'),
    note: dialog.querySelector('[data-note]'),
  };
  const detailsButton = () => `<button type="button" class="btn btn--ghost" data-details-toggle aria-expanded="${state.showDetails}">${state.showDetails ? 'Hide details' : 'Room details'}</button>`;

  // Short room summary shown inside the popup (no navigation away).
  const detailsHTML = `
    <dl class="book-details-list">
      <div><dt>Type</dt><dd>${esc(ROOM_TYPES[room.type])}</dd></div>
      <div><dt>Seats</dt><dd>${room.seats}</dd></div>
      <div><dt>Where</dt><dd>${esc(building.name)}, ${esc(floor.label)}</dd></div>
      <div><dt>Access</dt><dd>${room.accessible ? 'Step-free' : 'Stairs only'}</dd></div>
      <div class="is-wide"><dt>Equipment</dt><dd>${room.equipment.map(esc).join(' · ')}</dd></div>
    </dl>`;

  // ---------------------------------------------------------------- selection

  // Keeps start/end valid for the selected day; returns what the grid needs.
  function resolve(at) {
    const days = bookableDays(at);
    if (!days.some((d) => isSameDay(d, state.day))) state.day = days[0];
    let dayReservations = getRoomReservationsForDay(room.id, state.day, at);
    let starts = availableStartTimes(state.day, dayReservations, at);

    // On opening (e.g. late in the evening), jump to the first day that still has free time.
    if (state.autoDay) {
      state.autoDay = false;
      for (let i = 0; !starts.length && i < days.length; i++) {
        state.day = days[i];
        dayReservations = getRoomReservationsForDay(room.id, state.day, at);
        starts = availableStartTimes(state.day, dayReservations, at);
      }
      const index = days.findIndex((d) => isSameDay(d, state.day));
      state.offset = index < visibleDayCount() ? 0 : index;
    }

    // A selection that became impossible (time passed, someone else booked it) is dropped or shortened.
    if (state.start && !has(starts, state.start)) {
      state.start = null;
      state.end = null;
    }
    const ends = state.start ? availableEndTimes(state.start, dayReservations) : [];
    if (state.start && !has(ends, state.end)) state.end = ends.filter((e) => e <= state.end).pop() ?? ends[0] ?? null;
    return { days, ends };
  }

  // Tapping a square selects just that half hour.
  function selectSlot(t) {
    const start = new Date(t);
    state.day = start;
    state.start = start;
    state.end = new Date(t + SLOT_MS);
    state.confirmed = false;
    state.error = '';
    render();
  }

  // Dragging the handle: the end follows the square under the pointer, within what's allowed.
  function dragTo(clientY) {
    const { ends } = resolve(now());
    if (!ends.length) return;
    const target = document.elementFromPoint(state.drag.x, clientY)?.closest('[data-slot]');
    let end;
    if (target) {
      end = new Date(Number(target.dataset.slot) + SLOT_MS);
      if (end <= state.start) end = ends[0];
      else if (!has(ends, end)) end = end > ends[ends.length - 1] ? ends[ends.length - 1] : state.end;
    } else {
      end = clientY > el.cal.getBoundingClientRect().bottom ? ends[ends.length - 1] : state.end;
    }
    if (+end !== +state.end) {
      state.end = end;
      render();
    }

    const box = el.cal.getBoundingClientRect();
    if (clientY > box.bottom - EDGE_SCROLL_PX) el.cal.scrollTop += 12;
    else if (clientY < box.top + EDGE_SCROLL_PX * 2) el.cal.scrollTop -= 12;
  }

  // ---------------------------------------------------------------- grid

  function navBar(days, at) {
    const count = visibleDayCount();
    const first = days[state.offset];
    const last = days[Math.min(days.length, state.offset + count) - 1];
    return `
      <button type="button" class="book-arrow" data-shift="-1" aria-label="Previous day"${state.offset === 0 ? ' disabled' : ''}>${icons.prev}</button>
      <span class="book-range">${esc(formatDayLabel(first, at))} – ${esc(formatDayLabel(last, at))}</span>
      <button type="button" class="book-arrow" data-shift="1" aria-label="Next day"${state.offset + count >= days.length ? ' disabled' : ''}>${icons.next}</button>`;
  }

  function calendarGrid(days, at) {
    const visible = days.slice(state.offset, state.offset + visibleDayCount());
    const columns = visible.map((day) => {
      const reservations = getRoomReservationsForDay(room.id, day, at);
      return {
        day,
        active: reservations.filter((r) => r.status === 'active'),
        starts: availableStartTimes(day, reservations, at),
      };
    });
    const slotTimes = daySlots(visible[0]).map((s) => s.start);

    const head = `
      <div class="book-grid-corner"></div>
      ${columns.map(({ day }) => `
        <div class="book-grid-day${isSameDay(day, state.day) ? ' is-current' : ''}">${esc(formatDayLabel(day, at))}</div>`).join('')}`;

    const body = slotTimes.map((time, row) => {
      const hour = time.getMinutes() === 0;
      const cells = columns.map(({ day, active, starts }) => {
        const slot = daySlots(day)[row];
        const t = +slot.start;
        // A booking covers every square it overlaps ("Book now" bookings can start mid-square, e.g. 21:47).
        const overlaps = (r) => Date.parse(r.start) < t + SLOT_MS && t < Date.parse(r.end);
        const booking = active.find(overlaps);
        const selected = state.start && t >= +state.start && t < +state.end;
        const free = has(starts, slot.start);

        let cls = 'book-cell';
        let label = '';
        if (hour) cls += ' is-hour';

        if (booking) {
          const firstSquare = row === 0 || Date.parse(booking.start) >= t; // starts in this square (or before the grid)
          const lastSquare = Date.parse(booking.end) <= t + SLOT_MS;
          cls += ' is-booked';
          const isFocus = focus && booking.id === focus.id;
          if (isFocus) cls += ' is-focus';
          if (firstSquare) {
            cls += ' is-block-start';
            label = blockLabel(isFocus ? 'Your booking' : 'Reserved', booking.start, booking.end);
          }
          if (lastSquare) cls += ' is-block-end';
        } else if (!free) {
          cls += ' is-off';
        }

        if (selected) {
          cls += ' is-selected';
          if (t === +state.start) {
            cls += ' is-block-start';
            label = blockLabel('Your booking', state.start, state.end);
          }
          if (+slot.end === +state.end) cls += ' is-block-end';
          if (state.confirmed) cls += ' is-confirmed';
        }

        const handle = selected && +slot.end === +state.end && !state.confirmed
          ? '<span class="book-handle" data-handle title="Drag to set the length"></span>'
          : '';
        const tappable = free && !state.busy;

        return `<button type="button" class="${cls}" data-slot="${t}"${tappable || selected ? '' : ' disabled'}
                  aria-label="${esc(formatDayLabel(day, at))} ${formatTime(slot.start)}${booking ? `, reserved ${range(booking.start, booking.end)}` : free ? '' : ', unavailable'}"
                  aria-pressed="${Boolean(selected)}">${label}${handle}</button>`;
      }).join('');
      return `<div class="book-grid-time${hour ? ' is-hour' : ''}">${hour ? formatTime(time) : ''}</div>${cells}`;
    }).join('');

    return `<div class="book-grid" style="--days:${columns.length}">${head}${body}</div>`;
  }

  // ---------------------------------------------------------------- render

  function render() {
    const at = now();
    const info = buildStatusIndex(at).get(room.id);
    setHTML(el.status, `${statusBadge(info.status)}<span>${esc(describeStatus(info))}</span>`);
    el.details.hidden = !state.showDetails;
    setHTML(el.details, state.showDetails ? detailsHTML : '');

    if (!room.bookable) {
      el.booking.hidden = true;
      el.note.hidden = false;
      setHTML(el.note, `
        <p class="book-dialog-note">This lecture hall follows the official timetable and can't be booked.</p>
        <div class="book-details">${detailsHTML}</div>`);
      return;
    }

    const { days } = resolve(at);
    if (focus && !state.focusPlaced) {
      state.focusPlaced = true;
      const index = days.findIndex((d) => isSameDay(d, new Date(focus.start)));
      if (index > 0) state.offset = index;
    }
    const maxOffset = Math.max(0, days.length - visibleDayCount());
    state.offset = Math.min(Math.max(0, state.offset), maxOffset);

    setHTML(el.nav, navBar(days, at));
    setHTML(el.cal, calendarGrid(days, at));

    setHTML(el.footer, !state.end
      ? `
        <div class="book-dialog-actions">
          ${detailsButton()}
          <button type="button" class="btn" disabled>Pick a time in the calendar</button>
        </div>`
      : `
        ${state.error ? `<p class="form-error" role="alert">${esc(state.error)}</p>` : ''}
        <div class="book-dialog-actions">
          ${detailsButton()}
          <button type="button" class="btn" data-book${state.busy ? ' disabled' : ''}>
            Book ${!isSameDay(state.start, at) ? `${esc(formatDayLabel(state.start, at))} ` : ''}${range(state.start, state.end)} · ${formatDuration((state.end - state.start) / 60_000)}
          </button>
        </div>
        <p class="muted book-dialog-hint">If the room sensor detects nobody during your booking, the room is freed up for others.</p>`);

    if (state.scrollToStart) {
      state.scrollToStart = false;
      // Open at the selection, else at the current time (rooms are bookable 24/7), else at 08:00.
      const nowSlot = floorToMinutes(now(), BOOKING_RULES.slotMinutes);
      const morning = new Date(days[state.offset]); morning.setHours(8, 0, 0, 0);
      const cell = el.cal.querySelector('.is-focus.is-block-start')
        ?? el.cal.querySelector(`[data-slot="${+state.start}"]`)
        ?? el.cal.querySelector(`[data-slot="${+nowSlot}"]`)
        ?? el.cal.querySelector(`[data-slot="${+morning}"]`);
      if (cell) el.cal.scrollTop = Math.max(0, cell.offsetTop - 3 * cell.offsetHeight);
    }
  }

  function book() {
    state.busy = true;
    state.error = '';
    render();
    const result = createReservation({ roomId: room.id, start: state.start, end: state.end, title: 'Booking' });
    state.busy = false;
    if (!result.ok) {
      state.error = result.error;
      render();
      return;
    }
    const r = result.reservation;
    showToast(`${room.label} booked ${range(r.start, r.end)}.`, 'success');
    notifyLive();
    closeSmoothly();
  }

  // ---------------------------------------------------------------- events

  el.cal.addEventListener('pointerdown', (event) => {
    if (!event.target.closest('[data-handle]') || state.busy) return;
    event.preventDefault();
    const cell = event.target.closest('[data-slot]').getBoundingClientRect();
    state.drag = { pointerId: event.pointerId, x: cell.left + cell.width / 2 };
    el.cal.setPointerCapture(event.pointerId);
    el.cal.classList.add('is-dragging');
  });

  el.cal.addEventListener('pointermove', (event) => {
    if (state.drag?.pointerId === event.pointerId) dragTo(event.clientY);
  });

  const endDrag = (event) => {
    if (state.drag?.pointerId !== event.pointerId) return;
    state.drag = null;
    state.ignoreClick = true; // the click that follows the drag must not start a new selection
    setTimeout(() => { state.ignoreClick = false; }, 0);
    el.cal.classList.remove('is-dragging');
    state.confirmed = true; // length decided: solid block, handle goes away (tap a square to start over)
    render();
  };
  el.cal.addEventListener('pointerup', endDrag);
  el.cal.addEventListener('pointercancel', endDrag);

  dialog.addEventListener('click', (event) => {
    if (event.target === dialog || event.target.closest('[data-close]')) return closeSmoothly(); // backdrop or ✕
    if (state.ignoreClick || event.target.closest('[data-handle]')) return;

    const cell = event.target.closest('[data-slot]');
    if (cell) return selectSlot(Number(cell.dataset.slot));

    const shift = event.target.closest('[data-shift]');
    if (shift) {
      // One day per click, in both directions; the calendar slides in from that side.
      const step = Number(shift.dataset.shift);
      state.offset += step;
      render();
      el.cal.classList.remove('slide-next', 'slide-prev');
      void el.cal.offsetWidth; // restart the animation
      el.cal.classList.add(step > 0 ? 'slide-next' : 'slide-prev');
      return;
    }

    if (event.target.closest('[data-book]')) return book();
    if (event.target.closest('[data-details-toggle]')) {
      if (!state.showDetails) {
        state.showDetails = true;
        return render();
      }
      el.details.classList.add('is-closing');
      setTimeout(() => {
        el.details.classList.remove('is-closing');
        state.showDetails = false;
        render();
      }, reducedMotion() ? 0 : 180);
    }
  });

  const stopLive = onLiveUpdate(() => { if (!state.drag) render(); });
  // On phones the popup is a full-screen page: it gets its own history entry, so the phone's
  // back button/gesture closes it, and closing it with "‹ Map" removes that entry again.
  const asPage = window.matchMedia('(max-width: 600px)').matches;
  let historyEntry = false;
  let leftByHistory = false;
  if (asPage) {
    history.pushState({ bookingRoom: room.id }, '');
    historyEntry = true;
  }
  const onPopState = () => {
    leftByHistory = true;
    dialog.close();
  };
  const onHashChange = () => {
    leftByHistory = true; // navigating elsewhere: don't step back afterwards
    dialog.close();
  };
  window.addEventListener('popstate', onPopState);
  window.addEventListener('hashchange', onHashChange);

  dialog.addEventListener('close', () => {
    stopLive();
    window.removeEventListener('hashchange', onHashChange);
    window.removeEventListener('popstate', onPopState);
    if (historyEntry && !leftByHistory && history.state?.bookingRoom === room.id) history.back();
    dialog.remove();
    if (openDialog === dialog) openDialog = null;
  });

  // Esc and the close buttons fade the popup out instead of cutting it off.
  function closeSmoothly() {
    if (!dialog.open || dialog.classList.contains('is-closing')) return;
    if (reducedMotion()) return dialog.close();
    dialog.classList.add('is-closing');
    setTimeout(() => dialog.close(), 200);
  }
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeSmoothly();
  });

  openDialog = dialog;
  dialog.showModal();
  render();
}
