import { BOOKING_RULES, FEATURES, STATUS_ORDER } from '../config.js';
import { BUILDINGS, getBuilding } from '../data/campus.js';
import { openBookingDialog } from '../components/bookingDialog.js';
import { floorPlanSVG } from '../components/floorPlan.js';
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

function buildingTab(b, selected, statusIndex) {
  const rooms = b.floors.flatMap((f) => f.rooms);
  const counts = countStatuses(rooms, statusIndex);
  const available = counts.free + counts.ghosted;
  const bar = STATUS_ORDER.filter((s) => counts[s])
    .map((s) => `<i class="bar-${s}" style="flex:${counts[s]}"></i>`)
    .join('');
  return `
    <a class="map-building${selected ? ' is-selected' : ''}" href="#/map?b=${b.code}" aria-current="${selected}">
      <span class="map-building-code">${esc(b.code)}</span>
      <span class="map-building-text">
        <strong>${esc(b.description.split(' · ')[0])}</strong>
        <span>${available} of ${rooms.length} free</span>
      </span>
      <span class="map-building-bar" aria-hidden="true">${bar}</span>
    </a>`;
}

export function renderMapView(container, { query }) {
  const { building, floor } = resolveSelection(query);
  const root = createViewRoot(container, 'view view-map');

  root.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Campus map</h1>
        <p class="muted"><span class="live-dot" aria-hidden="true"></span>Live · <span data-updated></span></p>
      </div>
    </div>

    <nav class="map-buildings" aria-label="Building" data-buildings${BUILDINGS.length > 1 ? '' : ' hidden'}></nav>

    <section class="card map-card" aria-labelledby="floor-title">
      <div class="map-card-head">
        <h2 id="floor-title">${esc(building.name)}</h2>
        ${building.floors.length > 1 ? `
          <div class="map-floors" role="group" aria-label="Floor">
            ${building.floors.map((f) => `
              <a href="#/map?b=${building.code}&f=${f.level}" aria-current="${f === floor}">${esc(f.label)}</a>`).join('')}
          </div>` : `<span class="muted">${esc(floor.label)}</span>`}
      </div>
      <div class="legend" data-legend></div>
      <div class="floorplan-scroll" data-floorplan></div>
      <p class="map-tip muted">
        Tap a room to see it and book it. <strong>Ghosted</strong> means nobody checked in within
        ${BOOKING_RULES.noShowGraceLabel} – the room is free to use.
        ${FEATURES.lostAndFound ? `<span class="map-lost-swatch" aria-hidden="true"></span> A pink ring marks a room where
        found items were reported (hover for details, see <a href="#/lost">Lost &amp; found</a>).` : ''}
      </p>
    </section>`;

  const el = {
    updated: root.querySelector('[data-updated]'),
    buildings: root.querySelector('[data-buildings]'),
    legend: root.querySelector('[data-legend]'),
    floorplan: root.querySelector('[data-floorplan]'),
  };

  function update() {
    const at = now();
    const statusIndex = buildStatusIndex(at);

    setHTML(el.updated, formatTime(at));
    setHTML(el.buildings, BUILDINGS.map((b) => buildingTab(b, b === building, statusIndex)).join(''));
    setHTML(el.legend, statusLegend(countStatuses(floor.rooms, statusIndex), visibleStatuses));
    setHTML(el.floorplan, floorPlanSVG(floor, statusIndex, {
      visibleStatuses,
      title: `${building.name}, ${floor.label}`,
    }));
  }

  root.addEventListener('click', (event) => {
    // Tapping a room (on the plan or in the list) opens the booking popup instead of the room page.
    const roomLink = event.target.closest('a.fp-room, a.room-card');
    if (roomLink) {
      event.preventDefault();
      const id = decodeURIComponent(roomLink.getAttribute('href').replace('#/room/', ''));
      openBookingDialog(id);
      return;
    }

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
