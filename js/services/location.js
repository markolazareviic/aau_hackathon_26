import { BUILDINGS, getBuilding, getFloor, getRoom } from '../data/campus.js';
import { load, remove, save } from './storage.js';

/* User location: { buildingCode, level, roomId?, source: 'gps' | 'manual' | 'qr' } */
const KEY = 'location';
const METERS_PER_UNIT = 0.8;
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

function haversineKm(lat1, lng1, lat2, lng2) {
  const rad = (d) => (d * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

/** Resolves to { building, km } – the nearest campus building to the device's GPS position. */
export function locateNearestBuilding() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Location is not available in this browser.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        let best = null;
        for (const building of BUILDINGS) {
          const km = haversineKm(coords.latitude, coords.longitude, building.geo.lat, building.geo.lng);
          if (!best || km < best.km) best = { building, km };
        }
        resolve(best);
      },
      (error) => reject(new Error(error.code === 1 ? 'Location permission was denied.' : 'Could not get your location.')),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  });
}
