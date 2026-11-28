/*
 * Door screen: what the PSoC Edge board shows at the room door (800×480 touch display),
 * plus controls that simulate the board's sensors and a demo clock.
 */
import { BOOKING_RULES, FEATURES, ROOM_STATUS } from '../config.js';
import { ALL_ROOMS, BUILDINGS, getBuilding, getFloor, getRoom } from '../data/campus.js';
import { formatCountdown, realityModel } from '../components/reality.js';
import { showToast } from '../components/toast.js';
import { getClockSpeed, isDemoClock, jumpMinutes, now, resetClock, setClockSpeed } from '../services/clock.js';
import { reportFoundItem } from '../services/foundItems.js';
import { notifyLive, onLiveUpdate } from '../services/live.js';
import { describeDistance } from '../services/location.js';
import { checkIn, clearDemoBookings, fillAllRoomsForDemo, quickBook, startDemoNoShow } from '../services/reservations.js';
import { nearestFreeRooms } from '../services/roomFinder.js';
import { buildStatusIndex } from '../services/roomStatus.js';
import {
  GEO_MODES,
  getCampusCenter,
  getGeoMode,
  isCustomCenter,
  resetCampusCenter,
  setCampusCenterHere,
  setGeoMode,
} from '../services/geoLocation.js';
import { getLiveSensor, isSensorInControl } from '../services/liveSensor.js';
import { clearPresence, getPresenceOverrides, readSensors, setPresence } from '../services/sensors.js';
import { load, save } from '../services/storage.js';
import { createViewRoot, esc, setHTML } from '../utils/dom.js';
import { formatTime } from '../utils/time.js';

const LAST_ROOM_KEY = 'doorRoom';
const DEFAULT_ROOM = 'Z.0.01';
const FLASH_MS = 3500;
const MAX_LOG = 8;
const LOST_ITEMS = ['Phone', 'Keys', 'Wallet', 'Bottle', 'Bag', 'Laptop', 'Clothing', 'Other'];

const SCREEN_TEXT = {
  free: { word: 'FREE', sub: 'Walk in and tap “Use now”, or book on your phone' },
  booked: { word: 'RESERVED', sub: 'Waiting for check-in' },
  inUse: { word: 'RESERVED', sub: 'In use – please do not disturb' },
  ghosted: { word: 'GHOST BOOKING', sub: 'Nobody came. The room is free – just walk in' },
};

const bookableRooms = ALL_ROOMS.filter((r) => r.bookable);
const FAST_GRACE = BOOKING_RULES.noShowGraceSeconds < 60;

// Status of the live Velxio sensor installed in this room (only rendered for rooms that have one).
function liveSensorHtml(live) {
  let tone;
  let text;
  if (live.trusted) {
    tone = 'on';
    text = `Live sensor in control · reports <strong>${esc(live.state ?? '–')}</strong> · last message ${Math.round(live.lastSeenAgoMs / 1000)} s ago`;
  } else if (!live.connected) {
    tone = 'off';
    text = 'Live sensor: connecting to the MQTT broker…';
  } else if (live.online === false) {
    tone = 'off';
    text = 'Live sensor offline (Velxio simulation stopped) · last known presence kept, manual buttons enabled';
  } else if (live.lastSeenAgoMs === null) {
    tone = 'off';
    text = 'Live sensor: waiting for the Velxio simulation · press Run in Velxio';
  } else {
    tone = 'off';
    text = 'Live sensor: no live message for 15 s+ · last known presence kept, manual buttons enabled';
  }
  return `<p class="live-sensor live-sensor--${tone}"><span class="live-sensor-dot" aria-hidden="true"></span>
    <span>${text} <span class="muted">(${esc(live.deviceId)})</span></span></p>`;
}

