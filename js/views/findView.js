import { BOOKING_RULES, ROOM_TYPES } from '../config.js';
import { ALL_ROOMS, BUILDINGS, getBuilding, getRoom } from '../data/campus.js';
import { showToast } from '../components/toast.js';
import { now } from '../services/clock.js';
import { notifyLive, onLiveUpdate } from '../services/live.js';
import { locate } from '../services/geoLocation.js';
import {
  campusPlanUrl,
  clearLocation,
  describeDistance,
  describeLocation,
  getLocation,
  setLocation,
} from '../services/location.js';
import { quickBook } from '../services/reservations.js';
import { findFreeRooms } from '../services/roomFinder.js';
import { createViewRoot, esc, setHTML } from '../utils/dom.js';
import { atTime, formatTime } from '../utils/time.js';

const BOOKABLE_ROOMS = ALL_ROOMS.filter((r) => r.bookable);
const TYPE_CHIPS = [['', 'All'], ['study', 'Study'], ['seminar', 'Seminar'], ['meeting', 'Meeting'], ['lab', 'Lab']]
  .filter(([type]) => !type || BOOKABLE_ROOMS.some((r) => r.type === type));
const SEAT_CHIPS = [[0, 'Any'], [4, '4+'], [8, '8+'], [20, '20+'], [40, '40+']];
const DURATION_CHIPS = [[0, 'Any'], [60, '1 h+'], [120, '2 h+'], [180, '3 h+']];
const BUILDING_CHIPS = [['', 'All'], ...BUILDINGS
  .filter((b) => b.floors.some((f) => f.rooms.some((r) => r.bookable)))
  .map((b) => [b.code, b.description.split(' · ')[0]])];
const EQUIPMENT = [...new Set(BOOKABLE_ROOMS.flatMap((r) => r.equipment))].sort();

const DEFAULTS = () => ({ type: '', seats: 0, building: '', minFree: 0, accessible: false, equipment: new Set() });

const gpsIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="7.5"/></svg>';

const kmOrM = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`);

// Message under the header after "Use my location" (null = nothing to say).
function geoNotice(geo, buildingChips) {
  if (!geo || geo.status === 'campus' || geo.status === 'locating') return null;
  const heading = `<div class="chip-group">${buildingChips}</div>`;
  const text = {
    away: `You're not on campus${geo.simulated ? ' (simulated)' : ''} – about ${kmOrM(geo.metersFromCampus)} away, so rooms are listed in the normal order. Heading over? Pick where you'll arrive:`,
    denied: 'Location access is blocked for this site. Allow it in your browser settings, or pick a building:',
    unavailable: "Couldn't get your position. Try again, or pick a building:",
    unsupported: "This browser can't share a location. Pick a building:",
    insecure: 'Location only works on a secure (https) page. Pick a building:',
  }[geo.status];
  return `<p>${esc(text)}</p>${heading}`;
}

const navIcon ='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>';

function chips(name, options, selected) {
  return options.map(([value, label]) => `
    <button type="button" class="chip" data-chip="${name}" data-value="${esc(String(value))}"
            aria-pressed="${String(value) === String(selected)}">${esc(label)}</button>`).join('');
}

function walkText(distance) {
  return distance ? describeDistance(distance).split(' · ').pop() : '';
}

function resultCard({ room, until, ghost, distance }) {
  const href = `#/room/${encodeURIComponent(room.id)}`;
  const facts = [`Free until ${formatTime(until)}`, walkText(distance)].filter(Boolean).join(' · ');
  // Ghost rooms are not claimed: whoever walks in first has the room (the sensor marks it "In use").
  const action = ghost
    ? '<span class="find-walkin">Just walk in</span>'
    : `<button type="button" class="btn btn--small" data-book-now="${esc(room.id)}">Book now</button>`;

  return `
    <article class="find-card${ghost ? ' find-card--ghost' : ''}">
      <div class="find-card-top">
        <a class="find-card-title" href="${href}">${esc(room.label)}</a>
        <span class="find-status find-status--${ghost ? 'ghosted' : 'free'}">${ghost ? 'Released' : 'Free'}</span>
      </div>
      <p class="find-card-meta">${esc(ROOM_TYPES[room.type])} · ${room.seats} seats</p>
      <div class="find-card-bottom">
        <span class="find-card-facts">${esc(facts)}</span>
        <div class="find-card-actions">
          ${action}
          <a class="btn btn--ghost btn--icon" href="${campusPlanUrl(room)}" target="_blank" rel="noopener"
             aria-label="Directions to ${esc(room.label)}" title="Directions">${navIcon}</a>
        </div>
      </div>
    </article>`;
}

