export const APP_NAME = 'CampusRooms';

export const BOOKING_RULES = Object.freeze({
  openHour: 8,
  closeHour: 22,
  slotMinutes: 30,
  maxDurationMinutes: 180,
  maxDaysAhead: 7,
  // A booking with no check-in this long after its start is auto-cancelled and the room becomes "ghosted".
  noShowGraceMinutes: 15,
  checkInOpensMinutesBefore: 10,
});

export const STATUS_ORDER = Object.freeze(['free', 'booked', 'occupied', 'ghosted']);

export const ROOM_STATUS = Object.freeze({
  free: { label: 'Free', description: 'Available right now' },
  booked: { label: 'Booked', description: 'Reserved, waiting for check-in' },
  occupied: { label: 'Occupied', description: 'Reserved and checked in' },
  ghosted: { label: 'Ghosted', description: 'Booked, but nobody showed up – released' },
});

export const ROOM_TYPES = Object.freeze({
  lecture: 'Lecture hall',
  seminar: 'Seminar room',
  lab: 'Computer lab',
  study: 'Group study room',
  meeting: 'Meeting room',
});
