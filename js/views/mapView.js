import { BOOKING_RULES, STATUS_ORDER } from '../config.js';
import { BUILDINGS, getBuilding } from '../data/campus.js';
import { campusOverviewSVG } from '../components/campusOverview.js';
import { floorPlanSVG } from '../components/floorPlan.js';
import { roomCard } from '../components/roomCard.js';
import { statusLegend } from '../components/status.js';
import { now } from '../services/clock.js';
import { onLiveUpdate } from '../services/live.js';
import { buildStatusIndex, countStatuses } from '../services/roomStatus.js';
import { createViewRoot, esc, setHTML } from '../utils/dom.js';
import { formatTime } from '../utils/time.js';

// Kept at module level so the status filter survives switching buildings/floors.
const visibleStatuses = new Set(STATUS_ORDER);

function resolveSelection(query) {
  const building = getBuilding(query.b) ?? BUILDINGS[0];
  const floor = building.floors.find((f) => String(f.level) === query.f) ?? building.floors[0];
  return { building, floor };
}

export function renderMapView(container, { query }) {
  const { building, floor } = resolveSelection(query);
  const root = createViewRoot(container, 'view view-map');

  root.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Campus overview</h1>
        <p class="muted">Live room status · updated <span data-updated></span></p>
      </div>
    </div>

    <div class="map-layout">
      <section class="card" aria-labelledby="campus-title">
        <h2 class="card-title" id="campus-title">Campus</h2>
        <div data-campus></div>
        <p class="muted card-footnote">Select a building to see its floor plan. Simulated layout.</p>
      </section>

      <section class="card" aria-labelledby="floor-title">
        <div class="floor-toolbar">
          <div class="chip-group" role="group" aria-label="Building">
            ${BUILDINGS.map((b) => `
              <a class="chip" href="#/map?b=${b.code}" aria-current="${b === building}" title="${esc(b.name)}">
                ${esc(b.code)} · ${esc(b.name)}
              </a>`).join('')}
          </div>
          <div class="segmented" role="group" aria-label="Floor">
            ${building.floors.map((f) => `
              <a href="#/map?b=${building.code}&f=${f.level}" aria-current="${f === floor}" title="${esc(f.label)}">
                ${esc(f.shortLabel)}
              </a>`).join('')}
          </div>
        </div>

        <h2 class="card-title" id="floor-title">${esc(building.name)} · ${esc(floor.label)}</h2>
        <div class="legend" data-legend></div>
        <div class="floorplan-scroll" data-floorplan></div>
      </section>
    </div>

    <div class="notice section" role="note">
      <strong>Ghosted rooms:</strong>
      <span>
        A booking is cancelled automatically if nobody checks in within
        ${BOOKING_RULES.noShowGraceMinutes} minutes of its start. The room is then shown as
        <em>ghosted</em> and is free to use.
      </span>
    </div>

    <section class="section" aria-labelledby="rooms-title">
      <h2 id="rooms-title">Rooms on this floor</h2>
      <div class="room-list" data-room-list></div>
    </section>`;

  const el = {
    updated: root.querySelector('[data-updated]'),
    campus: root.querySelector('[data-campus]'),
    legend: root.querySelector('[data-legend]'),
    floorplan: root.querySelector('[data-floorplan]'),
    roomList: root.querySelector('[data-room-list]'),
  };

  function update() {
    const at = now();
    const statusIndex = buildStatusIndex(at);
    const visibleRooms = floor.rooms.filter((r) => visibleStatuses.has(statusIndex.get(r.id).status));

    setHTML(el.updated, formatTime(at));
    setHTML(el.campus, campusOverviewSVG(BUILDINGS, statusIndex, building.code));
    setHTML(el.legend, statusLegend(countStatuses(floor.rooms, statusIndex), visibleStatuses));
    setHTML(el.floorplan, floorPlanSVG(floor, statusIndex, {
      visibleStatuses,
      title: `${building.name}, ${floor.label}`,
    }));
    setHTML(el.roomList, visibleRooms.length
      ? visibleRooms.map((room) => roomCard(room, statusIndex.get(room.id))).join('')
      : '<p class="empty-state">No rooms match the selected statuses.</p>');
  }

  root.addEventListener('click', (event) => {
    const toggle = event.target.closest('[data-toggle-status]');
    if (!toggle) return;
    const status = toggle.dataset.toggleStatus;
    if (visibleStatuses.has(status)) visibleStatuses.delete(status);
    else visibleStatuses.add(status);
    update();
  });

  update();
  return onLiveUpdate(update);
}
