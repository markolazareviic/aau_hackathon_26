// occupancy-client.js - live room occupancy for the booking platform.
//
// Drop this file into the booking site (any static host, e.g. Vercel). It
// connects from the browser to the MQTT broker over a secure WebSocket,
// receives the occupancy JSON published by the Velxio / ESP32 room sensor,
// and tells the page which reserved rooms are "ghosted" (booked, but empty).
//
// No build step, no server code. Usage:
//
//   <script type="module">
//     import { connectOccupancy, isGhosted } from "./occupancy-client.js";
//     const occ = connectOccupancy({
//       topicPrefix: "velxio-occ-8z0q91ri",                 // = MQTT_TOPIC_PREFIX in config.h
//       devices: { "xiao-esp32s3-room-01": "room-101" },    // sensor DEVICE_ID -> your room id
//       onChange: (roomId, sensor) => render(),              // re-draw when anything changes
//     });
//     // in your render code, for a room with a booking covering "now":
//     if (isGhosted(booking, occ.room("room-101"))) { /* show as ghosted + bookable */ }
//   </script>

const MQTT_JS_URL = "https://unpkg.com/mqtt@5.10.1/dist/mqtt.min.js";

export const DEFAULTS = {
  brokerUrl: "wss://broker.hivemq.com:8884/mqtt", // must match MQTT_HOST in config.h
  username: undefined,                             // for a private broker (read-only user)
  password: undefined,
  staleAfterMs: 15000,  // sensor heartbeat is 5 s: 3 missed heartbeats = not trusted
  graceMs: 10 * 60 * 1000,   // booking start + grace before a no-show can be declared
  emptyForMs: 5 * 60 * 1000, // room must have been EMPTY this long (on top of the sensor's own confirmation)
  // EMPTY confirmed right after someone walked out through the door (sensor
  // confidence "high") is stronger evidence, so it may ghost sooner.
  highConfidenceEmptyForMs: 60 * 1000,
};

function loadMqttJs() {
  if (window.mqtt) return Promise.resolve(window.mqtt);
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = MQTT_JS_URL;
    s.onload = () => resolve(window.mqtt);
    s.onerror = () => reject(new Error("could not load mqtt.js from " + MQTT_JS_URL));
    document.head.appendChild(s);
  });
}

