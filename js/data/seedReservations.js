/*
 * Demo reservations generated relative to the current time, so the map always shows a mix of statuses.
 * Deterministic per room and day: reloading the page gives the same picture.
 */
import { BOOKING_RULES } from '../config.js';
import { addMinutes, atTime, dateKey, floorToMinutes, startOfDay } from '../utils/time.js';

const TITLES = ['Study group', 'Exam prep', 'Tutorial', 'Project meeting', 'Lecture', 'Seminar', 'Workshop', 'Office hours'];
const DAY_SLOTS = [9, 11, 13, 15, 17, 19];

function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (rand, list) => list[Math.floor(rand() * list.length)];

function makeReservation(room, start, durationMinutes, rand, { checkedIn }) {
  const closing = atTime(start, BOOKING_RULES.closeHour);
  const requestedEnd = addMinutes(start, durationMinutes);
  const end = start < closing && requestedEnd > closing ? closing : requestedEnd;
  return {
    id: `seed-${room.id}-${start.getTime()}`,
    roomId: room.id,
    userId: 'seed',
    title: room.bookable ? pick(rand, TITLES) : 'Lecture',
    start: start.toISOString(),
    end: end.toISOString(),
    status: 'active',
    checkedInAt: checkedIn || !room.bookable ? addMinutes(start, 4).toISOString() : null,
    createdAt: addMinutes(start, -24 * 60).toISOString(),
    source: 'seed',
  };
}

function overlaps(a, b) {
  return Date.parse(a.start) < Date.parse(b.end) && Date.parse(b.start) < Date.parse(a.end);
}

export function createSeedReservations(rooms, at) {
  const nowRounded = floorToMinutes(at, 5);
  const day = startOfDay(at);
  const dayKey = dateKey(at);
  const result = [];

  for (const room of rooms) {
    const rand = mulberry32(hash(`${room.id}|${dayKey}`));
    const roomReservations = [];
    const scenario = rand();

    // Scenario for "right now": ~40% free, 20% booked, 25% occupied, 15% ghosted.
    if (scenario < 0.2) {
      const start = addMinutes(nowRounded, -pick(rand, [0, 5, 10]));
      roomReservations.push(makeReservation(room, start, pick(rand, [60, 90]), rand, { checkedIn: false }));
    } else if (scenario < 0.45) {
      const start = addMinutes(nowRounded, -pick(rand, [15, 30, 45, 60]));
      roomReservations.push(makeReservation(room, start, pick(rand, [90, 120]), rand, { checkedIn: true }));
    } else if (scenario < 0.6) {
      const start = addMinutes(nowRounded, -pick(rand, [20, 30, 40]));
      roomReservations.push(makeReservation(room, start, pick(rand, [60, 90]), rand, { checkedIn: false }));
    }

    // Other bookings spread over the day (never covering "now", so the scenario above stays in control).
    for (const hour of DAY_SLOTS) {
      if (rand() > 0.35) continue;
      const start = atTime(day, hour, rand() < 0.5 ? 0 : 30);
      const candidate = makeReservation(room, start, pick(rand, [60, 90, 120]), rand, { checkedIn: false });
      const coversNow = Date.parse(candidate.start) <= at.getTime() && at.getTime() < Date.parse(candidate.end);
      if (coversNow || roomReservations.some((r) => overlaps(r, candidate))) continue;

      if (Date.parse(candidate.end) <= at.getTime() && rand() < 0.8) {
        candidate.checkedInAt = addMinutes(start, 4).toISOString();
      }
      roomReservations.push(candidate);
    }

    result.push(...roomReservations);
  }

  return result;
}
