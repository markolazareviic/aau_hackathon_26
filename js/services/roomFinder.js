import { BOOKING_RULES } from '../config.js';
import { ALL_ROOMS, getRoom } from '../data/campus.js';
import { freeUntil } from './bookingRules.js';
import { now } from './clock.js';
import { walkingDistance } from './location.js';
import { expireNoShows } from './reservations.js';
import { buildStatusIndex } from './roomStatus.js';

const MIN_FREE_MINUTES = BOOKING_RULES.slotMinutes;

/**
 * Bookable rooms that are free from `start` for at least one slot, nearest first.
 * @returns {{ room, until: Date, minutesFree: number, ghost: boolean, distance: object|null }[]}
 */
export function findFreeRooms({ at = now(), start = at, location = null, minSeats = 0, buildingCode = '', excludeId = null } = {}) {
  const reservations = expireNoShows(at);
  const statusIndex = buildStatusIndex(at);
  const isNow = start <= at;
  const from = isNow ? at : start;
  const results = [];

  for (const room of ALL_ROOMS) {
    if (!room.bookable || room.id === excludeId || room.seats < minSeats) continue;
    if (buildingCode && room.buildingCode !== buildingCode) continue;

    const until = freeUntil(room.id, from, reservations);
    const minutesFree = Math.floor((until - from) / 60_000);
    if (minutesFree < MIN_FREE_MINUTES) continue;

    results.push({
      room,
      until,
      minutesFree,
      ghost: isNow && statusIndex.get(room.id).status === 'ghosted',
      distance: location ? walkingDistance(location, room) : null,
    });
  }

  return results.sort(
    (a, b) => (a.distance && b.distance ? a.distance.meters - b.distance.meters : 0) || b.minutesFree - a.minutesFree,
  );
}

export function nearestFreeRooms(roomId, at = now(), limit = 2) {
  const room = getRoom(roomId);
  const location = { buildingCode: room.buildingCode, level: room.level, roomId };
  return findFreeRooms({ at, location, excludeId: roomId }).slice(0, limit);
}
