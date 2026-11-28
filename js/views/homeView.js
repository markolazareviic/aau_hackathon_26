import { BOOKING_RULES, FEATURES, ROOM_TYPES } from '../config.js';
import { ALL_ROOMS, getBuilding, getFloor, getRoom } from '../data/campus.js';
import { showToast } from '../components/toast.js';
import { isCurrentOrUpcoming } from '../services/bookingRules.js';
import { now } from '../services/clock.js';
import { notifyLive, onLiveUpdate } from '../services/live.js';
import { describeDistance, getLocation } from '../services/location.js';
import { getUserReservations, quickBook } from '../services/reservations.js';
import { findFreeRooms } from '../services/roomFinder.js';
import { buildStatusIndex, countStatuses } from '../services/roomStatus.js';
import { getCurrentUser } from '../services/session.js';
import { createViewRoot, esc, setHTML } from '../utils/dom.js';
import { formatDayLabel, formatDuration, formatTime } from '../utils/time.js';

const icon = (path) => `<svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;

const SHORTCUTS = [
  ['#/map', 'Campus map', 'See every floor live', icon('<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14"/>')],
  ['#/reservations', 'My bookings', 'Check in, cancel, history', icon('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>')],
  FEATURES.lostAndFound && ['#/lost', 'Lost & found', 'Report or find an item', icon('<path d="M4 8h16l-1.5 12h-13z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>')],
];

function greeting(at) {
  const h = at.getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

export function renderHomeView(container) {
  const root = createViewRoot(container, 'view view-home');
  const user = getCurrentUser();
  const bookable = ALL_ROOMS.filter((r) => r.bookable);

  root.innerHTML = `
    <section class="home-hero">
      <div class="home-hero-text">
        <p class="home-eyebrow" data-date></p>
        <h1 data-greeting></h1>
        <p class="muted">Where do you want to work today?</p>
        <div class="home-actions">
          <a class="home-action home-action--plan" href="#/book">
            <span class="home-action-icon">${icon('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>')}</span>
            <span class="home-action-text"><strong>Create reservation</strong><span>Plan ahead: pick a room, then a day &amp; time</span></span>
          </a>
          <button type="button" class="home-action home-action--quick" data-quick>
            <span class="home-action-icon">${icon('<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>')}</span>
            <span class="home-action-text"><strong>Quick book</strong><span>One tap: the best free room, right now</span></span>
          </button>
        </div>
        <div class="home-quick" data-quick-panel hidden></div>
      </div>
      <div class="home-stats" data-stats></div>
    </section>

    <section class="section">
      <h2>Your next booking</h2>
      <div data-next></div>
    </section>

    <section class="section">
      <h2>Quick access</h2>
      <div class="home-shortcuts">
        ${SHORTCUTS.filter(Boolean).map(([href, title, text, svg]) => `
          <a class="home-shortcut" href="${href}">
            <span class="home-shortcut-icon">${svg}</span>
            <strong>${esc(title)}</strong>
            <span class="muted">${esc(text)}</span>
          </a>`).join('')}
      </div>
    </section>`;

  const el = {
    date: root.querySelector('[data-date]'),
    greeting: root.querySelector('[data-greeting]'),
    stats: root.querySelector('[data-stats]'),
    next: root.querySelector('[data-next]'),
    quick: root.querySelector('[data-quick-panel]'),
  };

  // Quick book: null (closed) | { mode: 'suggest' } | { mode: 'done', reservation }
  let quick = null;

  function bestRoom(at) {
    return findFreeRooms({ at, location: getLocation() })[0] ?? null;
  }

  function renderQuick(at) {
    el.quick.hidden = !quick;
    if (!quick) return;

    if (quick.mode === 'done') {
      const r = quick.reservation;
      const room = getRoom(r.roomId);
      setHTML(el.quick, `
        <div class="home-quick-card is-done">
          <div>
            <span class="badge badge--free">Booked</span>
            <strong class="home-quick-room">${esc(room.label)} is yours until ${formatTime(new Date(r.end))}</strong>
            <span class="muted">Check in within ${BOOKING_RULES.noShowGraceLabel} of arriving, or it is released.</span>
          </div>
          <div class="home-quick-actions">
            <a class="btn" href="#/reservations">Go to my booking</a>
            <button type="button" class="btn btn--ghost" data-quick-close>Done</button>
          </div>
        </div>`);
      return;
    }

    const best = bestRoom(at);
    if (!best) {
      setHTML(el.quick, `
        <div class="home-quick-card">
          <div><strong>No room is free right now.</strong><span class="muted">Plan one for later instead.</span></div>
          <div class="home-quick-actions">
            <a class="btn" href="#/book">Create reservation</a>
            <button type="button" class="btn btn--ghost" data-quick-close>Close</button>
          </div>
        </div>`);
      return;
    }

    const { room, until, minutesFree, ghost, distance } = best;
    const floor = getFloor(room.buildingCode, room.level);
    setHTML(el.quick, `
      <div class="home-quick-card">
        <div>
          <span class="muted">Best room right now</span>
          <strong class="home-quick-room">${esc(room.label)} ${ghost ? '<span class="badge badge--ghosted">Ghost booking · free</span>' : ''}</strong>
          <span class="muted">${esc(ROOM_TYPES[room.type])} · ${room.seats} seats · ${esc(getBuilding(room.buildingCode).name)}, ${esc(floor.label)}</span>
          <span>Free until <strong>${formatTime(until)}</strong> (${formatDuration(minutesFree)})${distance ? ` · ${esc(describeDistance(distance))}` : ''}</span>
        </div>
        <div class="home-quick-actions">
          <button type="button" class="btn" data-quick-book="${esc(room.id)}">Book it</button>
          <a class="btn btn--ghost" href="#/find">Other free rooms</a>
        </div>
      </div>`);
  }

  root.addEventListener('click', (event) => {
    if (event.target.closest('[data-quick]')) {
      quick = quick ? null : { mode: 'suggest' };
      update();
      return;
    }
    if (event.target.closest('[data-quick-close]')) {
      quick = null;
      update();
      return;
    }
    const bookButton = event.target.closest('[data-quick-book]');
    if (bookButton) {
      const result = quickBook(bookButton.dataset.quickBook, { title: 'Quick booking' });
      if (result.ok) {
        quick = { mode: 'done', reservation: result.reservation };
        showToast(`${getRoom(result.reservation.roomId).label} booked.`, 'success');
      } else {
        showToast(result.error, 'error');
      }
      notifyLive();
    }
  });

  function update() {
    const at = now();
    renderQuick(at);
    setHTML(el.date, esc(at.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })) + ` · ${formatTime(at)}`);
    setHTML(el.greeting, greeting(at));

    const counts = countStatuses(bookable, buildStatusIndex(at));
    const available = counts.free + counts.ghosted;
    setHTML(el.stats, `
      <div class="home-stat home-stat--main">
        <span class="home-stat-value">${available}</span>
        <span class="home-stat-label">of ${bookable.length} rooms free now</span>
      </div>
      <div class="home-stat"><span class="dot dot--free"></span>${counts.free} free</div>
      <div class="home-stat"><span class="dot dot--ghosted"></span>${counts.ghosted} ghosted</div>
      <div class="home-stat"><span class="dot dot--booked"></span>${counts.booked} reserved</div>`);

    const upcoming = getUserReservations(user.id, at)
      .filter((r) => isCurrentOrUpcoming(r, at))
      .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
    const nextRes = upcoming[0];

    if (!nextRes) {
      setHTML(el.next, `
        <div class="card home-empty">
          <p class="muted">No upcoming bookings.</p>
          <a class="btn btn--ghost" href="#/book">Create reservation</a>
        </div>`);
      return;
    }

    const room = getRoom(nextRes.roomId);
    const building = room && getBuilding(room.buildingCode);
    const start = new Date(nextRes.start);
    setHTML(el.next, `
      <a class="card home-next" href="#/reservations">
        <div class="home-next-time">
          <span>${esc(formatDayLabel(start, at))}</span>
          <strong>${formatTime(start)}–${formatTime(new Date(nextRes.end))}</strong>
        </div>
        <div class="home-next-body">
          <strong>${esc(room?.label ?? nextRes.roomId)}</strong>
          <span class="muted">${esc(nextRes.title)} · ${esc(building?.name ?? '')}</span>
        </div>
        <span class="home-next-more">${upcoming.length > 1 ? `+${upcoming.length - 1} more` : 'Details'} →</span>
      </a>`);
  }

  update();
  return onLiveUpdate(update);
}
