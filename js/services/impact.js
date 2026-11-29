/*
 * "Impact today": what the no-show rule gave back to students today.
 *  released     – bookings released today because nobody showed up
 *  minutesBack  – room time those bookings would have blocked (release → booked end)
 */
import { getReservations } from './reservations.js';
import { now } from './clock.js';

export function getImpactToday(at = now()) {
  const dayStart = new Date(at);
  dayStart.setHours(0, 0, 0, 0);
  const from = dayStart.getTime();
  const to = at.getTime();

  let released = 0;
  let minutesBack = 0;
  for (const r of getReservations(at)) {
    if (r.status !== 'no-show' || !r.releasedAt) continue;
    const releasedAt = Date.parse(r.releasedAt);
    if (releasedAt < from || releasedAt > to) continue;
    released += 1;
    minutesBack += Math.max(0, (Date.parse(r.end) - releasedAt) / 60_000);
  }
  return { released, minutesBack: Math.round(minutesBack) };
}

export function formatDuration(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  if (h >= 10) return `${Math.round(minutes / 60)} h`; // long values stay short enough for a phone
  return m ? `${h} h ${m} min` : `${h} h`;
}
