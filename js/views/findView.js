import { BOOKING_RULES, ROOM_TYPES } from '../config.js';
import { BUILDINGS, getBuilding, getFloor, getRoom } from '../data/campus.js';
import { showToast } from '../components/toast.js';
import { daySlots } from '../services/bookingRules.js';
import { now } from '../services/clock.js';
import { notifyLive, onLiveUpdate } from '../services/live.js';
import {
  campusPlanUrl,
  describeDistance,
  describeLocation,
  getLocation,
  locateNearestBuilding,
  setLocation,
} from '../services/location.js';
import { quickBook } from '../services/reservations.js';
import { findFreeRooms } from '../services/roomFinder.js';
import { createViewRoot, esc, setHTML } from '../utils/dom.js';
import { atTime, dateKey, formatDuration, formatTime } from '../utils/time.js';

const SEAT_OPTIONS = [0, 2, 6, 20, 40];
const OFF_CAMPUS_KM = 1;

function upcomingStarts(at) {
  return daySlots(at).map((s) => s.start).filter((start) => start > at);
}

function resultCard(result, isNow, start) {
  const { room, until, minutesFree, ghost, distance } = result;
  const building = getBuilding(room.buildingCode);
  const floor = getFloor(room.buildingCode, room.level);
  const badge = ghost
    ? '<span class="badge badge--ghosted">Ghost booking · free</span>'
    : '<span class="badge badge--free">Free</span>';

  const bookAction = isNow
    ? `<button type="button" class="btn${ghost ? ' btn--ghosted' : ''}" data-book-now="${esc(room.id)}">${ghost ? 'Claim now' : 'Book now'}</button>`
    : `<a class="btn" href="#/room/${encodeURIComponent(room.id)}?day=${dateKey(start)}&start=${encodeURIComponent(start.toISOString())}">Book</a>`;

  return `
    <article class="find-card${ghost ? ' find-card--ghost' : ''}">
      <div class="find-card-main">
        <div class="find-card-head">
          <a class="find-card-title" href="#/room/${encodeURIComponent(room.id)}">${esc(room.label)}</a>
          ${badge}
        </div>
        <div class="muted">${esc(ROOM_TYPES[room.type])} · ${room.seats} seats · ${esc(building.name)}, ${esc(floor.label)}</div>
        <div class="find-card-facts">
          <span>Free until <strong>${formatTime(until)}</strong> (${formatDuration(minutesFree)})</span>
          ${distance ? `<span>${esc(describeDistance(distance))}</span>` : ''}
        </div>
      </div>
      <div class="find-card-actions">
        ${bookAction}
        <a class="btn btn--ghost" href="${campusPlanUrl(room)}" target="_blank" rel="noopener">Navigate</a>
      </div>
    </article>`;
}

