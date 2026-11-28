/*
 * Campus model: buildings -> floors -> rooms.
 * Layout is SIMULATED (inspired by the AAU Klagenfurt campus naming, e.g. Z.1.08, HS A = S.0.26).
 * Each floor is described as two rows of rooms along a corridor; geometry is computed below.
 * To use the real campus later, replace the generated `shape` values with real coordinates –
 * the rest of the app only reads `room.shape`, `floor.outline`, `floor.corridor` and `building.campusShape`.
 */
import { ROOM_TYPES } from '../config.js';

const PLAN = Object.freeze({ width: 1000, height: 440, padding: 20, corridor: 60 });

const DEFAULT_EQUIPMENT = Object.freeze({
  lecture: ['Projector', 'Microphone', 'Lecture capture'],
  seminar: ['Projector', 'Whiteboard'],
  lab: ['PC workstations', 'Projector'],
  study: ['Whiteboard', 'Screen'],
  meeting: ['Screen', 'Video conferencing'],
});

const room = (num, type, seats, w = 1, extra = {}) => ({ kind: 'room', num, type, seats, w, ...extra });
const facility = (label, w = 0.6) => ({ kind: 'facility', label, w });

const round = (n) => Math.round(n * 10) / 10;

function placeRow(items, y, height) {
  const innerWidth = PLAN.width - PLAN.padding * 2;
  const totalUnits = items.reduce((sum, item) => sum + item.w, 0);
  let x = PLAN.padding;

  return items.map((item) => {
    const width = (innerWidth * item.w) / totalUnits;
    const placed = { ...item, shape: { x: round(x), y: round(y), w: round(width), h: round(height) } };
    x += width;
    return placed;
  });
}

function floorLabel(level) {
  return level === 0 ? 'Ground floor' : `Floor ${level}`;
}

function buildFloor(buildingCode, level, northRow, southRow) {
  const { width, height, padding, corridor } = PLAN;
  const rowHeight = (height - padding * 2 - corridor) / 2;
  const corridorY = padding + rowHeight;

  const placed = [
    ...placeRow(northRow, padding, rowHeight),
    ...placeRow(southRow, corridorY + corridor, rowHeight),
  ];

  const rooms = [];
  const facilities = [];

  for (const item of placed) {
    if (item.kind === 'facility') {
      facilities.push({ label: item.label, shape: item.shape });
      continue;
    }
    const id = `${buildingCode}.${level}.${item.num}`;
    rooms.push({
      id,
      label: item.label ?? id,
      name: item.name ?? `${ROOM_TYPES[item.type]} ${id}`,
      buildingCode,
      level,
      type: item.type,
      seats: item.seats,
      equipment: item.equipment ?? DEFAULT_EQUIPMENT[item.type],
      accessible: item.accessible ?? true,
      // Lecture halls follow the official timetable: visible, but not bookable and never auto-released.
      bookable: item.bookable ?? item.type !== 'lecture',
      shape: item.shape,
    });
  }

  return {
    level,
    label: floorLabel(level),
    shortLabel: level === 0 ? 'G' : String(level),
    width,
    height,
    outline: { x: padding, y: padding, w: width - padding * 2, h: height - padding * 2 },
    corridor: { x: padding, y: round(corridorY), w: width - padding * 2, h: corridor },
    rooms,
    facilities,
  };
}

function building(code, name, description, campusShape, floorSpecs) {
  return {
    code,
    name,
    description,
    campusShape,
    floors: floorSpecs.map(([level, north, south]) => buildFloor(code, level, north, south)),
  };
}

// Kept simple for the demo: one building, one floor, six study rooms.
// The ids (Z.0.01 …) stay stable for the sensor and the database; people see "Study Room 1" etc.
const studyRoom = (n, seats, w, equipment) =>
  room(`0${n}`, 'study', seats, w, { label: `Study Room ${n}`, name: `Study Room ${n}`, equipment });

export const BUILDINGS = [
  building('Z', 'Central building', 'Central building', { x: 40, y: 110, w: 300, h: 80 }, [
    [0,
      [studyRoom(1, 8, 1.2, ['Whiteboard', 'Screen']), studyRoom(2, 4, 0.9, ['Whiteboard']), facility('Stairs'), studyRoom(3, 6, 1, ['Whiteboard', 'Screen'])],
      [studyRoom(4, 12, 1.4, ['Projector', 'Whiteboard', 'Video conferencing']), facility('WC'), studyRoom(5, 6, 1, ['Whiteboard']), studyRoom(6, 10, 1.1, ['Screen', 'Whiteboard'])]],
  ]),
];

export const ALL_ROOMS = BUILDINGS.flatMap((b) => b.floors.flatMap((f) => f.rooms));

const ROOMS_BY_ID = new Map(ALL_ROOMS.map((r) => [r.id, r]));

export function getBuilding(code) {
  return BUILDINGS.find((b) => b.code === code) ?? null;
}

export function getFloor(buildingCode, level) {
  return getBuilding(buildingCode)?.floors.find((f) => f.level === level) ?? null;
}

export function getRoom(id) {
  return ROOMS_BY_ID.get(id) ?? null;
}
