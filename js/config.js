export const APP_NAME = 'CampusRooms';

export const BOOKING_RULES = Object.freeze({
  // Rooms can be booked around the clock (a booking ends at midnight at the latest).
  openHour: 0,
  closeHour: 24,
  slotMinutes: 30,
  maxDurationMinutes: 180,
  maxDaysAhead: 7,
  // A booking with no check-in this long after its start is auto-cancelled and the room becomes "ghosted".
  // TESTING: 10 seconds so the live sensor demo ghosts a room quickly. Production value: 15 * 60.
  // Keep in sync with supabase/testing-grace.sql (the server applies the same rule).
  noShowGraceSeconds: 10,
  get noShowGraceLabel() {
    const s = this.noShowGraceSeconds;
    return s < 60 ? `${s} seconds` : `${Math.round(s / 60)} min`;
  },
  checkInOpensMinutesBefore: 10,
});

export const STATUS_ORDER = Object.freeze(['free', 'booked', 'ghosted']);

export const ROOM_STATUS = Object.freeze({
  free: { label: 'Free', description: 'Available right now' },
  booked: { label: 'Reserved', description: 'Someone has reserved this room' },
  ghosted: { label: 'Ghosted', description: 'Reserved, but nobody showed up – released' },
});

/*
 * Live room sensor (Velxio: XIAO ESP32-S3 + PIR + C4001), see booking-integration/instructions.md.
 * The board publishes to a public MQTT broker; the browser subscribes over a secure WebSocket.
 * topicPrefix must match MQTT_TOPIC_PREFIX in the firmware's config.h.
 * devices maps the firmware's DEVICE_ID to a campus room id.
 */
export const LIVE_SENSORS = Object.freeze({
  enabled: true,
  topicPrefix: 'velxio-occ-8z0q91ri',
  devices: Object.freeze({ 'xiao-esp32s3-room-01': 'Z.0.01' }),
});

/*
 * "Use my location" (Find page). The campus map is simulated, so GPS is mapped onto it:
 * `center` is where the middle of the simulated campus lies in the real world (default: roughly the
 * AAU Klagenfurt campus). The door screen's demo controls can move it to where you are standing,
 * or fake the position entirely (on campus / at home). Positions never leave the browser.
 */
export const GEO = Object.freeze({
  center: Object.freeze({ lat: 46.6167, lng: 14.2653 }),
  onCampusRadiusMeters: 350,
});

/* Parts of the app that can be switched off. Lost & found is hidden for now (all code is kept). */
export const FEATURES = Object.freeze({
  lostAndFound: false,
  home: false, // home page + "Create reservation" flow (booking now happens on the map)
  find: false, // "Free right now" list
});

export const ROOM_TYPES = Object.freeze({
  lecture: 'Lecture hall',
  seminar: 'Seminar room',
  lab: 'Computer lab',
  study: 'Group study room',
  meeting: 'Meeting room',
});

/*
 * Login emails. emailCodes: the email template contains {{ .Token }} (needs custom SMTP in Supabase),
 * so the "Check your email" screen asks for the code. The link in the email works either way.
 * codeLength must match Supabase → Authentication → Sign In / Providers → Email → "Email OTP Length".
 */
export const LOGIN = Object.freeze({
  emailCodes: false, // switch to true once custom SMTP + the code template are set up (supabase/README.md)
  codeLength: 6,
});
