import { ROOM_STATUS, STATUS_ORDER } from '../config.js';
import { esc } from '../utils/dom.js';
import { formatTime } from '../utils/time.js';

export function statusBadge(status) {
  return `<span class="badge badge--${status}">${esc(ROOM_STATUS[status].label)}</span>`;
}

export function describeStatus(info) {
  const until = (r) => formatTime(new Date(r.end));
  const nextText = info.next ? `free until ${formatTime(new Date(info.next.start))}` : 'free for the rest of the day';

  switch (info.status) {
    case 'booked':
      if (info.walkIn) return 'In use · walked in after a no-show';
      if (info.checkedIn) return `Reserved until ${until(info.reservation)} · in use`;
      return `Reserved until ${until(info.reservation)} · check-in by ${formatTime(info.checkInDeadline)}`;
    case 'ghosted':
      return `No-show, booking released · ${nextText}`;
    default:
      return nextText.charAt(0).toUpperCase() + nextText.slice(1);
  }
}

// Clickable legend that doubles as a status filter.
export function statusLegend(counts, visibleStatuses) {
  return STATUS_ORDER.map(
    (status) => `
      <button type="button" class="legend-item legend-item--${status}"
              data-toggle-status="${status}" aria-pressed="${visibleStatuses.has(status)}"
              title="${esc(ROOM_STATUS[status].description)}">
        <span class="legend-swatch" aria-hidden="true"></span>
        ${esc(ROOM_STATUS[status].label)}
        <span class="legend-count">${counts[status]}</span>
      </button>`,
  ).join('');
}
