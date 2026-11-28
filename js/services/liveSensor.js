/*
 * Bridge between the live Velxio room sensor (MQTT) and the app's presence data.
 *
 * While a sensor is trusted (online, sent a live message within 15 s) its reading IS the room's
 * presence, and the board decides: OCCUPIED checks a running reservation in, EMPTY releases it
 * immediately (the room turns ghosted and stays so until someone reserves it again).
 * The sensor always wins over the door screen's manual buttons.
 * UNKNOWN, stale or offline readings change nothing: the last known presence is kept.
 */
import { connectOccupancy, isTrusted } from '../../booking-integration/occupancy-client.js';
import { LIVE_SENSORS } from '../config.js';
import { now } from './clock.js';
import { notifyLive } from './live.js';
import { releaseBySensor } from './reservations.js';
import { setPresence } from './sensors.js';

const PRESENCE_BY_STATE = { OCCUPIED: true, EMPTY: false };
const sensorRooms = new Set(Object.values(LIVE_SENSORS.devices));
let occupancy = null;

function sync(roomId, sensor) {
  if (!sensorRooms.has(roomId) || !isTrusted(sensor, Date.now(), occupancy.options)) return;
  const present = PRESENCE_BY_STATE[sensor.state];
  if (present === undefined) return;
  const at = now();
  let changed = setPresence(roomId, present, at, 'sensor');
  // The board decides: EMPTY while a reservation is running releases it (room turns ghosted).
  if (!present && releaseBySensor(roomId, at)) changed = true;
  if (changed) notifyLive();
}

export function initLiveSensor() {
  if (!LIVE_SENSORS.enabled || occupancy) return;
  occupancy = connectOccupancy({
    topicPrefix: LIVE_SENSORS.topicPrefix,
    devices: LIVE_SENSORS.devices,
    onChange: sync,
    onConnection: notifyLive,
  });
}

/** True when this room has a live sensor installed (whether or not it is reachable right now). */
export function hasLiveSensor(roomId) {
  return LIVE_SENSORS.enabled && sensorRooms.has(roomId);
}

/**
 * @returns {null | { connected, trusted, state, online, lastSeenAgoMs, deviceId }}
 * null for rooms without a sensor.
 */
export function getLiveSensor(roomId) {
  if (!hasLiveSensor(roomId)) return null;
  const sensor = occupancy?.room(roomId) ?? null;
  const t = Date.now();
  return {
    connected: occupancy?.isConnected() ?? false,
    trusted: isTrusted(sensor, t, occupancy?.options),
    state: sensor?.state ?? null,
    online: sensor?.online ?? null,
    lastSeenAgoMs: sensor?.lastSeen ? t - sensor.lastSeen : null,
    deviceId: sensor?.deviceId ?? Object.keys(LIVE_SENSORS.devices).find((d) => LIVE_SENSORS.devices[d] === roomId),
  };
}

/** The sensor is live and controls presence, so manual presence buttons are locked. */
export function isSensorInControl(roomId) {
  return getLiveSensor(roomId)?.trusted ?? false;
}