// Sensor view of one room, as kept by the client:
// {
//   deviceId, state: "OCCUPIED" | "EMPTY" | "UNKNOWN" | null,
//   online: true | false | null,   // from the broker's last-will status topic
//   live: bool,                    // a non-retained message arrived (not just the cached one)
//   lastSeen: ms (Date.now() when the last message arrived),
//   stateSince: ms (wall-clock estimate of when the current state began),
//   reason: why the sensor chose the state, e.g. "pir_confirmed_exit", "sustained_absence"
//   confidence: "high" (confirmed right after door activity) | "normal" | "low" (radar unusable)
//   scanMode: "quick_pir" | "quick_boot" | "idle"
//   lastMotionAt: ms (wall-clock time of the last PIR motion at the door, 0 = none seen)
//   sensorFault, degraded, mmwaveValid, raw (last JSON message)
// }
export function connectOccupancy(options) {
  const opt = { ...DEFAULTS, ...options };
  const rooms = new Map();             // roomId -> sensor view
  const deviceToRoom = opt.devices || {};
  let client = null;
  let connected = false;

  const roomFor = (deviceId) => deviceToRoom[deviceId] || deviceId;
  const view = (deviceId) => {
    const id = roomFor(deviceId);
    if (!rooms.has(id)) {
      rooms.set(id, { deviceId, state: null, online: null, live: false, lastSeen: 0,
                      stateSince: 0, reason: null, confidence: null, scanMode: null, lastMotionAt: 0, sensorFault: false, degraded: false, mmwaveValid: false, raw: null });
    }
    return [id, rooms.get(id)];
  };
  const changed = (id, v) => { try { opt.onChange && opt.onChange(id, v); } catch (e) { console.error(e); } };

  loadMqttJs().then((mqtt) => {
    client = mqtt.connect(opt.brokerUrl, {
      clientId: "booking-" + Math.random().toString(16).slice(2, 10),
      username: opt.username, password: opt.password,
      reconnectPeriod: 3000, clean: true,
    });
    client.on("connect", () => {
      connected = true;
      client.subscribe(`${opt.topicPrefix}/devices/+/occupancy`);
      client.subscribe(`${opt.topicPrefix}/devices/+/status`);
      opt.onConnection && opt.onConnection(true);
    });
    client.on("close", () => { if (connected) { connected = false; opt.onConnection && opt.onConnection(false); } });
    client.on("error", (e) => console.warn("occupancy mqtt:", e.message));
    client.on("message", (topic, payload, packet) => {
      const parts = topic.split("/");            // <prefix>/devices/<id>/<kind>
      const deviceId = parts[parts.length - 2];
      const kind = parts[parts.length - 1];
      const [id, v] = view(deviceId);
      const now = Date.now();
      if (kind === "status") {
        v.online = payload.toString() === "online";
        changed(id, v);
        return;
      }
      let msg;
      try { msg = JSON.parse(payload.toString()); } catch { return; }
      if (msg.type !== "occupancy" || !msg.occupancy) return;
      const o = msg.occupancy;
      // A retained message is the broker's cached copy and may be old: use it
      // to draw the room immediately, but only trust it once live messages flow.
      if (!packet.retain) v.live = true;
      v.lastSeen = now;
      v.state = o.state;
      // Device clock is uptime; convert "state since" to wall-clock time.
      v.stateSince = now - Math.max(0, (msg.timestamp_ms || 0) - (o.since_ms || 0));
      v.reason = o.reason || null;
      v.confidence = o.confidence || null;      // schema 2+
      v.scanMode = o.scan_mode || null;
      if (msg.pir && msg.pir.events > 0) {
        v.lastMotionAt = now - Math.max(0, (msg.timestamp_ms || 0) - (msg.pir.last_motion_ms || 0));
      }
      v.sensorFault = !!o.sensor_fault;
      v.degraded = !!o.degraded;
      v.mmwaveValid = !!(msg.mmwave && msg.mmwave.valid);
      v.raw = msg;
      changed(id, v);
    });
  }).catch((e) => console.error(e));

  // Freshness can expire without any message arriving: re-notify every second.
  const timer = setInterval(() => rooms.forEach((v, id) => changed(id, v)), 1000);

  return {
    room: (roomId) => rooms.get(roomId) || null,
    rooms: () => new Map(rooms),
    isConnected: () => connected,
    trusted: (roomId, now = Date.now()) => isTrusted(rooms.get(roomId), now, opt),
    close: () => { clearInterval(timer); client && client.end(); },
    options: opt,
  };
}

// True when the sensor data for a room is current enough to act on.
export function isTrusted(sensor, now = Date.now(), opt = DEFAULTS) {
  return !!sensor && sensor.live && sensor.online !== false &&
         now - sensor.lastSeen <= (opt.staleAfterMs ?? DEFAULTS.staleAfterMs);
}

// The ghosting rule. booking = { start: Date|ms, end: Date|ms } covering now.
// A booked room becomes "ghosted" only when ALL of these hold:
//   - the booking is active and its grace period is over
//   - the sensor is online and sent a live message within staleAfterMs
//   - the sensor says EMPTY (never UNKNOWN), and has said so for emptyForMs
//     (or highConfidenceEmptyForMs when the EMPTY was confirmed right after
//     someone walked out through the door)
// Anything uncertain keeps the reservation: a broken or offline sensor must
// never give a room away.
export function isGhosted(booking, sensor, now = Date.now(), opt = DEFAULTS) {
  if (!booking || !sensor) return false;
  const start = +new Date(booking.start), end = +new Date(booking.end);
  if (!(start <= now && now < end)) return false;
  if (now - start < (opt.graceMs ?? DEFAULTS.graceMs)) return false;
  if (!isTrusted(sensor, now, opt)) return false;
  if (sensor.state !== "EMPTY") return false;
  const need = sensor.confidence === "high"
    ? (opt.highConfidenceEmptyForMs ?? DEFAULTS.highConfidenceEmptyForMs)
    : (opt.emptyForMs ?? DEFAULTS.emptyForMs);
  return now - sensor.stateSince >= need;
}
