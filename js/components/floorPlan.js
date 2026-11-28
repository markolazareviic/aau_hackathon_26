import { ROOM_STATUS, ROOM_TYPES } from '../config.js';
import { esc } from '../utils/dom.js';

function facilityMarkup(facility) {
  const { x, y, w, h } = facility.shape;
  return `
    <g class="fp-facility" aria-hidden="true">
      <rect x="${x + 2}" y="${y + 2}" width="${w - 4}" height="${h - 4}" rx="4"></rect>
      <text x="${x + w / 2}" y="${y + h / 2}" text-anchor="middle" dominant-baseline="middle">${esc(facility.label)}</text>
    </g>`;
}

function roomMarkup(room, info, { highlightId, visibleStatuses }) {
  const { x, y, w, h } = room.shape;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const classes = ['fp-room', `fp-room--${info.status}`];
  if (visibleStatuses && !visibleStatuses.has(info.status)) classes.push('is-dimmed');
  if (highlightId) classes.push(room.id === highlightId ? 'is-highlighted' : 'is-faded');

  const statusLabel = ROOM_STATUS[info.status].label;
  const description = `${room.label} – ${ROOM_TYPES[room.type]}, ${room.seats} seats – ${statusLabel}`;

  return `
    <a href="#/room/${encodeURIComponent(room.id)}" class="${classes.join(' ')}" aria-label="${esc(description)}">
      <title>${esc(description)}</title>
      <rect x="${x + 3}" y="${y + 3}" width="${w - 6}" height="${h - 6}" rx="6"></rect>
      <text class="fp-room-code" x="${cx}" y="${cy - 8}" text-anchor="middle">${esc(room.label)}</text>
      <text class="fp-room-meta" x="${cx}" y="${cy + 14}" text-anchor="middle">${room.seats} seats</text>
    </a>`;
}

/**
 * @param floor          floor object from data/campus.js
 * @param statusIndex    Map roomId -> status info
 * @param options.highlightId      room to emphasise (others are faded)
 * @param options.visibleStatuses  Set of statuses to show; others are dimmed
 */
export function floorPlanSVG(floor, statusIndex, { highlightId = null, visibleStatuses = null, title = '' } = {}) {
  const { outline, corridor } = floor;

  return `
    <svg class="floorplan-svg" viewBox="0 0 ${floor.width} ${floor.height}" role="group" aria-label="${esc(title || floor.label)}">
      <rect class="fp-outline" x="${outline.x}" y="${outline.y}" width="${outline.w}" height="${outline.h}" rx="8"></rect>
      <rect class="fp-corridor" x="${corridor.x}" y="${corridor.y}" width="${corridor.w}" height="${corridor.h}"></rect>
      <text class="fp-corridor-label" x="${corridor.x + corridor.w / 2}" y="${corridor.y + corridor.h / 2}"
            text-anchor="middle" dominant-baseline="middle" aria-hidden="true">Corridor</text>
      ${floor.facilities.map(facilityMarkup).join('')}
      ${floor.rooms.map((room) => roomMarkup(room, statusIndex.get(room.id), { highlightId, visibleStatuses })).join('')}
    </svg>`;
}
