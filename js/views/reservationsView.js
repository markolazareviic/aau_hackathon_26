import { openBookingDialog } from '../components/bookingDialog.js';
import { confirmDialog } from '../components/confirmDialog.js';
import { reservationCard } from '../components/reservationCard.js';
import { showToast } from '../components/toast.js';
import { isCurrentOrUpcoming } from '../services/bookingRules.js';
import { now } from '../services/clock.js';
import { notifyLive, onLiveUpdate } from '../services/live.js';
import { getRoom } from '../data/campus.js';
import { cancelReservation, checkIn, getUserReservations } from '../services/reservations.js';
import { formatDayLabel, formatTime } from '../utils/time.js';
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
        <p class="muted">${esc(user.isAnonymous ? 'Demo account' : user.email)}</p>
      </div>
      <a class="btn" href="#/map">Book a room</a>
    </div>

    <section class="section" aria-labelledby="upcoming-title">
      <h2 id="upcoming-title">Current &amp; upcoming</h2>
      <div class="booking-list" data-upcoming></div>
    </section>

    <section class="section" aria-labelledby="history-title">
      <h2 id="history-title">History</h2>
      <div class="booking-list booking-list--history" data-history></div>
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
      : '<div class="card empty-state">No upcoming bookings. <a href="#/map">Pick a room on the map</a>.</div>');
    setHTML(el.history, history.length
      ? history.map((r) => reservationCard(r, at)).join('')
      : '<p class="muted">Nothing here yet.</p>');
  }

  async function runAction(action, id) {
    if (action === 'cancel') {
      const reservation = getUserReservations(user.id, now()).find((r) => r.id === id);
      const room = reservation && getRoom(reservation.roomId);
      const when = reservation
        ? `${esc(room?.label ?? '')} · ${esc(formatDayLabel(new Date(reservation.start), now()))} ${formatTime(new Date(reservation.start))}–${formatTime(new Date(reservation.end))}`
        : '';
      const sure = await confirmDialog({
        title: 'Are you sure you want to cancel?',
        text: when ? `${when}<br>The room becomes free for others.` : 'The room becomes free for others.',
        confirmLabel: 'Yes, cancel',
        cancelLabel: 'Keep booking',
      });
      if (!sure) return;
    }

    const result = action === 'cancel' ? cancelReservation(id) : checkIn(id);
    if (result.ok) showToast(action === 'cancel' ? 'Reservation cancelled.' : 'Checked in. Enjoy the room!', 'success');
    else showToast(result.error, 'error');
    notifyLive();
  }

  root.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (button) return runAction(button.dataset.action, button.dataset.id);
    // Anywhere else on a card: open that room's booking view.
    const card = event.target.closest('[data-open-room]');
    if (card) openBookingDialog(card.dataset.openRoom, { focusId: card.dataset.reservationId });
  });

  root.addEventListener('keydown', (event) => {
    const card = event.target.closest?.('[data-open-room]');
    if (card && event.target === card && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      openBookingDialog(card.dataset.openRoom, { focusId: card.dataset.reservationId });
    }
  });

  update();
  return onLiveUpdate(update);
}
