import { BOOKING_RULES, ROOM_STATUS, ROOM_TYPES } from '../config.js';
import { getBuilding, getFloor, getRoom } from '../data/campus.js';
import { floorPlanSVG } from '../components/floorPlan.js';
import { realityModel, realityPanel } from '../components/reality.js';
import { reservationCard } from '../components/reservationCard.js';
import { scheduleGrid, scheduleLegend } from '../components/schedule.js';
import { describeStatus, statusBadge } from '../components/status.js';
import { showToast } from '../components/toast.js';
import {
  availableEndTimes,
  availableStartTimes,
  bookableDays,
  freeUntil,
  isCurrentOrUpcoming,
} from '../services/bookingRules.js';
import { now } from '../services/clock.js';
import { HANDED_TO_OPTIONS, getFoundItems, reportFoundItem } from '../services/foundItems.js';
import { notifyLive, onLiveUpdate } from '../services/live.js';
import { campusPlanUrl, describeDistance } from '../services/location.js';
import {
  cancelReservation,
  checkIn,
  createReservation,
  getRoomReservationsForDay,
  getUserReservations,
  quickBook,
} from '../services/reservations.js';
import { nearestFreeRooms } from '../services/roomFinder.js';
import { buildStatusIndex } from '../services/roomStatus.js';
import { readSensors } from '../services/sensors.js';
import { getCurrentUser } from '../services/session.js';
import { createViewRoot, esc, setHTML } from '../utils/dom.js';
import { addMinutes, dateKey, formatDate, formatDayLabel, formatDuration, formatTime } from '../utils/time.js';

const DEFAULT_DURATION_MINUTES = 60;
const MAX_FOUND_ITEMS_SHOWN = 5;

function bookingFormHTML() {
  return `
    <form class="booking-form" data-booking-form novalidate>
      <h3>Book this room · <span data-form-day></span></h3>
      <div class="form-row">
        <label class="field">
          <span class="field-label">Start</span>
          <select name="start" required></select>
        </label>
        <label class="field">
          <span class="field-label">End</span>
          <select name="end" required></select>
        </label>
        <div class="field field--static">
          <span class="field-label">Duration</span>
          <span class="field-value" data-duration>–</span>
        </div>
      </div>
      <label class="field">
        <span class="field-label">Purpose (optional)</span>
        <input name="title" type="text" maxlength="60" placeholder="e.g. Study group" autocomplete="off">
      </label>
      <p class="form-error" data-booking-error role="alert" hidden></p>
      <div class="form-actions">
        <button class="btn" type="submit" data-booking-submit>Book room</button>
        <span class="muted form-help">
          ${BOOKING_RULES.openHour}:00–${BOOKING_RULES.closeHour}:00 · max ${BOOKING_RULES.maxDurationMinutes / 60} h ·
          up to ${BOOKING_RULES.maxDaysAhead} days ahead
        </span>
      </div>
      <div class="notice" role="note">
        <strong>Note:</strong>
        <span>Your reservation is cancelled automatically if the room stays empty (no check-in)
        for ${BOOKING_RULES.noShowGraceMinutes} minutes after the scheduled start.
        Check-in opens ${BOOKING_RULES.checkInOpensMinutesBefore} minutes before. The room sensor checks you in automatically.</span>
      </div>
    </form>`;
}

