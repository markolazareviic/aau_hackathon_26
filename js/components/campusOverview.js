import { STATUS_ORDER } from '../config.js';
import { countStatuses } from '../services/roomStatus.js';
import { esc } from '../utils/dom.js';

const VIEWBOX = { w: 470, h: 300 };

function statusBar(counts, total, x, y, width) {
  let offset = x;
  return STATUS_ORDER.filter((s) => counts[s] > 0)
    .map((status) => {
      const w = (width * counts[status]) / total;
      const segment = `<rect class="status-bar-${status}" x="${offset}" y="${y}" width="${w}" height="6"></rect>`;
      offset += w;
      return segment;
    })
    .join('');
}

function buildingMarkup(building, statusIndex, selectedCode) {
  const { x, y, w, h } = building.campusShape;
  const rooms = building.floors.flatMap((f) => f.rooms);
  const counts = countStatuses(rooms, statusIndex);
  const available = counts.free + counts.ghosted;
  const cx = x + w / 2;
  const label = `${building.name}: ${available} of ${rooms.length} rooms available`;

  return `
    <a href="#/map?b=${building.code}" class="campus-building${building.code === selectedCode ? ' is-selected' : ''}"
       aria-label="${esc(label)}">
      <title>${esc(label)}</title>
      <rect class="campus-building-shape" x="${x}" y="${y}" width="${w}" height="${h}" rx="6"></rect>
      <text class="campus-code" x="${cx}" y="${y + h / 2 - 4}" text-anchor="middle">${esc(building.code)}</text>
      <text class="campus-meta" x="${cx}" y="${y + h / 2 + 14}" text-anchor="middle">${available}/${rooms.length} free</text>
      ${statusBar(counts, rooms.length, x + 10, y + h - 14, w - 20)}
    </a>`;
}

export function campusOverviewSVG(buildings, statusIndex, selectedCode) {
  return `
    <svg class="campus-svg" viewBox="0 0 ${VIEWBOX.w} ${VIEWBOX.h}" role="group" aria-label="Campus overview">
      <rect class="campus-ground" x="0" y="0" width="${VIEWBOX.w}" height="${VIEWBOX.h}" rx="10"></rect>
      <path class="campus-path" d="M300 90 V110 M300 190 V220 M120 150 H150" aria-hidden="true"></path>
      ${buildings.map((b) => buildingMarkup(b, statusIndex, selectedCode)).join('')}
    </svg>`;
}
