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
      if (info.checkedIn) return `Reserved until ${until(info.reservation)} · in use`;
      return `Reserved until ${until(info.reservation)}`;
    case 'ghosted':
      return `Nobody showed up – book it now · ${nextText}`;
    default:
      return nextText.charAt(0).toUpperCase() + nextText.slice(1);
  }
}

// Clickable legend that doubles as a status filter.
/** Status filter chips. `filter` is the one status shown on its own, or null for all. */
export function statusLegend(counts, filter = null) {
  const chips = STATUS_ORDER.map(
    (status) => `
      <button type="button" class="legend-item legend-item--${status}${filter && filter !== status ? ' is-muted' : ''}"
              data-toggle-status="${status}" aria-pressed="${filter === status}"
              title="${esc(filter === status ? 'Show all rooms' : `Show only: ${ROOM_STATUS[status].label}`)}">
        <span class="legend-swatch" aria-hidden="true"></span>
        ${esc(ROOM_STATUS[status].label)}
        <span class="legend-count">${counts[status]}</span>
      </button>`,
  ).join('');
  const reset = filter ? '<button type="button" class="legend-reset" data-toggle-status="">Show all</button>' : '';
  return chips + reset;
}
