/*
 * "Create reservation" step 1: choose a room. Step 2 (picking the time) happens on the room page.
 */
import { ROOM_STATUS, ROOM_TYPES } from '../config.js';
import { ALL_ROOMS, BUILDINGS, getBuilding, getFloor } from '../data/campus.js';
import { now } from '../services/clock.js';
import { onLiveUpdate } from '../services/live.js';
import { buildStatusIndex } from '../services/roomStatus.js';
import { createViewRoot, esc, setHTML } from '../utils/dom.js';
import { formatTime } from '../utils/time.js';

const SEAT_OPTIONS = [0, 6, 12, 30];
const BOOKABLE_TYPES = Object.keys(ROOM_TYPES).filter((t) => t !== 'lecture');

function statusLine(info) {
  if (info.status === 'free' || info.status === 'ghosted') {
    return info.next ? `Free until ${formatTime(new Date(info.next.start))}` : 'Free for the rest of the day';
  }
  if (info.walkIn) return 'In use (walk-in after a no-show)';
  return `Busy until ${formatTime(new Date(info.reservation.end))}`;
}

function roomCard(room, info) {
  const building = getBuilding(room.buildingCode);
  const floor = getFloor(room.buildingCode, room.level);
  return `
    <a class="pick-card pick-card--${info.status}" href="#/room/${encodeURIComponent(room.id)}?from=book">
      <div class="pick-card-head">
        <strong>${esc(room.label)}</strong>
        <span class="badge badge--${info.status}">${esc(ROOM_STATUS[info.status].label)}</span>
      </div>
      <span class="muted">${esc(ROOM_TYPES[room.type])}</span>
      <div class="pick-card-facts">
        <span>${room.seats} seats</span>
        <span>${esc(building.code)} · ${esc(floor.label)}</span>
      </div>
      <span class="pick-card-status">${esc(statusLine(info))}</span>
      <span class="pick-card-cta">Choose →</span>
    </a>`;
}

export function renderBookView(container) {
  const root = createViewRoot(container, 'view view-book');
  const state = { q: '', building: '', type: '', seats: 0, freeOnly: false };
  const rooms = ALL_ROOMS.filter((r) => r.bookable);
  const buildings = BUILDINGS.filter((b) => rooms.some((r) => r.buildingCode === b.code));

  root.innerHTML = `
    <a class="back-link" href="#/home">← Home</a>
    <div class="page-header">
      <div>
        <ol class="steps" aria-label="Progress">
          <li class="is-current">Choose a room</li>
          <li>Pick a time</li>
          <li>Confirm</li>
        </ol>
        <h1>Create reservation</h1>
        <p class="muted">Pick the room that fits. You'll choose the time on the next screen.</p>
      </div>
    </div>

    <div class="card pick-filters">
      <label class="field pick-search">
        <span class="visually-hidden">Search rooms</span>
        <input type="search" data-q placeholder="Search a room, e.g. Study Room 2" autocomplete="off">
      </label>
      <div class="pick-quick">
        <div class="chip-group" role="group" aria-label="Building"${buildings.length > 1 ? '' : ' hidden'}>
          <button type="button" class="chip" data-building="" aria-current="true">All</button>
          ${buildings.map((b) => `<button type="button" class="chip" data-building="${b.code}">${esc(b.description.split(' · ')[0])}</button>`).join('')}
        </div>
        <label class="pick-toggle">
          <input type="checkbox" data-free-only>
          <span>Free right now</span>
        </label>
      </div>
      <details class="pick-more">
        <summary>More filters</summary>
        <div class="pick-filter-row">
        <label class="field">
          <span class="field-label">Type</span>
          <select data-type>
            <option value="">Any type</option>
            ${BOOKABLE_TYPES.map((t) => `<option value="${t}">${esc(ROOM_TYPES[t])}</option>`).join('')}
          </select>
        </label>
        <label class="field">
          <span class="field-label">Seats</span>
          <select data-seats>
            ${SEAT_OPTIONS.map((n) => `<option value="${n}">${n ? `${n}+ seats` : 'Any size'}</option>`).join('')}
          </select>
        </label>
        </div>
      </details>
    </div>

    <p class="muted pick-count" data-count></p>
    <div data-results></div>`;

  const el = {
    results: root.querySelector('[data-results]'),
    count: root.querySelector('[data-count]'),
  };

  function update() {
    const index = buildStatusIndex(now());
    const q = state.q.toLowerCase();
    const list = rooms.filter((room) => {
      const info = index.get(room.id);
      if (state.building && room.buildingCode !== state.building) return false;
      if (state.type && room.type !== state.type) return false;
      if (room.seats < state.seats) return false;
      if (state.freeOnly && info.status !== 'free' && info.status !== 'ghosted') return false;
      if (q && !`${room.label} ${room.name} ${ROOM_TYPES[room.type]}`.toLowerCase().includes(q)) return false;
      return true;
    });

    setHTML(el.count, `${list.length} room${list.length === 1 ? '' : 's'}`);
    if (!list.length) {
      setHTML(el.results, '<div class="card home-empty"><p class="muted">No rooms match. Try fewer filters.</p></div>');
      return;
    }

    // One section per building, so the list reads like the campus.
    setHTML(el.results, buildings
      .map((b) => {
        const inBuilding = list.filter((r) => r.buildingCode === b.code);
        if (!inBuilding.length) return '';
        return `
          <section class="pick-group">
            <h2 class="pick-group-title">${esc(b.name)} <span class="muted">· ${esc(b.description.split(' · ')[0])}</span></h2>
            <div class="pick-grid">${inBuilding.map((room) => roomCard(room, index.get(room.id))).join('')}</div>
          </section>`;
      })
      .join(''));
  }

  root.addEventListener('input', (event) => {
    const t = event.target;
    if (t.matches('[data-q]')) state.q = t.value.trim();
    else if (t.matches('[data-type]')) state.type = t.value;
    else if (t.matches('[data-seats]')) state.seats = Number(t.value);
    else if (t.matches('[data-free-only]')) state.freeOnly = t.checked;
    else return;
    update();
  });

  root.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-building]');
    if (!chip) return;
    state.building = chip.dataset.building;
    for (const c of root.querySelectorAll('[data-building]')) c.setAttribute('aria-current', String(c === chip));
    update();
  });

  update();
  return onLiveUpdate(update);
}
