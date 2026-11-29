import { BOOKING_RULES, FEATURES, ROOM_STATUS, STATUS_ORDER } from '../config.js';
import { BUILDINGS, getBuilding, getRoom } from '../data/campus.js';
import { openBookingDialog } from '../components/bookingDialog.js';
import { showToast } from '../components/toast.js';
import { floorPlanSVG } from '../components/floorPlan.js';
import { statusLegend } from '../components/status.js';
import { now } from '../services/clock.js';
import { formatDuration, getImpactToday } from '../services/impact.js';
import { onLiveUpdate } from '../services/live.js';
import { buildStatusIndex, countStatuses } from '../services/roomStatus.js';
import { createViewRoot, esc, setHTML } from '../utils/dom.js';
import { formatTime } from '../utils/time.js';

// The one status shown on its own (null = all). Module level, so it survives switching floors.
let filter = null;

// How booking really works (bookingDialog.js, reservationCard.js, reservations.js expireNoShows).
const HOW_TO_STEPS = [
  ['Choose a room', 'Green means free right now. Purple rooms are free too – nobody showed up.'],
  ['Choose a time slot', 'Click when you want to start, then drag to set how long you need it.'],
  ['Confirm your booking', 'Click the “Book” button and the room is yours.'],
];
function howToCard() {
  return `
    <section class="map-howto" aria-labelledby="howto-title" data-howto>
      <div class="map-howto-head">
        <h2 id="howto-title">Book a room in 3 steps</h2>
      </div>
      <ol>
        ${HOW_TO_STEPS.map(([title, text]) => `<li><strong>${title}</strong><span>${text}</span></li>`).join('')}
      </ol>
    </section>`;
}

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

    ${howToCard()}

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
      <p class="map-empty muted" data-empty hidden></p>
      <p class="map-tip muted">
        <span class="map-tip-dot" aria-hidden="true"></span><strong>Ghosted</strong> – someone booked this room but didn’t show up. You can book it right now.
      </p>
    </section>

    <section class="impact" aria-label="Impact today" data-impact></section>`;

  const el = {
    updated: root.querySelector('[data-updated]'),
    buildings: root.querySelector('[data-buildings]'),
    legend: root.querySelector('[data-legend]'),
    floorplan: root.querySelector('[data-floorplan]'),
    empty: root.querySelector('[data-empty]'),
    impact: root.querySelector('[data-impact]'),
  };

  // Rooms that just turned ghosted (nobody showed up): roomId -> time it happened.
  let lastStatus = null;
  const justReleased = new Map();
  const PULSE_MS = 8000;

  function detectReleases(statusIndex, at) {
    const fresh = [];
    for (const [roomId, info] of statusIndex) {
      if (lastStatus && info.status === 'ghosted' && lastStatus.get(roomId) === 'booked') fresh.push(roomId);
    }
    lastStatus = new Map([...statusIndex].map(([id, info]) => [id, info.status]));
    for (const id of fresh) {
      justReleased.set(id, at.getTime());
      const room = getRoom(id);
      showToast(`${room?.label ?? id} is ghosted – nobody showed up.`, 'ghosted', {
        duration: 9000,
        action: { label: 'Book it', onClick: () => openBookingDialog(id) },
      });
    }
    for (const [id, t] of justReleased) if (at.getTime() - t > PULSE_MS) justReleased.delete(id);
  }

  // Counts up from 0 the first time the numbers appear.
  let impactShown = false;
  function renderImpact(statusIndex, at) {
    const { released, minutesBack } = getImpactToday(at);
    const freeAgain = [...statusIndex.values()].filter((i) => i.status === 'ghosted').length;
    const stat = (value, label, text = value) => `
      <div class="impact-stat">
        <strong data-count="${value}">${impactShown ? text : 0}</strong>
        <span>${label}</span>
      </div>`;
    const html = `
      <div class="impact-head">
        <span class="impact-title">Today on campus</span>
      </div>
      <div class="impact-stats">
        ${stat(released, released === 1 ? 'booking ghosted' : 'bookings ghosted')}
        ${stat(minutesBack, 'of room time given back', formatDuration(minutesBack))}
        ${stat(freeAgain, freeAgain === 1 ? 'ghosted room free right now' : 'ghosted rooms free right now')}
      </div>`;
    if (!setHTML(el.impact, html) || impactShown) return;
    impactShown = true;
    for (const node of el.impact.querySelectorAll('[data-count]')) {
      const target = Number(node.dataset.count);
      const isDuration = node.nextElementSibling.textContent.includes('room time');
      const started = performance.now();
      const step = (t) => {
        const p = Math.min(1, (t - started) / 900);
        const value = Math.round(target * (1 - (1 - p) ** 3));
        node.textContent = isDuration ? formatDuration(value) : value;
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
  }

  // Rooms fly in once when the page opens, not on every live refresh.
  root.classList.add('is-entering');
  const enterTimer = setTimeout(() => root.classList.remove('is-entering'), 900);

  function update() {
    const at = now();
    const statusIndex = buildStatusIndex(at);
    detectReleases(statusIndex, at);
    renderImpact(statusIndex, at);

    setHTML(el.updated, `${at.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })} · ${formatTime(at)}`);
    setHTML(el.buildings, BUILDINGS.map((b) => buildingTab(b, b === building, statusIndex)).join(''));
    const counts = countStatuses(floor.rooms, statusIndex);
    setHTML(el.legend, statusLegend(counts, filter));
    el.empty.hidden = !filter || counts[filter] > 0;
    if (filter) el.empty.textContent = `No ${ROOM_STATUS[filter].label.toLowerCase()} rooms on this floor right now.`;
    setHTML(el.floorplan, floorPlanSVG(floor, statusIndex, {
      visibleStatuses: filter ? new Set([filter]) : null,
      justReleased: new Set(justReleased.keys()),
      title: `${building.name}, ${floor.label}`,
    }));
  }

  root.addEventListener('click', (event) => {
    // Tapping a room (on the plan or in the list) opens the booking popup instead of the room page.
    const roomLink = event.target.closest('a.fp-room, a.fp-tile, a.room-card');
    if (roomLink) {
      event.preventDefault();
      if (roomLink.classList.contains('is-dimmed')) return; // filtered out: not tappable
      const id = decodeURIComponent(roomLink.getAttribute('href').replace('#/room/', ''));
      openBookingDialog(id);
      return;
    }

    const toggle = event.target.closest('[data-toggle-status]');
    if (!toggle) return;
    const status = toggle.dataset.toggleStatus || null;
    // Tap a status to show only those rooms; tap it again (or "Show all") to show everything.
    filter = filter === status ? null : status;
    update();
  });

  update();
  const stopLive = onLiveUpdate(update);
  return () => {
    stopLive();
    clearTimeout(enterTimer);
  };
}