function roomOptions(selectedId) {
  return BUILDINGS.map((b) => {
    const options = bookableRooms
      .filter((r) => r.buildingCode === b.code)
      .map((r) => `<option value="${esc(r.id)}"${r.id === selectedId ? ' selected' : ''}>${esc(r.label)} · ${r.seats} seats</option>`)
      .join('');
    return `<optgroup label="${esc(b.name)}">${options}</optgroup>`;
  }).join('');
}

export function renderDoorView(container, { params }) {
  const requested = params.id && getRoom(params.id);
  if (!requested?.bookable) {
    const fallback = getRoom(load(LAST_ROOM_KEY))?.bookable ? load(LAST_ROOM_KEY) : DEFAULT_ROOM;
    location.replace(`#/door/${encodeURIComponent(fallback)}`);
    return null;
  }

  const room = requested;
  const building = getBuilding(room.buildingCode);
  const floor = getFloor(room.buildingCode, room.level);
  save(LAST_ROOM_KEY, room.id);

  const root = createViewRoot(container, 'view view-door');
  const state = { mode: 'main', flash: null, log: [], lastStatus: null };

  root.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Door screen</h1>
        <p class="muted">What the PSoC Edge board shows at the door. Use the controls below to simulate its sensors.</p>
      </div>
      <label class="field door-room-picker">
        <span class="field-label">Room</span>
        <select data-room-select>${roomOptions(room.id)}</select>
      </label>
    </div>

    <div class="door-frame">
      <div class="door-screen" data-screen></div>
    </div>

    <div class="door-sim">
      <section class="card" aria-labelledby="sensor-title">
        <h2 class="card-title" id="sensor-title">Room sensor (simulated radar + CO₂)</h2>
        <div class="button-group" role="group" aria-label="Presence" data-presence-group></div>
        <p class="muted door-readout" data-sensor-readout></p>
        <div data-live-sensor></div>
      </section>

      <section class="card" aria-labelledby="clock-title">
        <h2 class="card-title" id="clock-title">Demo clock</h2>
        <p class="door-readout" data-clock-readout></p>
        <div class="button-group" role="group" aria-label="Clock speed" data-speed-group></div>
        <div class="button-group">
          <button type="button" class="btn btn--ghost" data-jump="5">+5 min</button>
          <button type="button" class="btn btn--ghost" data-jump="15">+15 min</button>
          <button type="button" class="btn btn--ghost" data-reset-clock>Real time</button>
        </div>
      </section>

      <section class="card" aria-labelledby="geo-title">
        <h2 class="card-title" id="geo-title">Student location (demo)</h2>
        <p class="muted">What “Use my location” on the Find page sees in this browser.</p>
        <div class="button-group" role="group" aria-label="Student location" data-geo-modes></div>
        <p class="muted door-readout" data-geo-readout></p>
        <div class="button-group">
          <button type="button" class="btn btn--ghost" data-geo-center="here">Campus is where I stand</button>
          <button type="button" class="btn btn--ghost" data-geo-center="reset">Default campus</button>
        </div>
      </section>

      <section class="card" aria-labelledby="scenario-title">
        <h2 class="card-title" id="scenario-title">Demo scenario</h2>
        <p class="muted">Someone books ${esc(room.label)} from now and nobody shows up.
          ${FAST_GRACE
            ? `If nobody is detected within ${BOOKING_RULES.noShowGraceLabel}, the room becomes a ghost booking.`
            : `The clock runs ×60, so the ${BOOKING_RULES.noShowGraceLabel} rule passes in seconds.`}</p>
        <div class="button-group">
          <button type="button" class="btn" data-demo-ghost>Start ghost booking</button>
          <button type="button" class="btn btn--ghost" data-demo-fill>Fill all rooms</button>
          <button type="button" class="btn btn--ghost" data-demo-clear>Clear demo bookings</button>
          <a class="btn btn--ghost" href="#/room/${encodeURIComponent(room.id)}">Open room page</a>
        </div>
        <ol class="event-log" data-log></ol>
      </section>
    </div>`;

  const el = {
    screen: root.querySelector('[data-screen]'),
    presence: root.querySelector('[data-presence-group]'),
    sensorReadout: root.querySelector('[data-sensor-readout]'),
    liveSensor: root.querySelector('[data-live-sensor]'),
    clockReadout: root.querySelector('[data-clock-readout]'),
    speed: root.querySelector('[data-speed-group]'),
    geoModes: root.querySelector('[data-geo-modes]'),
    geoReadout: root.querySelector('[data-geo-readout]'),
    log: root.querySelector('[data-log]'),
  };

  function log(text) {
    state.log.unshift({ time: formatTime(now()), text });
    state.log.length = Math.min(state.log.length, MAX_LOG);
  }

  function flash(text) {
    state.flash = { text, until: Date.now() + FLASH_MS };
  }

  function logTransition(info) {
    if (state.lastStatus && state.lastStatus !== info.status) {
      const reason = {
        ghosted: `Nobody came within ${BOOKING_RULES.noShowGraceLabel} → booking released`,
        booked: 'Booking started – waiting for check-in',
        free: 'Room is free',
      }[info.status];
      log(`${ROOM_STATUS[state.lastStatus].label} → ${ROOM_STATUS[info.status].label}: ${reason}`);
    }
    state.lastStatus = info.status;
  }

  function screenBody(info, model, at) {
    if (state.mode === 'lost') {
      return `
        <div class="ds-lost">
          <div class="ds-heading">What did you find?</div>
          <div class="ds-lost-grid">
            ${LOST_ITEMS.map((item) => `<button type="button" class="ds-btn" data-lost-item="${item}">${item}</button>`).join('')}
          </div>
          <button type="button" class="ds-btn ds-btn--ghost" data-door="cancel">Cancel</button>
        </div>`;
    }

    const countdown = model.countdown
      ? `<div class="ds-countdown">
           Released in <strong>${formatCountdown(model.countdown.remainingMs)}</strong>
           ${model.nudged ? '<span>· booker reminded</span>' : ''}
           <span class="ds-progress"><span style="width:${Math.round(model.countdown.progress * 100)}%"></span></span>
         </div>`
      : '';

    const nearest = info.status === 'booked' ? nearestFreeRooms(room.id, at, 1)[0] : null;
    const nearestHtml = nearest
      ? `<div class="ds-nearest">Need a room? <strong>${esc(nearest.room.label)}</strong> is free${nearest.ghost ? ' (ghost booking)' : ''} ·
           ${nearest.room.seats} seats · ${esc(describeDistance(nearest.distance))}</div>`
      : '';

    const primary = {
      free: '<button type="button" class="ds-btn ds-btn--primary" data-door="use">Use now</button>',
      booked: '<button type="button" class="ds-btn ds-btn--primary" data-door="check-in">Check in</button>',
      ghosted: '', // no claiming: whoever walks in first turns the room "In use" (sensor)
    }[info.checkedIn ? 'ghosted' : info.status];

    return `
      <div class="ds-reality">
        <div class="ds-col">
          <span class="ds-label">Calendar</span>
          <strong>${esc(model.calendar.title)}</strong>
          <span>${esc(model.calendar.detail)}</span>
        </div>
        <div class="ds-col${model.tone === 'mismatch' ? ' ds-col--alert' : ''}">
          <span class="ds-label">Room sensor</span>
          <strong>${esc(model.sensor.title)}</strong>
          <span>${esc(model.sensor.detail)}</span>
        </div>
      </div>
      ${countdown}
      ${nearestHtml}
      <div class="ds-actions">
        ${primary}
        ${FEATURES.lostAndFound ? '<button type="button" class="ds-btn ds-btn--ghost" data-door="lost">Report lost item</button>' : ''}
      </div>`;
  }

  function renderScreen(info, sensors, at) {
    const model = realityModel(info, sensors, at);
    const text = SCREEN_TEXT[info.checkedIn ? 'inUse' : info.status];
    const flashHtml = state.flash && state.flash.until > Date.now()
      ? `<div class="ds-flash" role="status">${esc(state.flash.text)}</div>`
      : '';

    setHTML(el.screen, `
      <div class="ds ds--${info.status}">
        <div class="ds-top">
          <div>
            <div class="ds-room">${esc(room.label)}</div>
            <div class="ds-where">${esc(building.name)} · ${esc(floor.label)} · ${room.seats} seats</div>
          </div>
          <div class="ds-clock">${formatTime(at)}</div>
        </div>
        <div class="ds-band">
          <div class="ds-status">${text.word}</div>
          <div class="ds-sub">${esc(text.sub)}</div>
        </div>
        <div class="ds-body">${screenBody(info, model, at)}</div>
        ${flashHtml}
      </div>`);
  }

  function renderControls(sensors, at) {
    const override = getPresenceOverrides()[room.id];
    const live = getLiveSensor(room.id);
    const locked = live?.trusted ?? false;
    const mode = locked ? 'sensor' : override ? (override.present ? 'present' : 'empty') : 'auto';
    const pressed = (value) => `aria-pressed="${mode === value}"${locked ? ' disabled' : ''}`;
    setHTML(el.presence, `
      <button type="button" class="btn btn--toggle" data-presence="present" ${pressed('present')}>Person in room</button>
      <button type="button" class="btn btn--toggle" data-presence="empty" ${pressed('empty')}>Room empty</button>
      <button type="button" class="btn btn--toggle" data-presence="auto" ${pressed('auto')}>Follow schedule</button>`);
    const sourceText = { sensor: 'live Velxio sensor', board: 'manual signal', schedule: 'derived from the schedule' };
    setHTML(el.sensorReadout,
      `${sensors.present ? 'Person detected' : 'No one detected'} · CO₂ ${sensors.co2} ppm · ${sourceText[sensors.source]}`);
    setHTML(el.liveSensor, live ? liveSensorHtml(live) : '');

    const speed = getClockSpeed();
    setHTML(el.clockReadout, `<strong>${formatTime(at)}</strong> ${isDemoClock() ? `· demo time ×${speed}` : '· real time'}`);
    setHTML(el.speed, `
      <button type="button" class="btn btn--toggle" data-speed="1" aria-pressed="${speed === 1}">×1</button>
      <button type="button" class="btn btn--toggle" data-speed="60" aria-pressed="${speed === 60}">×60 (1 min = 1 s)</button>`);

    const geoMode = getGeoMode();
    setHTML(el.geoModes, GEO_MODES.map((m) => `
      <button type="button" class="btn btn--toggle" data-geo-mode="${m.value}" aria-pressed="${geoMode === m.value}">${esc(m.label)}</button>`).join(''));
    const center = getCampusCenter();
    setHTML(el.geoReadout, geoMode === 'real'
      ? `Real GPS · campus centre ${center.lat.toFixed(4)}, ${center.lng.toFixed(4)} ${isCustomCenter() ? '(set here)' : '(default: AAU Klagenfurt)'}`
      : `Pretending: ${esc(GEO_MODES.find((m) => m.value === geoMode).label.toLowerCase())} · no GPS used`);

    setHTML(el.log, state.log.length
      ? state.log.map((e) => `<li><span class="muted">${e.time}</span> ${esc(e.text)}</li>`).join('')
      : '<li class="muted">Events will appear here.</li>');
  }

  function update() {
    const at = now();
    const info = buildStatusIndex(at).get(room.id);
    const sensors = readSensors(room, info, at);
    logTransition(info);
    renderScreen(info, sensors, at);
    renderControls(sensors, at);
  }

  function refresh() {
    notifyLive();
    update();
  }

  function doorAction(action) {
    const at = now();
    const info = buildStatusIndex(at).get(room.id);

    if (action === 'lost' || action === 'cancel') {
      state.mode = action === 'lost' ? 'lost' : 'main';
      return update();
    }

    let result;
    if (action === 'check-in') result = checkIn(info.reservation.id, at, 'door');
    if (action === 'use') {
      result = quickBook(room.id, { at, checkedIn: true, title: 'Walk-in' });
      if (result.ok && !isSensorInControl(room.id)) setPresence(room.id, true, at);
    }

    if (result?.ok) {
      const until = formatTime(new Date(result.reservation.end));
      flash(action === 'check-in' ? 'Checked in. Enjoy the room!' : `The room is yours until ${until}.`);
      log(action === 'use' ? `Walk-in booking until ${until}` : 'Checked in at the door');
    } else if (result) {
      flash(result.error);
    }
    refresh();
  }

  root.addEventListener('change', (event) => {
    if (event.target.matches('[data-room-select]')) location.hash = `#/door/${encodeURIComponent(event.target.value)}`;
  });

  root.addEventListener('click', (event) => {
    const target = event.target.closest('button');
    if (!target) return;
    const at = now();
    const d = target.dataset;

    if (d.door) return doorAction(d.door);

    if (d.lostItem) {
      const reported = reportFoundItem({ roomId: room.id, description: d.lostItem, source: 'board' }, at);
      state.mode = 'main';
      if (!reported.ok) {
        flash(reported.error);
        return refresh();
      }
      flash(`Thanks! “${d.lostItem}” is now listed in Lost & found.`);
      log(`Lost item reported at the door: ${d.lostItem}`);
      return refresh();
    }

    if (d.presence) {
      if (isSensorInControl(room.id)) return; // the live sensor always wins
      if (d.presence === 'auto') clearPresence(room.id);
      else setPresence(room.id, d.presence === 'present', at);
      log(d.presence === 'auto' ? 'Sensor follows the schedule' : d.presence === 'present' ? 'Sensor: person detected' : 'Sensor: room empty');
      return refresh();
    }

    if (d.speed) {
      setClockSpeed(Number(d.speed));
      return refresh();
    }
    if (d.jump) {
      jumpMinutes(Number(d.jump));
      log(`Clock +${d.jump} min`);
      return refresh();
    }
    if ('resetClock' in d) {
      resetClock();
      return refresh();
    }

    if (d.geoMode) {
      setGeoMode(d.geoMode);
      log(`Student location: ${GEO_MODES.find((m) => m.value === d.geoMode).label}`);
      return refresh();
    }
    if (d.geoCenter === 'reset') {
      resetCampusCenter();
      log('Campus centre back to the default');
      return refresh();
    }
    if (d.geoCenter === 'here') {
      target.disabled = true;
      setCampusCenterHere()
        .then(() => log('Campus centre moved to your current GPS position'))
        .catch((error) => flash(error.reason === 'denied'
          ? 'Location access is blocked for this site.'
          : "Couldn't get your GPS position."))
        .finally(() => { target.disabled = false; refresh(); });
      return;
    }

    if ('demoFill' in d) {
      const filled = fillAllRoomsForDemo(at);
      log(`Demo: ${filled} room${filled === 1 ? '' : 's'} reserved and checked in for 2 h`);
      return refresh();
    }
    if ('demoClear' in d) {
      const cleared = clearDemoBookings(at);
      log(`Demo: ${cleared} demo booking${cleared === 1 ? '' : 's'} cleared`);
      return refresh();
    }

    if ('demoGhost' in d) {
      const result = startDemoNoShow(room.id, at);
      if (!result.ok) {
        showToast(result.error, 'error');
        return;
      }
      if (!isSensorInControl(room.id)) setPresence(room.id, false, at);
      // A short testing grace period runs in real time; the 15-minute rule needs the fast clock.
      if (!FAST_GRACE) setClockSpeed(60);
      state.lastStatus = null;
      log(`Booked ${formatTime(new Date(result.reservation.start))}–${formatTime(new Date(result.reservation.end))} by another student · nobody comes${FAST_GRACE ? '' : ' · clock ×60'}`);
      refresh();
    }
  });

  update();
  return onLiveUpdate(update);
}
