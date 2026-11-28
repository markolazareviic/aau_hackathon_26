import { BOOKING_RULES } from '../config.js';
import { reservationCard } from '../components/reservationCard.js';
import { showToast } from '../components/toast.js';
import { isCurrentOrUpcoming } from '../services/bookingRules.js';
import { now } from '../services/clock.js';
import { notifyLive, onLiveUpdate } from '../services/live.js';
import { cancelReservation, checkIn, getUserReservations } from '../services/reservations.js';
import { getCurrentUser } from '../services/session.js';
import { createViewRoot, esc, setHTML } from '../utils/dom.js';

const MAX_HISTORY = 20;

export function renderReservationsView(container) {
  const root = createViewRoot(container, 'view view-reservations');
  const user = getCurrentUser();

  root.innerHTML = `
    <div class="page-header">
      <div>
        <h1>My bookings</h1>
        <p class="muted">${esc(user.name)} · ${esc(user.email)}</p>
      </div>
      <a class="btn btn--ghost" href="#/find">Find a room</a>
    </div>

    ${user.isDemo
      ? '<div class="notice" role="note"><strong>Demo account.</strong><span><a href="#/login">Log in</a> with your university email to keep your bookings.</span></div>'
      : ''}

    <div class="notice" role="note">
      <strong>Note:</strong>
      <span>Bookings are released automatically if the room stays empty (no check-in) for
      ${BOOKING_RULES.noShowGraceMinutes} minutes after the scheduled start.</span>
    </div>

    <section class="section" aria-labelledby="upcoming-title">
      <h2 id="upcoming-title">Current &amp; upcoming</h2>
      <div class="reservation-list" data-upcoming></div>
    </section>

    <section class="section" aria-labelledby="history-title">
      <h2 id="history-title">History</h2>
      <div class="reservation-list" data-history></div>
    </section>`;

  const el = {
    upcoming: root.querySelector('[data-upcoming]'),
    history: root.querySelector('[data-history]'),
  };

  function update() {
    const at = now();
    const all = getUserReservations(user.id, at);
    const byStart = (a, b) => Date.parse(a.start) - Date.parse(b.start);

    const upcoming = all.filter((r) => isCurrentOrUpcoming(r, at)).sort(byStart);
    const history = all.filter((r) => !isCurrentOrUpcoming(r, at)).sort((a, b) => byStart(b, a)).slice(0, MAX_HISTORY);

    setHTML(el.upcoming, upcoming.length
      ? upcoming.map((r) => reservationCard(r, at)).join('')
      : '<div class="card empty-state">No upcoming bookings. <a href="#/find">Find a free room</a>.</div>');
    setHTML(el.history, history.length
      ? history.map((r) => reservationCard(r, at)).join('')
      : '<p class="muted">Nothing here yet.</p>');
  }

  root.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const { action, id } = button.dataset;
    if (action === 'cancel' && !window.confirm('Cancel this reservation?')) return;

    const result = action === 'cancel' ? cancelReservation(id) : checkIn(id);
    if (result.ok) showToast(action === 'cancel' ? 'Reservation cancelled.' : 'Checked in. Enjoy the room!', 'success');
    else showToast(result.error, 'error');
    notifyLive();
  });

  update();
  return onLiveUpdate(update);
}
