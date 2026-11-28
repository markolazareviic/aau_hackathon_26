import { getBuilding, getFloor, getRoom } from '../data/campus.js';
import { load, remove, save } from './storage.js';

/*
 * User location: { buildingCode, level, roomId?, point?: {x,y}, source: 'manual' | 'qr' | 'gps' }
 * `point` (GPS only) is the exact spot on the campus map; GPS can't tell floors, so level is the ground floor.
 */
const KEY = 'location';
export const METERS_PER_UNIT = 0.8;
const METERS_PER_FLOOR = 15;
const WALK_METERS_PER_MIN = 80;

export function getLocation() {
  const loc = load(KEY);
  return loc && getFloor(loc.buildingCode, loc.level) ? loc : null;
}

export function setLocation(loc) {
  save(KEY, loc);
}

export function clearLocation() {
  remove(KEY);
}

export function describeLocation(loc) {
  const building = getBuilding(loc.buildingCode);
  if (loc.source === 'gps') return `${building.name} (GPS)`;
  const floor = getFloor(loc.buildingCode, loc.level);
  const near = loc.roomId ? ` · near ${getRoom(loc.roomId)?.label ?? loc.roomId}` : '';
  return `${building.name} · ${floor.label}${near}`;
}

function buildingPoint(building) {
  const s = building.campusShape;
  return { x: s.x + s.w / 2, y: s.y + s.h / 2 };
}

// Room position in campus-overview coordinates (floor plan scaled into the building outline).
function roomPoint(room) {
  const building = getBuilding(room.buildingCode);
  const floor = getFloor(room.buildingCode, room.level);
  const s = building.campusShape;
  const r = room.shape;
  return {
    x: s.x + ((r.x + r.w / 2) / floor.width) * s.w,
    y: s.y + ((r.y + r.h / 2) / floor.height) * s.h,
  };
}

function locationPoint(loc) {
  if (loc.point) return loc.point;
  const room = loc.roomId && getRoom(loc.roomId);
  return room ? roomPoint(room) : buildingPoint(getBuilding(loc.buildingCode));
}

/** Rough walking distance (corridors ≈ Manhattan distance) plus stairs. */
export function walkingDistance(loc, room) {
  const a = locationPoint(loc);
  const b = roomPoint(room);
  const floors = room.level - loc.level;
  const raw = (Math.abs(a.x - b.x) + Math.abs(a.y - b.y)) * METERS_PER_UNIT + Math.abs(floors) * METERS_PER_FLOOR;
  return { meters: Math.max(10, Math.round(raw / 10) * 10), floors };
}

export function describeDistance({ meters, floors }) {
  const n = Math.abs(floors);
  const floorText = n === 0 ? 'same floor' : `${n} floor${n > 1 ? 's' : ''} ${floors > 0 ? 'up' : 'down'}`;
  const minutes = Math.max(1, Math.round(meters / WALK_METERS_PER_MIN));
  return `~${meters} m · ${floorText} · ${minutes} min walk`;
}

export function campusPlanUrl(room) {
  return `https://campusplan.aau.at/?campus=1&q=${encodeURIComponent(room.id)}`;
}
