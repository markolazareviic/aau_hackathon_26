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

// Approximate GPS positions (AAU Klagenfurt area), used to pick the nearest building.
const GEO = {
  Z: { lat: 46.6166, lng: 14.2653 },
  S: { lat: 46.6159, lng: 14.2653 },
  N: { lat: 46.6173, lng: 14.2653 },
  V: { lat: 46.6166, lng: 14.2638 },
};

function building(code, name, description, campusShape, floorSpecs) {
  return {
    code,
    name,
    description,
    campusShape,
    geo: GEO[code],
    floors: floorSpecs.map(([level, north, south]) => buildFloor(code, level, north, south)),
  };
}

export const BUILDINGS = [
  building('Z', 'Zentralgebäude', 'Central building', { x: 150, y: 110, w: 300, h: 80 }, [
    [0,
      [room('01', 'seminar', 30, 2), room('03', 'study', 8), facility('Stairs'), room('05', 'meeting', 12), facility('WC')],
      [room('02', 'lab', 24, 2), room('04', 'study', 6), room('06', 'seminar', 36, 2), facility('Lift', 0.5)]],
    [1,
      [room('08', 'seminar', 40, 2), room('09', 'seminar', 36, 2), facility('Stairs'), room('11', 'study', 6), facility('WC')],
      [room('02', 'lab', 30, 2), room('04', 'meeting', 10), room('06', 'study', 8), room('10', 'seminar', 28, 1.5), facility('Lift', 0.5)]],
    [2,
      [room('15', 'seminar', 32, 2), room('17', 'study', 6), facility('Stairs'), room('19', 'study', 6), facility('WC')],
      [room('12', 'meeting', 14), room('14', 'lab', 28, 2), room('16', 'seminar', 24, 1.5), facility('Lift', 0.5)]],
  ]),

  building('S', 'Südtrakt', 'South wing · lecture halls', { x: 180, y: 220, w: 240, h: 70 }, [
    [0,
      [room('26', 'lecture', 602, 3, { label: 'HS A', name: 'Lecture hall HS A' }), facility('Stairs'), room('18', 'lecture', 220, 2, { label: 'HS B', name: 'Lecture hall HS B' })],
      [room('10', 'lecture', 120, 2, { label: 'HS 1', name: 'Lecture hall HS 1' }), room('12', 'lecture', 120, 2, { label: 'HS 2', name: 'Lecture hall HS 2' }), facility('WC'), room('14', 'seminar', 40, 1.5)]],
    [1,
      [room('21', 'seminar', 45, 2), room('23', 'seminar', 45, 2), facility('Stairs'), room('25', 'study', 8)],
      [room('20', 'lecture', 90, 2, { label: 'HS 3', name: 'Lecture hall HS 3' }), room('22', 'lecture', 90, 2, { label: 'HS 4', name: 'Lecture hall HS 4' }), facility('WC'), room('24', 'meeting', 12)]],
  ]),

  building('N', 'Nordtrakt', 'North wing · labs & study rooms', { x: 180, y: 20, w: 240, h: 70 }, [
    [0,
      [room('01', 'lab', 30, 2), room('03', 'lab', 30, 2), facility('Stairs'), room('05', 'study', 6)],
      [room('02', 'study', 6), room('04', 'study', 6), room('06', 'study', 8), facility('WC'), room('08', 'meeting', 10)]],
    [1,
      [room('42', 'seminar', 34, 2), room('44', 'lab', 26, 2), facility('Stairs'), room('46', 'study', 6)],
      [room('41', 'study', 6), room('43', 'study', 6), room('45', 'meeting', 12), facility('WC'), room('47', 'seminar', 24, 1.5)]],
    [2,
      [room('71', 'seminar', 30, 2), room('73', 'study', 8), facility('Stairs'), room('75', 'meeting', 16, 1.5)],
      [room('70', 'lab', 24, 2), room('72', 'study', 6), facility('WC'), room('74', 'seminar', 28, 1.5)]],
  ]),

  building('V', 'Vorstufengebäude', 'West building · seminar rooms', { x: 20, y: 110, w: 100, h: 80 }, [
    [0,
      [room('01', 'seminar', 30, 2), facility('Stairs'), room('03', 'study', 8)],
      [room('02', 'seminar', 30, 2), facility('WC'), room('04', 'meeting', 10)]],
    [1,
      [room('04', 'seminar', 36, 2), facility('Stairs'), room('27', 'seminar', 30, 2)],
      [room('34', 'seminar', 40, 2), facility('WC'), room('36', 'study', 8)]],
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
