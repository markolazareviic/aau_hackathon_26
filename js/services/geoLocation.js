/*
 * "Use my location": turns a GPS position (real or simulated) into a place on the simulated campus.
 *
 * Real mode asks the browser for permission and reads the device position. The simulated campus is
 * anchored at GEO.center (or a centre the demo controls saved), so a position becomes a point on the
 * campus map. Within GEO.onCampusRadiusMeters you are "on campus" at the nearest building; farther
 * away you are "away" and the app falls back to the normal room order.
 *
 * Demo modes (door screen → "Student location") skip GPS: pretend to stand at a building, or at home.
 * Everything stays in this browser (localStorage keys below are not synced to the cloud).
 */
import { GEO } from '../config.js';
import { BUILDINGS, getBuilding } from '../data/campus.js';
import { METERS_PER_UNIT } from './location.js';
import { load, remove, save } from './storage.js';

const MODE_KEY = 'geoMode';
const CENTER_KEY = 'geoCenter';
const EARTH_RADIUS = 6_371_000;
const HOME_DISTANCE_METERS = 2400;
const GPS_TIMEOUT_MS = 10_000;

/** 'real' = device GPS, a building code = pretend to stand there, 'home' = pretend to be off campus. */
export const GEO_MODES = Object.freeze([
  { value: 'real', label: 'Real GPS' },
  ...BUILDINGS.map((b) => ({ value: b.code, label: `At ${b.description.split(' · ')[0]}` })),
  { value: 'home', label: 'At home' },
]);

export function getGeoMode() {
  const mode = load(MODE_KEY, 'real');
  return GEO_MODES.some((m) => m.value === mode) ? mode : 'real';
}

export function setGeoMode(mode) {
  if (mode === 'real') remove(MODE_KEY);
  else save(MODE_KEY, mode);
}

export function getCampusCenter() {
  return load(CENTER_KEY, null) ?? GEO.center;
}

export function isCustomCenter() {
  return load(CENTER_KEY, null) !== null;
}

export function resetCampusCenter() {
  remove(CENTER_KEY);
}

// ---------------------------------------------------------------- geometry

// Middle of all buildings on the campus map = GEO.center in the real world.
const MAP_CENTER = (() => {
  const shapes = BUILDINGS.map((b) => b.campusShape);
  const minX = Math.min(...shapes.map((s) => s.x));
  const maxX = Math.max(...shapes.map((s) => s.x + s.w));
  const minY = Math.min(...shapes.map((s) => s.y));
  const maxY = Math.max(...shapes.map((s) => s.y + s.h));
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
})();

const toRad = (deg) => (deg * Math.PI) / 180;

/** Metres east/north of `from` (equirectangular; precise enough at campus scale). */
function offsetMeters(from, to) {
  return {
    east: toRad(to.lng - from.lng) * Math.cos(toRad((from.lat + to.lat) / 2)) * EARTH_RADIUS,
    north: toRad(to.lat - from.lat) * EARTH_RADIUS,
  };
}

function toMapPoint({ east, north }) {
  return { x: MAP_CENTER.x + east / METERS_PER_UNIT, y: MAP_CENTER.y - north / METERS_PER_UNIT };
}

function distanceToShape(p, s) {
  const dx = Math.max(s.x - p.x, 0, p.x - (s.x + s.w));
  const dy = Math.max(s.y - p.y, 0, p.y - (s.y + s.h));
  return Math.hypot(dx, dy) * METERS_PER_UNIT;
}

function nearestBuilding(point) {
  return BUILDINGS
    .map((b) => ({ building: b, meters: distanceToShape(point, b.campusShape) }))
    .sort((a, b) => a.meters - b.meters)[0];
}

function buildingCenter(code) {
  const s = getBuilding(code).campusShape;
  return { x: s.x + s.w / 2, y: s.y + s.h / 2 };
}

// ---------------------------------------------------------------- reading the position

function readGps() {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(Object.assign(new Error('unsupported'), { reason: 'unsupported' }));
    if (!window.isSecureContext) return reject(Object.assign(new Error('insecure'), { reason: 'insecure' }));
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy }),
      (err) => reject(Object.assign(new Error(err.message), { reason: err.code === err.PERMISSION_DENIED ? 'denied' : 'unavailable' })),
      { enableHighAccuracy: true, timeout: GPS_TIMEOUT_MS, maximumAge: 30_000 },
    );
  });
}

/** Demo control: the device's current GPS position becomes the middle of the simulated campus. */
export async function setCampusCenterHere() {
  const pos = await readGps();
  save(CENTER_KEY, { lat: pos.lat, lng: pos.lng });
  return pos;
}

/**
 * @returns {Promise<
 *   { status: 'campus', buildingCode, point: {x,y}, metersFromBuilding, accuracy, simulated } |
 *   { status: 'away', metersFromCampus, simulated } |
 *   { status: 'denied' | 'unavailable' | 'unsupported' | 'insecure' }>}
 */
export async function locate() {
  const mode = getGeoMode();

  if (mode === 'home') return { status: 'away', metersFromCampus: HOME_DISTANCE_METERS, simulated: true };
  if (mode !== 'real') {
    return { status: 'campus', buildingCode: mode, point: buildingCenter(mode), metersFromBuilding: 0, accuracy: 10, simulated: true };
  }

  let pos;
  try {
    pos = await readGps();
  } catch (error) {
    return { status: error.reason ?? 'unavailable' };
  }

  const offset = offsetMeters(getCampusCenter(), pos);
  const metersFromCampus = Math.hypot(offset.east, offset.north);
  if (metersFromCampus > GEO.onCampusRadiusMeters) {
    return { status: 'away', metersFromCampus: Math.round(metersFromCampus), simulated: false };
  }

  const point = toMapPoint(offset);
  const nearest = nearestBuilding(point);
  return {
    status: 'campus',
    buildingCode: nearest.building.code,
    point,
    metersFromBuilding: Math.round(nearest.meters),
    accuracy: Math.round(pos.accuracy),
    simulated: false,
  };
}