export function renderFindView(container, { query }) {
  // Scanning the QR code on a door screen opens "#/find?from=<room>" and sets the location to that room.
  const fromRoom = query.from && getRoom(query.from);
  if (fromRoom) setLocation({ buildingCode: fromRoom.buildingCode, level: fromRoom.level, roomId: fromRoom.id, source: 'qr' });

  const root = createViewRoot(container, 'view view-find');
  const state = { start: 'now', seats: 0, building: '', draft: null, locating: false };

  root.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Find a free room</h1>
        <p class="muted" data-summary></p>
      </div>
    </div>

    <section class="card location-bar" aria-label="Your location" data-location></section>

    <div class="filters">
      <label class="field">
        <span class="field-label">When</span>
        <select data-filter="start"></select>
      </label>
      <label class="field">
        <span class="field-label">Seats</span>
        <select data-filter="seats">
          ${SEAT_OPTIONS.map((n) => `<option value="${n}">${n ? `${n}+` : 'Any'}</option>`).join('')}
        </select>
      </label>
      <label class="field">
        <span class="field-label">Building</span>
        <select data-filter="building">
          <option value="">All buildings</option>
          ${BUILDINGS.map((b) => `<option value="${b.code}">${b.code} · ${esc(b.name)}</option>`).join('')}
        </select>
      </label>
    </div>

    <div class="find-results" data-results></div>`;

  const el = {
    summary: root.querySelector('[data-summary]'),
    location: root.querySelector('[data-location]'),
    start: root.querySelector('[data-filter="start"]'),
    results: root.querySelector('[data-results]'),
  };

  function renderLocation() {
    const loc = getLocation();

    if (state.draft) {
      const building = getBuilding(state.draft.buildingCode);
      setHTML(el.location, `
        <div class="location-edit">
          <label class="field">
            <span class="field-label">Building</span>
            <select data-draft="building">
              ${BUILDINGS.map((b) => `<option value="${b.code}"${b === building ? ' selected' : ''}>${b.code} · ${esc(b.name)}</option>`).join('')}
            </select>
          </label>
          <label class="field">
            <span class="field-label">Floor</span>
            <select data-draft="level">
              ${building.floors.map((f) => `<option value="${f.level}"${f.level === state.draft.level ? ' selected' : ''}>${esc(f.label)}</option>`).join('')}
            </select>
          </label>
          <div class="location-actions">
            <button type="button" class="btn" data-loc="save">Save</button>
            <button type="button" class="btn btn--ghost" data-loc="cancel">Cancel</button>
          </div>
        </div>`);
      return;
    }

    const gpsLabel = state.locating ? 'Locating…' : 'Use GPS';
    setHTML(el.location, `
      <div class="location-text">
        ${loc
          ? `<span class="field-label">You are at</span><strong>${esc(describeLocation(loc))}</strong>`
          : '<strong>Where are you?</strong><span class="muted">Set your location to see the nearest rooms first.</span>'}
      </div>
      <div class="location-actions">
        <button type="button" class="btn btn--ghost" data-loc="gps"${state.locating ? ' disabled' : ''}>${gpsLabel}</button>
        <button type="button" class="btn btn--ghost" data-loc="edit">${loc ? 'Change' : 'Choose building'}</button>
      </div>`);
  }

  function renderStartOptions(at) {
    const starts = upcomingStarts(at);
    if (state.start !== 'now' && !starts.some((s) => s.toISOString() === state.start)) state.start = 'now';
    setHTML(el.start, [
      `<option value="now"${state.start === 'now' ? ' selected' : ''}>Now</option>`,
      ...starts.map((s) => {
        const value = s.toISOString();
        return `<option value="${value}"${value === state.start ? ' selected' : ''}>Today ${formatTime(s)}</option>`;
      }),
    ].join(''));
  }

  function update() {
    const at = now();
    renderLocation();
    renderStartOptions(at);

    const isNow = state.start === 'now';
    const start = isNow ? at : new Date(state.start);
    const results = findFreeRooms({
      at,
      start,
      location: getLocation(),
      minSeats: state.seats,
      buildingCode: state.building,
    });
    const ghosts = results.filter((r) => r.ghost).length;
    const closed = isNow && (at < atTime(at, BOOKING_RULES.openHour) || at >= atTime(at, BOOKING_RULES.closeHour));

    setHTML(el.summary, closed
      ? `Rooms can be used ${BOOKING_RULES.openHour}:00–${BOOKING_RULES.closeHour}:00.`
      : `${results.length} room${results.length === 1 ? '' : 's'} free ${isNow ? 'right now' : `from ${formatTime(start)}`}` +
        (ghosts ? ` · <strong>${ghosts} ghost booking${ghosts === 1 ? '' : 's'} released</strong>` : ''));

    setHTML(el.results, results.length
      ? results.map((r) => resultCard(r, isNow, start)).join('')
      : `<div class="card empty-state">${closed ? 'The campus is closed right now. Pick a later time.' : 'No free rooms match. Try fewer seats or another building.'}</div>`);
  }

  async function useGps() {
    state.locating = true;
    update();
    try {
      const { building, km } = await locateNearestBuilding();
      setLocation({ buildingCode: building.code, level: 0, source: 'gps' });
      showToast(km > OFF_CAMPUS_KM
        ? `You seem to be off campus (${km.toFixed(1)} km). Showing distances from ${building.name}.`
        : `You are near ${building.name}. GPS can't tell the floor – change it if needed.`);
    } catch (error) {
      showToast(error.message, 'error');
    } finally {
      state.locating = false;
      update();
    }
  }

  root.addEventListener('change', (event) => {
    const filter = event.target.dataset.filter;
    if (filter === 'start') state.start = event.target.value;
    if (filter === 'seats') state.seats = Number(event.target.value);
    if (filter === 'building') state.building = event.target.value;

    const draft = event.target.dataset.draft;
    if (draft === 'building') state.draft = { buildingCode: event.target.value, level: getBuilding(event.target.value).floors[0].level };
    if (draft === 'level') state.draft.level = Number(event.target.value);
    update();
  });

  root.addEventListener('click', (event) => {
    const locButton = event.target.closest('[data-loc]');
    if (locButton) {
      const action = locButton.dataset.loc;
      if (action === 'gps') useGps();
      if (action === 'edit') {
        const loc = getLocation();
        state.draft = { buildingCode: loc?.buildingCode ?? BUILDINGS[0].code, level: loc?.level ?? 0 };
      }
      if (action === 'save') {
        setLocation({ ...state.draft, source: 'manual' });
        state.draft = null;
      }
      if (action === 'cancel') state.draft = null;
      update();
      return;
    }

    const bookButton = event.target.closest('[data-book-now]');
    if (bookButton) {
      const room = getRoom(bookButton.dataset.bookNow);
      const result = quickBook(room.id, { title: 'Booked from Find a room' });
      if (result.ok) {
        const r = result.reservation;
        showToast(`${room.label} is yours until ${formatTime(new Date(r.end))}. Check in within ${BOOKING_RULES.noShowGraceMinutes} min.`, 'success');
      } else {
        showToast(result.error, 'error');
      }
      notifyLive();
    }
  });

  update();
  return onLiveUpdate(update);
}
