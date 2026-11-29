import { FEATURES, ROOM_STATUS, ROOM_TYPES } from '../config.js';
import { getFoundItems } from '../services/foundItems.js';
import { esc } from '../utils/dom.js';
import '../services/ghostFlight.js';
import { hasLiveSensor } from '../services/liveSensor.js';

const GAP = 5; // space between neighbouring rooms
const PAD = 18; // inner padding of a room tile

// Icons for non-bookable spaces, drawn in a box `w` wide and 24 high (stroke only, coloured by CSS),
// with a short label underneath.
const FACILITY_ICONS = {
  Stairs: { w: 24, label: 'Stairs', svg: '<path d="M3 20h5v-5h5v-5h5V5h3"/><path d="M3 20h18"/>' },
  // Man and woman with a dashed divider; the wider box keeps clear space around the divider.
  WC: {
    w: 36,
    label: 'WC',
    svg: `
      <circle cx="7" cy="4" r="2"/><path d="M4.5 8.5h5l.8 6.5H8.8v5.5h-3.6V15H3.7z"/>
      <path d="M18 2.5v19" stroke-dasharray="1.5 2.5"/>
      <circle cx="29" cy="4" r="2"/><path d="M29 8.5l-3.6 8h2.4v4h2.4v-4h2.4z"/>`,
  },
  Lift: { w: 24, label: 'Lift', svg: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="m9 9 3-3 3 3M9 15l3 3 3-3"/>' },
};
// Very light gradients for the room tiles: a slightly brighter shade top-left fading into the status colour.
const ROOM_GRADIENTS = `
  <defs>
    ${[['free', '#22c55e', '#16a34a'], ['booked', '#f05555', '#e03131'], ['ghosted', '#9873f8', '#8352f0']]
      .map(([status, from, to]) => `
        <linearGradient id="fp-grad-${status}" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/>
        </linearGradient>`).join('')}
  </defs>`;
const ICON_SIZE = 34; // icon height in plan units
const LABEL_GAP = 14; // space between icon and label

function facilityMarkup(facility) {
  const { x, y, w, h } = facility.shape;
  const icon = FACILITY_ICONS[facility.label];
  const name = facility.label === 'WC' ? 'Toilets' : facility.label;
  const cx = x + w / 2;
  let content;
  if (icon) {
    const scale = ICON_SIZE / 24;
    const iconW = icon.w * scale;
    const top = y + h / 2 - (ICON_SIZE + LABEL_GAP + 10) / 2; // icon + gap + label, centred together
    content = `
      <g class="fp-facility-icon" transform="translate(${cx - iconW / 2} ${top}) scale(${scale})">${icon.svg}</g>
      <text class="fp-facility-label" x="${cx}" y="${top + ICON_SIZE + LABEL_GAP}" text-anchor="middle" dominant-baseline="middle">${esc(icon.label)}</text>`;
  } else {
    content = `<text x="${cx}" y="${y + h / 2}" text-anchor="middle" dominant-baseline="middle">${esc(facility.label)}</text>`;
  }
  return `
    <g class="fp-facility" role="img" aria-label="${esc(name)}">
      <title>${esc(name)}</title>
      <rect x="${x + GAP}" y="${y + GAP}" width="${w - GAP * 2}" height="${h - GAP * 2}" rx="10"></rect>
      ${content}
    </g>`;
}

/* "Live sensor" pill in the top-right corner of rooms that have the real board. */
const SENSOR_ICON = '<path d="M5 12.5a7 7 0 0 1 14 0M8 12.5a4 4 0 0 1 8 0"/><circle cx="12" cy="13.5" r="1.4"/>';

function sensorBadge(right, top) {
  const w = 104;
  const x = right - w;
  return `
    <g class="fp-sensor" aria-hidden="true">
      <rect x="${x}" y="${top - 4}" width="${w}" height="24" rx="12"></rect>
      <g transform="translate(${x + 8} ${top - 3}) scale(0.9)">${SENSOR_ICON}</g>
      <text x="${x + 32}" y="${top + 8}" dominant-baseline="central">Live sensor</text>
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

// A small ghost in released rooms. It flies around its room at random (see services/ghostFlight.js).
const GHOST_PATH = 'M0 -13 C-8.5 -13 -10 -4.5 -10 1.5 V11 L-6.5 8.5 L-3.3 11 L0 8.5 L3.3 11 L6.5 8.5 L10 11 V1.5 C10 -4.5 8.5 -13 0 -13 Z';

function ghostBody() {
  return `
    <path d="${GHOST_PATH}"></path>
    <circle cx="-3.4" cy="-3" r="1.4"></circle>
    <circle cx="3.4" cy="-3" r="1.4"></circle>`;
}

function ghostMark(x, y, style, { id, rangeX, rangeY }) {
  return `
    <g class="fp-ghost" style="${style}" transform="translate(${x} ${y})" aria-hidden="true">
      <ellipse class="fp-ghost-shadow" cx="0" cy="16" rx="8" ry="2"></ellipse>
      <g class="fp-ghost-wander" data-ghost="plan:${esc(id)}" data-range-x="${rangeX}" data-range-y="${rangeY}">
        <g class="fp-ghost-float">${ghostBody()}</g>
      </g>
    </g>`;
}

/** The same ghost as a small inline SVG for the phone tiles. */
export function ghostIcon(id) {
  return `
    <svg class="tile-ghost" data-ghost="tile:${esc(id)}" viewBox="-14 -16 28 36" aria-hidden="true">
      <g class="fp-ghost-float">${ghostBody()}</g>
    </svg>`;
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

function roomMarkup(room, info, { highlightId, visibleStatuses, lostItems, justReleased }) {
  const { x, y, w, h } = room.shape;
  const rx = x + GAP;
  const ry = y + GAP;
  const rw = w - GAP * 2;
  const rh = h - GAP * 2;

  const classes = ['fp-room', `fp-room--${info.status}`];
  if (visibleStatuses && !visibleStatuses.has(info.status)) classes.push('is-dimmed');
  if (highlightId) classes.push(room.id === highlightId ? 'is-highlighted' : 'is-faded');
  if (justReleased?.has(room.id)) classes.push('is-just-released');

  const statusLabel = ROOM_STATUS[info.status].label;
  const lost = lostItems.get(room.id) ?? [];
  const lostText = lost.length ? ` – ${lost.length} found item${lost.length === 1 ? '' : 's'}` : '';
  const sensorText = hasLiveSensor(room.id) ? ' – live sensor' : '';
  const description = `${room.label} – ${ROOM_TYPES[room.type]}, ${room.seats} seats – ${statusLabel}${sensorText}${lostText}`;
  const statusY = ry + rh - PAD - 4;
  const style = timing(room.id);

  return `
    <a href="#/room/${encodeURIComponent(room.id)}" class="${classes.join(' ')}" aria-label="${esc(description)}"${classes.includes('is-dimmed') ? ' aria-disabled="true" tabindex="-1"' : ''}>
      <title>${esc(description)}</title>
      <rect class="fp-room-shape" x="${rx}" y="${ry}" width="${rw}" height="${rh}" rx="12"></rect>
      <text class="fp-room-code" x="${rx + PAD}" y="${ry + PAD + 16}">${esc(room.label)}</text>
      <text class="fp-room-meta" x="${rx + PAD}" y="${ry + PAD + 38}">${esc(ROOM_TYPES[room.type])} · ${room.seats} seats</text>
      <g class="fp-room-status" style="${style}">
        ${info.status === 'booked' ? `<circle class="fp-status-ring" cx="${rx + PAD + 4}" cy="${statusY}" r="4"></circle>` : ''}
        <circle class="fp-status-dot" cx="${rx + PAD + 4}" cy="${statusY}" r="4"></circle>
        <text x="${rx + PAD + 16}" y="${statusY}" dominant-baseline="central">${esc(statusLabel)}</text>
      </g>
      ${info.status === 'ghosted' ? ghostMark(rx + rw - PAD - 30, ry + rh - PAD - 10, style, { // 30: room for the loop on the right
        id: room.id,
        rangeX: Math.round(rw - PAD * 2 - 20), // can fly to the left edge
        rangeY: Math.round(rh - PAD * 2 - 70), // stays below the room name
      }) : ''}
      ${lost.length ? lostMark(rx, ry, rw, rh, lost) : ''}
      ${hasLiveSensor(room.id) ? sensorBadge(rx + rw - PAD, ry + PAD) : ''}
    </a>`;
}

/**
 * @param floor          floor object from data/campus.js
 * @param statusIndex    Map roomId -> status info
 * @param options.highlightId      room to emphasise (others are faded)
 * @param options.visibleStatuses  Set of statuses to show; others are dimmed
 */
export function floorPlanSVG(floor, statusIndex, { highlightId = null, visibleStatuses = null, title = '', justReleased = null } = {}) {
  const { outline, corridor } = floor;
  const midY = corridor.y + corridor.h / 2;
  const lostItems = new Map();
  for (const item of FEATURES.lostAndFound ? getFoundItems() : []) {
    if (!lostItems.has(item.roomId)) lostItems.set(item.roomId, []);
    lostItems.get(item.roomId).push(item);
  }

  return `
    <svg class="floorplan-svg" viewBox="0 0 ${floor.width} ${floor.height}" role="group" aria-label="${esc(title || floor.label)}">
      ${ROOM_GRADIENTS}
      <rect class="fp-outline" x="${outline.x}" y="${outline.y}" width="${outline.w}" height="${outline.h}" rx="16"></rect>
      <line class="fp-corridor-line" x1="${corridor.x + 24}" y1="${midY}" x2="${corridor.x + corridor.w - 24}" y2="${midY}"></line>
      ${floor.facilities.map(facilityMarkup).join('')}
      ${floor.rooms.map((room) => roomMarkup(room, statusIndex.get(room.id), { highlightId, visibleStatuses, lostItems, justReleased })).join('')}
    </svg>
    ${roomTiles(floor, statusIndex, { highlightId, visibleStatuses, justReleased })}`;
}

/*
 * Phones: the wide floor plan would need sideways scrolling, so CSS shows this grid of room tiles
 * instead (same colours, same links). Only one of the two is visible at a time.
 */
function roomTiles(floor, statusIndex, { highlightId, visibleStatuses, justReleased }) {
  const rooms = [...floor.rooms].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  return `
    <div class="fp-tiles">
      ${rooms.map((room, i) => {
        const { status } = statusIndex.get(room.id);
        const classes = ['fp-tile', `fp-room--${status}`];
        if (visibleStatuses && !visibleStatuses.has(status)) classes.push('is-dimmed');
        if (highlightId) classes.push(room.id === highlightId ? 'is-highlighted' : 'is-faded');
        if (justReleased?.has(room.id)) classes.push('is-just-released');
        return `
          <a href="#/room/${encodeURIComponent(room.id)}" class="${classes.join(' ')}" style="--i:${i}"${classes.includes('is-dimmed') ? ' aria-disabled="true" tabindex="-1"' : ''}>
            <strong>${esc(room.label)}</strong>
            <span class="fp-tile-meta">${room.seats} seats</span>
            ${hasLiveSensor(room.id) ? `<span class="tile-sensor" title="This room has a live sensor"><svg viewBox="0 0 24 24" aria-hidden="true">${SENSOR_ICON}</svg>Live</span>` : ''}
            <span class="fp-tile-status"><i></i>${esc(ROOM_STATUS[status].label)}</span>
            ${status === 'ghosted' ? ghostIcon(room.id) : ''}
          </a>`;
      }).join('')}
    </div>`;
}
