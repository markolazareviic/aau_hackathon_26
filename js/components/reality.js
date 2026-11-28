/* "Calendar says … vs Room sensor says …" – the core idea, shared by the room page and the door screen. */
import { airLabel } from '../services/sensors.js';
import { esc } from '../utils/dom.js';
import { formatDuration, formatTime } from '../utils/time.js';
import { BOOKING_RULES } from '../config.js';

const NUDGE_AFTER_MINUTES = 10;

const range = (r) => `${formatTime(new Date(r.start))}–${formatTime(new Date(r.end))}`;

export function formatCountdown(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * @returns {{ tone, calendar: {title, detail}, sensor: {title, detail}, verdict,
 *             countdown: null | { remainingMs, progress }, nudged: boolean }}
 */
export function realityModel(info, sensors, at) {
  const r = info.reservation;
  const emptySince = r ? new Date(Math.max(Date.parse(r.start), +(sensors.since ?? 0))) : sensors.since;
  const minutesSince = (since) => (since ? Math.max(0, (at - since) / 60_000) : 0);

  const sensor = sensors.present
    ? { title: 'Someone is here', detail: `for ${formatDuration(minutesSince(sensors.since))}` }
    : { title: emptySince ? `Empty for ${formatDuration(minutesSince(emptySince))}` : 'Nobody here', detail: '' };
  sensor.detail = [
    sensor.detail,
    `CO₂ ${sensors.co2} ppm · ${airLabel(sensors.co2)}`,
    sensors.source === 'sensor' && 'live sensor',
  ].filter(Boolean).join(' · ');

  const model = { tone: 'free', sensor, countdown: null, nudged: false };

  // "In use" (checked in, or walked in after a no-show) is still the "booked" status, shown as Reserved.
  switch (info.status === 'booked' && (info.checkedIn || info.walkIn) ? 'in-use' : info.status) {
    case 'booked': {
      const graceMs = BOOKING_RULES.noShowGraceSeconds * 1000;
      const remainingMs = info.checkInDeadline - at;
      model.tone = 'mismatch';
      model.calendar = { title: `Reserved ${range(r)}`, detail: r.title };
      model.verdict = `Reserved, but nobody is here. Released at ${formatTime(info.checkInDeadline)} unless someone checks in.`;
      model.countdown = { remainingMs, progress: Math.min(1, Math.max(0, 1 - remainingMs / graceMs)) };
      model.nudged = (at - new Date(r.start)) / 60_000 >= NUDGE_AFTER_MINUTES;
      break;
    }
    case 'in-use':
      model.tone = 'match';
      if (info.walkIn) {
        model.calendar = { title: `Reserved ${range(r)}`, detail: `Released at ${formatTime(new Date(r.releasedAt))} · no-show` };
        model.verdict = 'The booking was released and someone walked in – the room is in use.';
        break;
      }
      model.calendar = { title: `Reserved ${range(r)}`, detail: r.title };
      model.verdict = r.checkInSource === 'sensor'
        ? 'Reserved and in use – checked in automatically by the room sensor.'
        : 'Reserved and in use.';
      break;
    case 'ghosted':
      model.tone = 'ghost';
      model.calendar = { title: `Reserved ${range(r)}`, detail: `Released at ${formatTime(new Date(r.releasedAt))} · no-show` };
      model.verdict = 'Ghost booking: nobody came. The room is free – just walk in.';
      break;
    default:
      model.calendar = {
        title: 'Not booked',
        detail: info.next ? `Next booking at ${formatTime(new Date(info.next.start))}` : 'Free for the rest of the day',
      };
      model.verdict = sensors.present ? 'Someone is using the room without a booking.' : 'Free – you can use it now.';
  }
  return model;
}

export function realityPanel(model) {
  const countdown = model.countdown
    ? `
      <div class="countdown" role="timer">
        <span>Released in <strong>${formatCountdown(model.countdown.remainingMs)}</strong></span>
        <span class="progress"><span style="width:${Math.round(model.countdown.progress * 100)}%"></span></span>
        ${model.nudged ? '<span class="muted">Booker reminded: “Still coming?”</span>' : ''}
      </div>`
    : '';

  return `
    <div class="reality reality--${model.tone}">
      <div class="reality-col">
        <span class="reality-label">Calendar says</span>
        <strong>${esc(model.calendar.title)}</strong>
        <span class="muted">${esc(model.calendar.detail)}</span>
      </div>
      <div class="reality-vs" aria-hidden="true">vs</div>
      <div class="reality-col">
        <span class="reality-label">Room sensor says</span>
        <strong>${esc(model.sensor.title)}</strong>
        <span class="muted">${esc(model.sensor.detail)}</span>
      </div>
    </div>
    <p class="reality-verdict reality-verdict--${model.tone}">${esc(model.verdict)}</p>
    ${countdown}`;
}
