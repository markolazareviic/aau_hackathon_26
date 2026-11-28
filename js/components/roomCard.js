import { ROOM_TYPES } from '../config.js';
import { esc } from '../utils/dom.js';
import { describeStatus, statusBadge } from './status.js';

export function roomCard(room, info) {
  return `
    <a class="room-card room-card--${info.status}" href="#/room/${encodeURIComponent(room.id)}">
      <div class="room-card-head">
        <strong>${esc(room.label)}</strong>
        ${statusBadge(info.status)}
      </div>
      <div class="room-card-meta">${esc(ROOM_TYPES[room.type])} · ${room.seats} seats</div>
      <div class="room-card-info">${esc(describeStatus(info))}</div>
    </a>`;
}
