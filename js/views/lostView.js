import { BUILDINGS, getBuilding, getFloor, getRoom } from '../data/campus.js';
import { now } from '../services/clock.js';
import { getFoundItems } from '../services/foundItems.js';
import { onLiveUpdate } from '../services/live.js';
import { createViewRoot, esc, setHTML } from '../utils/dom.js';
import { formatDayLabel, formatTime } from '../utils/time.js';

function itemCard(item, at) {
  const room = getRoom(item.roomId);
  const where = room
    ? `<a href="#/room/${encodeURIComponent(room.id)}">${esc(room.label)}</a> · ${esc(getBuilding(room.buildingCode).name)}, ${esc(getFloor(room.buildingCode, room.level).label)}`
    : esc(item.roomId);
  const reported = new Date(item.reportedAt);

  return `
    <article class="lost-card">
      <div class="lost-card-head">
        <strong>${esc(item.description)}</strong>
        <span class="badge badge--${item.source === 'board' ? 'info' : 'neutral'}">${item.source === 'board' ? 'Door screen' : 'App'}</span>
      </div>
      <div>${where}${item.location ? ` · ${esc(item.location)}` : ''}</div>
      <div class="muted">${esc(formatDayLabel(reported, at))} ${formatTime(reported)} · ${esc(item.handedTo)}</div>
    </article>`;
}

export function renderLostView(container) {
  const root = createViewRoot(container, 'view view-lost');
  const state = { search: '', building: '' };

  root.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Lost &amp; found</h1>
        <p class="muted">Items reported in rooms, from the app and from door screens.</p>
      </div>
    </div>

    <div class="filters">
      <label class="field">
        <span class="field-label">Search</span>
        <input type="search" data-search placeholder="e.g. umbrella, keys, Z.1.08" autocomplete="off">
      </label>
      <label class="field">
        <span class="field-label">Building</span>
        <select data-building>
          <option value="">All buildings</option>
          ${BUILDINGS.map((b) => `<option value="${b.code}">${b.code} · ${esc(b.name)}</option>`).join('')}
        </select>
      </label>
    </div>

    <div class="lost-list" data-list></div>
    <p class="muted section">Found something? Report it on the room page or tap “Report lost item” on the door screen.</p>`;

  const list = root.querySelector('[data-list]');

  function update() {
    const at = now();
    const term = state.search.trim().toLowerCase();
    const items = getFoundItems().filter((item) => {
      const room = getRoom(item.roomId);
      if (state.building && room?.buildingCode !== state.building) return false;
      if (!term) return true;
      return [item.description, item.location, item.roomId, room?.label].some((v) => v?.toLowerCase().includes(term));
    });

    setHTML(list, items.length
      ? items.map((item) => itemCard(item, at)).join('')
      : `<div class="card empty-state">${term || state.building ? 'No items match your search.' : 'No items reported yet.'}</div>`);
  }

  root.querySelector('[data-search]').addEventListener('input', (event) => {
    state.search = event.target.value;
    update();
  });
  root.querySelector('[data-building]').addEventListener('change', (event) => {
    state.building = event.target.value;
    update();
  });

  update();
  return onLiveUpdate(update);
}