export function renderRoomView(container, { params, query }) {
  const root = createViewRoot(container, 'view view-room');
  const room = getRoom(params.id);
  if (!room) {
    root.innerHTML = `
      <a class="back-link" href="#/find">← Back</a>
      <div class="card empty-state">Room “${esc(params.id)}” was not found.</div>`;
    return null;
  }

  const building = getBuilding(room.buildingCode);
  const floor = getFloor(room.buildingCode, room.level);
  const user = getCurrentUser();
  const days = bookableDays(now());
  const requestedStart = query.start ? new Date(query.start) : null;

  const state = {
    day: days.find((d) => dateKey(d) === query.day) ?? days[0],
    selection: requestedStart && !Number.isNaN(+requestedStart) ? { start: requestedStart, end: null } : null,
  };

  root.innerHTML = `
    <a class="back-link" href="#/map?b=${building.code}&f=${floor.level}">← Map</a>

    <div class="page-header">
      <div>
        <h1>${esc(room.label)} <span data-status-badge></span></h1>
        <p class="muted">${esc(room.name)} · ${esc(building.name)}, ${esc(floor.label)} · <span data-status-text></span></p>
      </div>
      <div class="header-actions">
        <a class="btn btn--ghost" href="${campusPlanUrl(room)}" target="_blank" rel="noopener">Navigate</a>
        ${room.bookable ? `<a class="btn btn--ghost" href="#/door/${encodeURIComponent(room.id)}">Door screen</a>` : ''}
      </div>
    </div>

    <div class="room-layout">
      <div class="room-main">
        <section class="card" aria-labelledby="now-title">
          <h2 class="card-title" id="now-title">Right now</h2>
          <div data-now></div>
        </section>

        <section class="card" data-my-bookings-card hidden aria-labelledby="my-bookings-title">
          <h2 class="card-title" id="my-bookings-title">Your bookings in this room</h2>
          <div class="reservation-list" data-my-bookings></div>
        </section>

        <section class="card" aria-labelledby="schedule-title">
          <h2 class="card-title" id="schedule-title">Schedule</h2>
          <div class="day-tabs" role="group" aria-label="Day" data-day-tabs></div>
          <div data-schedule></div>
          ${scheduleLegend()}
          ${room.bookable
            ? bookingFormHTML()
            : '<div class="notice" role="note"><strong>Timetable only:</strong><span>This room is used for teaching. It cannot be booked here and is never auto-released.</span></div>'}
        </section>
      </div>

      <aside class="room-side">
        <section class="card" aria-labelledby="details-title">
          <h2 class="card-title" id="details-title">Details</h2>
          <dl class="info-grid info-grid--compact">
            <div><dt>Building</dt><dd>${esc(building.name)} (${esc(building.code)})</dd></div>
            <div><dt>Floor</dt><dd>${esc(floor.label)}</dd></div>
            <div><dt>Room code</dt><dd>${esc(room.id)}</dd></div>
            <div><dt>Seats</dt><dd>${room.seats}</dd></div>
            <div><dt>Type</dt><dd>${esc(ROOM_TYPES[room.type])}</dd></div>
            <div><dt>Accessible</dt><dd>${room.accessible ? 'Yes' : 'No'}</dd></div>
            <div class="info-wide"><dt>Equipment</dt><dd>${room.equipment.map(esc).join(', ')}</dd></div>
          </dl>
        </section>

        <section class="card" aria-labelledby="found-title">
          <h2 class="card-title" id="found-title">Report a found item</h2>
          <form class="found-form" data-found-form novalidate>
            <label class="field">
              <span class="field-label">What did you find?</span>
              <input name="description" type="text" maxlength="100" required placeholder="e.g. Black umbrella" autocomplete="off">
            </label>
            <label class="field">
              <span class="field-label">Where in the room? (optional)</span>
              <input name="location" type="text" maxlength="60" placeholder="e.g. Second row, left" autocomplete="off">
            </label>
            <label class="field">
              <span class="field-label">What did you do with it?</span>
              <select name="handedTo">
                ${HANDED_TO_OPTIONS.map((o) => `<option>${esc(o)}</option>`).join('')}
              </select>
            </label>
            <p class="form-error" data-found-error role="alert" hidden></p>
            <button class="btn btn--ghost" type="submit">Report item</button>
          </form>
          <div data-found-list></div>
        </section>
      </aside>
    </div>

    <section class="card section" aria-labelledby="location-title">
      <h2 class="card-title" id="location-title">Location · ${esc(building.name)}, ${esc(floor.label)}</h2>
      <div class="floorplan-scroll" data-floorplan></div>
    </section>`;

  const q = (selector) => root.querySelector(selector);
  const el = {
    badge: q('[data-status-badge]'),
    statusText: q('[data-status-text]'),
    now: q('[data-now]'),
    myBookingsCard: q('[data-my-bookings-card]'),
    myBookings: q('[data-my-bookings]'),
    dayTabs: q('[data-day-tabs]'),
    schedule: q('[data-schedule]'),
    form: q('[data-booking-form]'),
    formDay: q('[data-form-day]'),
    start: q('select[name="start"]'),
    end: q('select[name="end"]'),
    title: q('input[name="title"]'),
    duration: q('[data-duration]'),
    bookingError: q('[data-booking-error]'),
    submit: q('[data-booking-submit]'),
    foundForm: q('[data-found-form]'),
    foundError: q('[data-found-error]'),
    foundList: q('[data-found-list]'),
    floorplan: q('[data-floorplan]'),
  };

  function setError(target, message) {
    target.textContent = message ?? '';
    target.hidden = !message;
  }

  // Keeps the selection valid for the current time and bookings; falls back to the first free slot.
  function normalizeSelection(dayReservations, at) {
    const starts = availableStartTimes(state.day, dayReservations, at);
    if (!starts.length) {
      state.selection = null;
      return { starts, ends: [] };
    }

    const start = starts.find((s) => +s === +state.selection?.start) ?? starts[0];
    const ends = availableEndTimes(start, dayReservations);
    const preferredEnd = state.selection && +state.selection.start === +start && state.selection.end
      ? state.selection.end
      : addMinutes(start, DEFAULT_DURATION_MINUTES);
    const defaultIndex = Math.min(ends.length, DEFAULT_DURATION_MINUTES / BOOKING_RULES.slotMinutes) - 1;
    const end = ends.find((e) => +e === +preferredEnd) ?? ends[defaultIndex];

    state.selection = { start, end };
    return { starts, ends };
  }

  function renderForm(dayReservations, at) {
    const { starts, ends } = normalizeSelection(dayReservations, at);
    const option = (date, selected) =>
      `<option value="${date.toISOString()}"${selected ? ' selected' : ''}>${formatTime(date)}</option>`;

    setHTML(el.formDay, `${esc(formatDayLabel(state.day, at))}${dateKey(state.day) === dateKey(at) ? `, ${formatDate(state.day)}` : ''}`);

    const disabled = !state.selection;
    el.start.disabled = el.end.disabled = el.submit.disabled = disabled;
    if (disabled) {
      setHTML(el.start, '<option>No free time</option>');
      setHTML(el.end, '<option>–</option>');
      setHTML(el.duration, '–');
      return;
    }

    setHTML(el.start, starts.map((s) => option(s, +s === +state.selection.start)).join(''));
    setHTML(el.end, ends.map((e) => option(e, +e === +state.selection.end)).join(''));
    setHTML(el.duration, formatDuration((state.selection.end - state.selection.start) / 60_000));
  }

  function renderNow(info, at) {
    const model = realityModel(info, readSensors(room, info, at), at);
    let action = '';
    if (room.bookable && info.status === 'ghosted') {
      action = '<button type="button" class="btn btn--ghosted" data-action="claim">Claim this room now</button>';
    } else if (room.bookable && info.status === 'free') {
      const until = freeUntil(room.id, at, getRoomReservationsForDay(room.id, at, at));
      if ((until - at) / 60_000 >= BOOKING_RULES.slotMinutes) {
        action = `<button type="button" class="btn" data-action="book-now">Book now · free until ${formatTime(until)}</button>`;
      }
    }

    const nearest = info.status === 'booked' || info.status === 'occupied' ? nearestFreeRooms(room.id, at, 3) : [];
    const nearestHtml = nearest.length
      ? `<div class="nearest">
           <h3>Nearest free rooms</h3>
           <ul>
             ${nearest.map((n) => `
               <li>
                 <a href="#/room/${encodeURIComponent(n.room.id)}">${esc(n.room.label)}</a>
                 ${n.ghost ? '<span class="badge badge--ghosted">Ghost</span>' : ''}
                 <span class="muted">${n.room.seats} seats · ${esc(describeDistance(n.distance))} · free until ${formatTime(n.until)}</span>
               </li>`).join('')}
           </ul>
         </div>`
      : '';

    setHTML(el.now, `${realityPanel(model)}${action ? `<div class="reservation-actions">${action}</div>` : ''}${nearestHtml}`);
  }

  function renderDayTabs(at) {
    setHTML(el.dayTabs, days
      .map((d) => `
        <button type="button" class="day-tab" data-day="${dateKey(d)}" aria-pressed="${dateKey(d) === dateKey(state.day)}">
          <span class="day-tab-name">${esc(formatDayLabel(d, at))}</span>
          <span class="day-tab-date">${d.getDate()}.${d.getMonth() + 1}.</span>
        </button>`)
      .join(''));
  }

  function renderMyBookings(at) {
    const mine = getUserReservations(user.id, at)
      .filter((r) => r.roomId === room.id && isCurrentOrUpcoming(r, at))
      .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));

    el.myBookingsCard.hidden = mine.length === 0;
    setHTML(el.myBookings, mine.map((r) => reservationCard(r, at, { showRoom: false })).join(''));
  }

  function renderFoundItems() {
    const items = getFoundItems(room.id).slice(0, MAX_FOUND_ITEMS_SHOWN);
    setHTML(el.foundList, items.length
      ? `<h3 class="found-list-title">Recently reported here</h3>
         <ul class="found-list">
           ${items.map((item) => `
             <li>
               <strong>${esc(item.description)}</strong>
               <span class="muted">${esc(formatDayLabel(new Date(item.reportedAt), now()))} ${formatTime(new Date(item.reportedAt))}
                 ${item.location ? ` · ${esc(item.location)}` : ''} · ${esc(item.handedTo)}</span>
             </li>`).join('')}
         </ul>`
      : '');
  }

  function update() {
    const at = now();
    const statusIndex = buildStatusIndex(at);
    const info = statusIndex.get(room.id);
    const dayReservations = getRoomReservationsForDay(room.id, state.day, at);

    setHTML(el.badge, statusBadge(info.status));
    el.badge.title = ROOM_STATUS[info.status].description;
    setHTML(el.statusText, esc(describeStatus(info)));

    renderNow(info, at);
    renderMyBookings(at);
    renderDayTabs(at);
    if (room.bookable) renderForm(dayReservations, at);
    setHTML(el.schedule, scheduleGrid(state.day, dayReservations, at, {
      userId: user.id,
      selection: state.selection,
      readOnly: !room.bookable,
    }));
    setHTML(el.floorplan, floorPlanSVG(floor, statusIndex, {
      highlightId: room.id,
      title: `${room.label} on ${building.name}, ${floor.label}`,
    }));
    renderFoundItems();
  }

  function handleAction(action, id) {
    let result;
    let message;
    if (action === 'cancel') {
      if (!window.confirm('Cancel this reservation?')) return;
      result = cancelReservation(id);
      message = 'Reservation cancelled.';
    } else if (action === 'check-in') {
      result = checkIn(id);
      message = 'Checked in. Enjoy the room!';
    } else {
      result = quickBook(room.id, { title: action === 'claim' ? 'Claimed ghost room' : 'Booking' });
      message = result.ok && `${room.label} is yours until ${formatTime(new Date(result.reservation.end))}. ` +
        `Check in within ${BOOKING_RULES.noShowGraceMinutes} min.`;
    }
    showToast(result.ok ? message : result.error, result.ok ? 'success' : 'error');
    notifyLive();
  }

  root.addEventListener('click', (event) => {
    const dayButton = event.target.closest('[data-day]');
    if (dayButton) {
      state.day = days.find((d) => dateKey(d) === dayButton.dataset.day) ?? state.day;
      state.selection = null;
      if (el.bookingError) setError(el.bookingError, null);
      update();
      return;
    }

    const slotButton = event.target.closest('[data-slot-start]');
    if (slotButton) {
      state.selection = { start: new Date(slotButton.dataset.slotStart), end: null };
      setError(el.bookingError, null);
      update();
      el.form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }

    const actionButton = event.target.closest('[data-action]');
    if (actionButton) handleAction(actionButton.dataset.action, actionButton.dataset.id);
  });

  if (room.bookable) {
    el.start.addEventListener('change', () => {
      state.selection = { start: new Date(el.start.value), end: state.selection?.end ?? null };
      update();
    });

    el.end.addEventListener('change', () => {
      state.selection = { ...state.selection, end: new Date(el.end.value) };
      update();
    });

    el.form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!state.selection) return;

      const { start, end } = state.selection;
      const result = createReservation({ roomId: room.id, start, end, title: el.title.value });
      if (!result.ok) {
        setError(el.bookingError, result.error);
        return;
      }

      setError(el.bookingError, null);
      el.title.value = '';
      state.selection = null;
      showToast(`Booked ${room.label}, ${formatDayLabel(start, now())} ${formatTime(start)}–${formatTime(end)}.`, 'success');
      notifyLive();
      el.myBookingsCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }

  el.foundForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const field = (name) => el.foundForm.elements.namedItem(name).value;
    const result = reportFoundItem({
      roomId: room.id,
      description: field('description'),
      location: field('location'),
      handedTo: field('handedTo'),
    });
    if (!result.ok) {
      setError(el.foundError, result.error);
      return;
    }
    setError(el.foundError, null);
    el.foundForm.reset();
    showToast('Thanks! The found item was reported.', 'success');
    update();
  });

  update();
  return onLiveUpdate(update);
}
