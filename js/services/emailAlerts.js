/*
 * Email notifications through the Vercel function /api/send-email (Brevo).
 *
 * sendEmailAlert(toEmail, toName, subject, htmlContent) – sends one email. The function only
 * accepts a logged-in user emailing their own address, so the Supabase login token is attached.
 *
 * initEmailAlerts() watches the logged-in user's own bookings and sends:
 *  - a reminder halfway through the check-in grace period ("check in or the room is released"),
 *  - a cancellation email when the grace period ends without presence (the booking was ghosted).
 * Each email is sent once per booking (remembered in this browser). The watcher runs while the app
 * is open; demo accounts have no email and get none.
 */
import { supabase } from '../../supabase.js';
import { BOOKING_RULES } from '../config.js';
import { getRoom } from '../data/campus.js';
import { getCheckInDeadline } from './bookingRules.js';
import { now } from './clock.js';
import { onLiveUpdate } from './live.js';
import { getUserReservations } from './reservations.js';
import { getCurrentUser } from './session.js';
import { load, save } from './storage.js';
import { esc } from '../utils/dom.js';
import { formatDayLabel, formatTime } from '../utils/time.js';

const ENDPOINT = '/api/send-email';
const SENT_KEY = 'emailAlertsSent';
const RELEASE_EMAIL_WITHIN_MS = 30 * 60_000; // don't email about no-shows from long ago
const KEEP_SENT_MS = 3 * 24 * 3600_000;

/** @returns {Promise<{ ok: boolean, error?: string, messageId?: string }>} */
export async function sendEmailAlert(toEmail, toName, subject, htmlContent) {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return { ok: false, error: 'Not logged in.' };

    const response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ toEmail, toName, subject, htmlContent }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.warn('[email] not sent:', response.status, result.error ?? '(no /api on this server?)');
      return { ok: false, error: result.error ?? `HTTP ${response.status}` };
    }
    return { ok: true, ...result };
  } catch (error) {
    console.warn('[email] not sent:', error.message ?? error);
    return { ok: false, error: String(error.message ?? error) };
  }
}

// ---------------------------------------------------------------- email content

function layout(title, bodyHtml, buttonLabel) {
  const link = `${location.origin}${location.pathname}#/reservations`;
  return `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f4f4f5;font-family:Segoe UI,Arial,sans-serif;color:#18181b">
  <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:14px;padding:28px;border:1px solid #e4e4e7">
    <div style="font-weight:600;color:#2563eb;margin-bottom:16px">UniSpaces AAU</div>
    <h1 style="font-size:20px;margin:0 0 12px">${title}</h1>
    ${bodyHtml}
    <a href="${esc(link)}" style="display:inline-block;margin-top:20px;padding:11px 18px;border-radius:10px;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:600">${buttonLabel}</a>
    <p style="margin:24px 0 0;font-size:12px;color:#71717a">You get this email because you booked a room in UniSpaces AAU.</p>
  </div>
</body></html>`;
}

function describe(reservation) {
  const room = getRoom(reservation.roomId);
  const start = new Date(reservation.start);
  return {
    room: room?.label ?? reservation.roomId,
    when: `${formatDayLabel(start, now())}, ${formatTime(start)}–${formatTime(new Date(reservation.end))}`,
  };
}

function reminderEmail(reservation) {
  const { room, when } = describe(reservation);
  const deadline = formatTime(getCheckInDeadline(reservation));
  return {
    subject: `Check in to ${room} – it will be released at ${deadline}`,
    html: layout(
      `Are you coming to ${esc(room)}?`,
      `<p style="margin:0 0 8px;line-height:1.5">Your booking <strong>${esc(when)}</strong> has started, but nobody has been detected in the room yet.</p>
       <p style="margin:0;line-height:1.5">Go to the room or check in by <strong>${esc(deadline)}</strong> – otherwise it is released for other students.</p>`,
      'Open my bookings',
    ),
  };
}

function releasedEmail(reservation) {
  const { room, when } = describe(reservation);
  return {
    subject: `Your booking for ${room} was released`,
    html: layout(
      `${esc(room)} was released`,
      `<p style="margin:0 0 8px;line-height:1.5">Nobody checked in to your booking <strong>${esc(when)}</strong> within ${esc(BOOKING_RULES.noShowGraceLabel)}, and the room sensor detected no one there.</p>
       <p style="margin:0;line-height:1.5">The booking was cancelled and the room is free for others again. You can book a new time any time.</p>`,
      'Book again',
    ),
  };
}

// ---------------------------------------------------------------- watcher

function sentLog() {
  const log = load(SENT_KEY, {});
  const cutoff = Date.now() - KEEP_SENT_MS;
  for (const [id, entry] of Object.entries(log)) if (entry.at < cutoff) delete log[id];
  return log;
}

function markSent(id, kind) {
  const log = sentLog();
  log[id] = { ...log[id], [kind]: true, at: Date.now() };
  save(SENT_KEY, log);
}

function check() {
  const user = getCurrentUser();
  if (user.isDemo || user.isAnonymous || !user.email) return;

  const at = now();
  const graceMs = BOOKING_RULES.noShowGraceSeconds * 1000;
  const log = sentLog();

  for (const reservation of getUserReservations(user.id, at)) {
    const sent = log[reservation.id] ?? {};

    if (reservation.status === 'active' && !reservation.checkedInAt && !sent.reminder) {
      const deadline = getCheckInDeadline(reservation);
      const halfway = deadline.getTime() - graceMs / 2;
      if (at.getTime() >= halfway && at < deadline) {
        markSent(reservation.id, 'reminder'); // before sending, so a second tick can't send it again
        const { subject, html } = reminderEmail(reservation);
        sendEmailAlert(user.email, user.name, subject, html);
      }
    }

    if (reservation.status === 'no-show' && !sent.released && reservation.releasedAt) {
      const sinceRelease = at - new Date(reservation.releasedAt);
      if (sinceRelease >= 0 && sinceRelease < RELEASE_EMAIL_WITHIN_MS) {
        markSent(reservation.id, 'released');
        const { subject, html } = releasedEmail(reservation);
        sendEmailAlert(user.email, user.name, subject, html);
      }
    }
  }
}

let started = false;
export function initEmailAlerts() {
  if (started) return;
  started = true;
  onLiveUpdate(check);
  check();
}
