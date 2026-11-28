import { FEATURES, ROOM_STATUS, ROOM_TYPES } from '../config.js';
import { getFoundItems } from '../services/foundItems.js';
import { esc } from '../utils/dom.js';

const GAP = 5; // space between neighbouring rooms
const PAD = 18; // inner padding of a room tile

// Icons for non-bookable spaces, drawn in a 24×24 box (stroke only, coloured by CSS).
const FACILITY_ICONS = {
  Stairs: '<path d="M3 20h5v-5h5v-5h5V5h3"/><path d="M3 20h18"/>',
  WC: '<circle cx="7" cy="4.5" r="1.8"/><path d="M5 9h4l.6 6H8.5v5h-3v-5H4.4z"/><circle cx="17" cy="4.5" r="1.8"/><path d="M17 8.5l-3 7.5h2v4h2v-4h2z"/><path d="M12 3v18" stroke-dasharray="1.5 2"/>',
  Lift: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="m9 9 3-3 3 3M9 15l3 3 3-3"/>',
};
const ICON_SIZE = 40;

function facilityMarkup(facility) {
  const { x, y, w, h } = facility.shape;
  const icon = FACILITY_ICONS[facility.label];
  const scale = ICON_SIZE / 24;
  const content = icon
    ? `<g class="fp-facility-icon" transform="translate(${x + w / 2 - ICON_SIZE / 2} ${y + h / 2 - ICON_SIZE / 2}) scale(${scale})">${icon}</g>`
    : `<text x="${x + w / 2}" y="${y + h / 2}" text-anchor="middle" dominant-baseline="middle">${esc(facility.label)}</text>`;
  return `
    <g class="fp-facility" role="img" aria-label="${esc(facility.label === 'WC' ? 'Toilets' : facility.label)}">
      <title>${esc(facility.label === 'WC' ? 'Toilets' : facility.label)}</title>
      <rect x="${x + GAP}" y="${y + GAP}" width="${w - GAP * 2}" height="${h - GAP * 2}" rx="10"></rect>
      ${content}
    </g>`;
}

// Per-room offset so the few moving indicators never pulse in sync.
function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

function timing(roomId) {
  const h = hash(roomId);
  return `--k:${(0.9 + ((h >>> 8) % 20) / 100).toFixed(2)};--o:${((h % 1000) / 1000).toFixed(3)}`;
}

// A small outline ghost in the corner of released rooms.
function ghostMark(x, y, style) {
  return `
    <g class="fp-ghost" style="${style}" transform="translate(${x} ${y})" aria-hidden="true">
      <g class="fp-ghost-float">
        <path d="M0 -13 C-8.5 -13 -10 -4.5 -10 1.5 V11 L-6.5 8.5 L-3.3 11 L0 8.5 L3.3 11 L6.5 8.5 L10 11 V1.5 C10 -4.5 8.5 -13 0 -13 Z"></path>
        <circle cx="-3.4" cy="-3" r="1.4"></circle>
        <circle cx="3.4" cy="-3" r="1.4"></circle>
      </g>
    </g>`;
}

/*
 * "Lost item" marker: an outlined ring with a label above it, centred in the empty band between
 * the room name (top) and the status line (bottom) of rooms where found items were reported.
 */
const LOST_TOP = 64; // below the room code + meta lines
const LOST_BOTTOM = 40; // above the status line
const LOST_RING = 16;

function lostMark(rx, ry, rw, rh, items) {
  const cx = rx + rw / 2;
  const mid = ry + LOST_TOP + (rh - LOST_TOP - LOST_BOTTOM) / 2;
  const labelY = mid - 16;
  const ringY = mid + 14;
  const text = items.length === 1 ? 'lost item' : `${items.length} lost items`;
  const list = items.map((i) => `• ${i.description} – ${i.handedTo}`).join('\n');
  return `
    <g class="fp-lost">
      <title>${esc(`${items.length} found item${items.length === 1 ? '' : 's'} reported here:\n${list}`)}</title>
      <text class="fp-lost-label" x="${cx}" y="${labelY}" text-anchor="middle" dominant-baseline="central">${esc(text)}</text>
      <circle class="fp-lost-pulse" cx="${cx}" cy="${ringY}" r="${LOST_RING}"></circle>
      <circle class="fp-lost-ring" cx="${cx}" cy="${ringY}" r="${LOST_RING}"></circle>
    </g>`;
}

function roomMarkup(room, info, { highlightId, visibleStatuses, lostItems }) {
  const { x, y, w, h } = room.shape;
  const rx = x + GAP;
  const ry = y + GAP;
  const rw = w - GAP * 2;
  const rh = h - GAP * 2;

  const classes = ['fp-room', `fp-room--${info.status}`];
  if (visibleStatuses && !visibleStatuses.has(info.status)) classes.push('is-dimmed');
  if (highlightId) classes.push(room.id === highlightId ? 'is-highlighted' : 'is-faded');

  const statusLabel = ROOM_STATUS[info.status].label;
  const lost = lostItems.get(room.id) ?? [];
  const lostText = lost.length ? ` – ${lost.length} found item${lost.length === 1 ? '' : 's'}` : '';
  const description = `${room.label} – ${ROOM_TYPES[room.type]}, ${room.seats} seats – ${statusLabel}${lostText}`;
  const statusY = ry + rh - PAD - 4;
  const style = timing(room.id);

  return `
    <a href="#/room/${encodeURIComponent(room.id)}" class="${classes.join(' ')}" aria-label="${esc(description)}">
      <title>${esc(description)}</title>
      <rect class="fp-room-shape" x="${rx}" y="${ry}" width="${rw}" height="${rh}" rx="12"></rect>
      <text class="fp-room-code" x="${rx + PAD}" y="${ry + PAD + 16}">${esc(room.label)}</text>
      <text class="fp-room-meta" x="${rx + PAD}" y="${ry + PAD + 38}">${esc(ROOM_TYPES[room.type])} · ${room.seats} seats</text>
      <g class="fp-room-status" style="${style}">
        ${info.status === 'booked' ? `<circle class="fp-status-ring" cx="${rx + PAD + 4}" cy="${statusY}" r="4"></circle>` : ''}
        <circle class="fp-status-dot" cx="${rx + PAD + 4}" cy="${statusY}" r="4"></circle>
        <text x="${rx + PAD + 16}" y="${statusY}" dominant-baseline="central">${esc(statusLabel)}</text>
      </g>
      ${info.status === 'ghosted' ? ghostMark(rx + rw - PAD - 10, ry + rh - PAD - 10, style) : ''}
      ${lost.length ? lostMark(rx, ry, rw, rh, lost) : ''}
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
  const midY = corridor.y + corridor.h / 2;
  const lostItems = new Map();
  for (const item of FEATURES.lostAndFound ? getFoundItems() : []) {
    if (!lostItems.has(item.roomId)) lostItems.set(item.roomId, []);
    lostItems.get(item.roomId).push(item);
  }

  return `
    <svg class="floorplan-svg" viewBox="0 0 ${floor.width} ${floor.height}" role="group" aria-label="${esc(title || floor.label)}">
      <rect class="fp-outline" x="${outline.x}" y="${outline.y}" width="${outline.w}" height="${outline.h}" rx="16"></rect>
      <line class="fp-corridor-line" x1="${corridor.x + 24}" y1="${midY}" x2="${corridor.x + corridor.w - 24}" y2="${midY}"></line>
      ${floor.facilities.map(facilityMarkup).join('')}
      ${floor.rooms.map((room) => roomMarkup(room, statusIndex.get(room.id), { highlightId, visibleStatuses, lostItems })).join('')}
    </svg>`;
}