export function renderFindView(container, { query }) {
  // Scanning the QR code on a door screen opens "#/find?from=<room>" and sets the location to that room.
  const fromRoom = query.from && getRoom(query.from);
  if (fromRoom) setLocation({ buildingCode: fromRoom.buildingCode, level: fromRoom.level, roomId: fromRoom.id, source: 'qr' });

  const root = createViewRoot(container, 'view view-find');
  // geo: result of the last "Use my location" (null until used; not part of the filters).
  const state = { ...DEFAULTS(), draft: null, geo: null };

  root.innerHTML = `
    <div class="page-header find-header">
      <div>
        <h1>Free right now</h1>
        <p class="muted" data-summary></p>
      </div>
      <div class="find-location" data-location></div>
    </div>

    <div class="find-geo-notice" data-geo-notice hidden></div>

    <section class="card find-filters" aria-label="Filters" data-filters></section>

    <div class="find-results" data-results></div>

    <p class="muted find-plan-hint">Need a room later? <a href="#/book">Create a reservation</a> instead.</p>`;

  const el = {
    summary: root.querySelector('[data-summary]'),
    location: root.querySelector('[data-location]'),
    geoNotice: root.querySelector('[data-geo-notice]'),
    filters: root.querySelector('[data-filters]'),
    results: root.querySelector('[data-results]'),
  };

  const moreCount = () => (state.minFree ? 1 : 0) + (state.accessible ? 1 : 0) + state.equipment.size;
  const activeCount = () => (state.type ? 1 : 0) + (state.seats ? 1 : 0) + (state.building ? 1 : 0) + moreCount();

  function renderFilters() {
    const more = moreCount();
    const wasOpen = el.filters.querySelector('details')?.open ?? false;
    setHTML(el.filters, `
      <div class="find-filter-row">
        <span class="find-filter-label">Type</span>
        <div class="chip-group" role="group" aria-label="Room type">${chips('type', TYPE_CHIPS, state.type)}</div>
      </div>
      <div class="find-filter-row">
        <span class="find-filter-label">Seats</span>
        <div class="chip-group" role="group" aria-label="Seats">${chips('seats', SEAT_CHIPS, state.seats)}</div>
      </div>
      ${BUILDING_CHIPS.length > 2 ? `<div class="find-filter-row">
        <span class="find-filter-label">Building</span>
        <div class="chip-group" role="group" aria-label="Building">${chips('building', BUILDING_CHIPS, state.building)}</div>
      </div>` : ''}
      <details class="find-more"${wasOpen ? ' open' : ''}>
        <summary>More filters${more ? ` <span class="find-more-count">${more}</span>` : ''}</summary>
        <div class="find-filter-row">
          <span class="find-filter-label">Free for</span>
          <div class="chip-group" role="group" aria-label="Free for at least">${chips('minFree', DURATION_CHIPS, state.minFree)}</div>
        </div>
        <div class="find-filter-row">
          <span class="find-filter-label">Equipment</span>
          <div class="chip-group" role="group" aria-label="Equipment">
            ${EQUIPMENT.map((item) => `
              <button type="button" class="chip" data-equipment="${esc(item)}"
                      aria-pressed="${state.equipment.has(item)}">${esc(item)}</button>`).join('')}
          </div>
        </div>
        <div class="find-filter-row">
          <span class="find-filter-label">Access</span>
          <div class="chip-group">
            <button type="button" class="chip" data-accessible aria-pressed="${state.accessible}">Step-free access</button>
          </div>
        </div>
      </details>
      ${activeCount() ? '<button type="button" class="find-clear" data-clear>Clear all filters</button>' : ''}`);
  }

  function renderLocation() {
    const loc = getLocation();

    if (state.draft) {
      const building = getBuilding(state.draft.buildingCode);
      setHTML(el.location, `
        <div class="location-edit">
          <select data-draft="building" aria-label="Building">
            ${BUILDINGS.map((b) => `<option value="${b.code}"${b === building ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}
          </select>
          <select data-draft="level" aria-label="Floor">
            ${building.floors.map((f) => `<option value="${f.level}"${f.level === state.draft.level ? ' selected' : ''}>${esc(f.label)}</option>`).join('')}
          </select>
          <button type="button" class="btn btn--small" data-loc="save">Save</button>
          <button type="button" class="btn btn--ghost btn--small" data-loc="cancel">Cancel</button>
        </div>`);
      return;
    }

    const locating = state.geo?.status === 'locating';
    const gpsButton = `
      <button type="button" class="btn btn--small${loc ? ' btn--ghost' : ''}" data-loc="gps"${locating ? ' disabled' : ''}>
        <span class="btn-icon">${gpsIcon}</span>${locating ? 'Locating…' : loc?.source === 'gps' ? 'Update' : 'Use my location'}
      </button>`;
    const accuracy = loc?.source === 'gps' && state.geo?.accuracy ? ` title="GPS accuracy about ${state.geo.accuracy} m"` : '';

    setHTML(el.location, `
      <div class="find-location-row">
        ${loc
          ? `<button type="button" class="find-location-btn" data-loc="edit"${accuracy}>${navIcon}
               <span>Near <strong>${esc(describeLocation(loc))}</strong></span></button>`
          : '<button type="button" class="find-location-link" data-loc="edit">Choose building</button>'}
        ${gpsButton}
      </div>`);

    const buildingChips = BUILDING_CHIPS.filter(([code]) => code)
      .map(([code, label]) => `<button type="button" class="chip" data-heading="${code}">${esc(label)}</button>`).join('');
    const notice = geoNotice(state.geo, buildingChips);
    el.geoNotice.hidden = !notice;
    setHTML(el.geoNotice, notice ?? '');
  }

  async function useMyLocation() {
    state.geo = { status: 'locating' };
    state.draft = null;
    update();
    const result = await locate();
    state.geo = result;
    if (result.status === 'campus') {
      const building = getBuilding(result.buildingCode);
      setLocation({ buildingCode: building.code, level: building.floors[0].level, point: result.point, source: 'gps' });
    } else if (result.status === 'away' && getLocation()?.source === 'gps') {
      clearLocation(); // an old on-campus GPS fix no longer applies
    }
    update();
  }

  function matches({ room, minutesFree }) {
    if (state.type && room.type !== state.type) return false;
    if (state.minFree && minutesFree < state.minFree) return false;
    if (state.accessible && !room.accessible) return false;
    for (const item of state.equipment) if (!room.equipment.includes(item)) return false;
    return true;
  }

  function update() {
    const at = now();
    renderLocation();
    renderFilters();

    const results = findFreeRooms({
      at,
      start: at,
      location: getLocation(),
      minSeats: state.seats,
      buildingCode: state.building,
    }).filter(matches);
    const ghosts = results.filter((r) => r.ghost).length;
    const closed = at < atTime(at, BOOKING_RULES.openHour) || at >= atTime(at, BOOKING_RULES.closeHour);

    setHTML(el.summary, closed
      ? `Rooms can be used ${BOOKING_RULES.openHour}:00–${BOOKING_RULES.closeHour}:00.`
      : `${results.length} room${results.length === 1 ? '' : 's'} free` +
        (ghosts ? ` · ${ghosts} released from no-shows` : ''));

    setHTML(el.results, results.length
      ? results.map(resultCard).join('')
      : `<div class="card empty-state">${closed
        ? 'The campus is closed right now. <a href="#/book">Book for later</a>.'
        : `No free rooms match these filters.${activeCount() ? ' <button type="button" class="find-clear" data-clear>Clear all filters</button>' : ''}`}</div>`);
  }

  root.addEventListener('change', (event) => {
    const draft = event.target.dataset.draft;
    if (draft === 'building') state.draft = { buildingCode: event.target.value, level: getBuilding(event.target.value).floors[0].level };
    if (draft === 'level') state.draft.level = Number(event.target.value);
    update();
  });

  root.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-chip]');
    if (chip) {
      const { chip: name, value } = chip.dataset;
      state[name] = name === 'seats' || name === 'minFree' ? Number(value) : value;
      return update();
    }

    const equipment = event.target.closest('[data-equipment]');
    if (equipment) {
      const item = equipment.dataset.equipment;
      if (state.equipment.has(item)) state.equipment.delete(item);
      else state.equipment.add(item);
      return update();
    }

    if (event.target.closest('[data-accessible]')) {
      state.accessible = !state.accessible;
      return update();
    }

    if (event.target.closest('[data-clear]')) {
      Object.assign(state, DEFAULTS());
      return update();
    }

    const heading = event.target.closest('[data-heading]');
    if (heading) {
      const building = getBuilding(heading.dataset.heading);
      setLocation({ buildingCode: building.code, level: building.floors[0].level, source: 'manual' });
      state.geo = null;
      return update();
    }

    const locButton = event.target.closest('[data-loc]');
    if (locButton) {
      const action = locButton.dataset.loc;
      if (action === 'gps') return useMyLocation();
      if (action === 'edit') {
        const loc = getLocation();
        state.draft = { buildingCode: loc?.buildingCode ?? BUILDINGS[0].code, level: loc?.level ?? 0 };
      }
      if (action === 'save') {
        setLocation({ ...state.draft, source: 'manual' });
        state.draft = null;
        state.geo = null;
      }
      if (action === 'cancel') state.draft = null;
      return update();
    }

    const bookButton = event.target.closest('[data-book-now]');
    if (bookButton) {
      const room = getRoom(bookButton.dataset.bookNow);
      const result = quickBook(room.id, { title: 'Booked from Find a room' });
      if (result.ok) {
        const r = result.reservation;
        showToast(`${room.label} is yours until ${formatTime(new Date(r.end))}. Check in within ${BOOKING_RULES.noShowGraceLabel}.`, 'success');
      } else {
        showToast(result.error, 'error');
      }
      notifyLive();
    }
  });

  update();
  return onLiveUpdate(update);
}
