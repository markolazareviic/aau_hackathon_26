/*
 * Cloud sync: mirrors the shared localStorage keys to Supabase tables, so the door screen,
 * phone and laptop see the same data. The app keeps reading/writing localStorage synchronously;
 * this module pushes local changes up and pulls remote changes (realtime) down.
 * If Supabase is unreachable or the tables are missing, the app keeps working locally.
 *
 * Security lives in the database (row level security, see supabase/schema.sql). This module only
 * sends rows the logged-in user is allowed to change, so other people's data is never touched:
 * changes the app derives for other bookings (e.g. a no-show) stay local until the server's
 * expire_no_shows() writes the same result.
 */
import { supabase } from '../../supabase.js';
import { showToast } from '../components/toast.js';
import { getCurrentUser } from './session.js';
import { dateKey } from '../utils/time.js';
import { fullKey, load, onSave, save } from './storage.js';

const toIso = (v) => (v ? new Date(v).toISOString() : null);

// key in localStorage -> table, plus converters between local value and table rows.
const SYNCED = {
  reservations: {
    table: 'reservations',
    idColumn: 'id',
    toRows: (list) =>
      (list ?? []).map((r) => ({
        id: r.id,
        room_id: r.roomId,
        user_id: r.userId,
        title: r.title ?? null,
        start_at: r.start,
        end_at: r.end,
        status: r.status,
        checked_in_at: r.checkedInAt ?? null,
        check_in_source: r.checkInSource ?? null,
        released_at: r.releasedAt ?? null,
        cancelled_at: r.cancelledAt ?? null,
        created_at: r.createdAt,
        source: r.source ?? 'user',
      })),
    fromRows: (rows) =>
      rows.map((row) => ({
        id: row.id,
        roomId: row.room_id,
        userId: row.user_id,
        title: row.title,
        start: toIso(row.start_at),
        end: toIso(row.end_at),
        status: row.status,
        checkedInAt: toIso(row.checked_in_at),
        ...(row.check_in_source && { checkInSource: row.check_in_source }),
        ...(row.released_at && { releasedAt: toIso(row.released_at) }),
        ...(row.cancelled_at && { cancelledAt: toIso(row.cancelled_at) }),
        createdAt: toIso(row.created_at),
        source: row.source,
      })),
  },
  foundItems: {
    table: 'found_items',
    idColumn: 'id',
    toRows: (list) =>
      (list ?? []).map((i) => ({
        id: i.id,
        room_id: i.roomId,
        description: i.description,
        location: i.location ?? null,
        handed_to: i.handedTo ?? null,
        reported_at: i.reportedAt,
        reported_by: i.reportedBy ?? null,
        source: i.source ?? 'app',
      })),
    fromRows: (rows) =>
      rows.map((row) => ({
        id: row.id,
        roomId: row.room_id,
        description: row.description,
        location: row.location ?? '',
        handedTo: row.handed_to,
        reportedAt: toIso(row.reported_at),
        reportedBy: row.reported_by,
        source: row.source,
      })),
  },
  presence: {
    table: 'room_presence',
    idColumn: 'room_id',
    toRows: (map) =>
      Object.entries(map ?? {}).map(([roomId, p]) => ({
        room_id: roomId,
        present: p.present,
        since: p.since,
        co2: p.co2 ?? null,
        source: p.source ?? 'board',
      })),
    fromRows: (rows) => {
      if (!rows.length) return null;
      return Object.fromEntries(
        rows.map((row) => [
          row.room_id,
          {
            present: row.present,
            since: toIso(row.since),
            ...(row.co2 != null && { co2: row.co2 }),
            ...(row.source !== 'board' && { source: row.source }),
          },
        ]),
      );
    },
  },
  demoClock: {
    table: 'demo_clock',
    idColumn: 'id',
    keepRows: true, // single row: never deleted, only switched off
    toRows: (s) => [
      s
        ? { id: 1, enabled: true, speed: s.speed, anchor_real: s.anchorReal, anchor_sim: s.anchorSim }
        : { id: 1, enabled: false, speed: 1, anchor_real: null, anchor_sim: null },
    ],
    fromRows: (rows) => {
      const row = rows[0];
      if (!row?.enabled) return null;
      return { speed: Number(row.speed), anchorReal: Number(row.anchor_real), anchorSim: Number(row.anchor_sim) };
    },
  },
};

const isDemoData = (row) => row.source === 'seed' || row.source === 'demo';
const PERMISSIONS = {
  reservations: {
    canWrite: (row, me) => row.user_id === me.id || isDemoData(row),
    canDelete: (row) => row.source === 'seed',
  },
  foundItems: {
    canWrite: (row, me) => row.reported_by === me.id,
    canDelete: (row, me) => row.reported_by === me.id,
  },
  presence: { canWrite: () => true, canDelete: () => true },
  demoClock: { canWrite: () => true, canDelete: () => false },
};

const TABLE_TO_KEY = Object.fromEntries(Object.entries(SYNCED).map(([key, c]) => [c.table, key]));

// Last rows known to be on the server, per key: Map(id -> JSON string). Used to send only diffs.
const snapshot = {};
const pending = {}; // writes in flight per key; remote refreshes wait until they finish
let enabled = false;

const rowMap = (config, rows) => new Map(rows.map((row) => [String(row[config.idColumn]), JSON.stringify(row)]));

// Write a remote value into localStorage without pushing it back, and tell the app (clock cache, live views).
function applyRemote(key, value) {
  save(key, value, { silent: true });
  window.dispatchEvent(new StorageEvent('storage', { key: fullKey(key) }));
}

// Releases no-shows / sensor check-ins on the server, for everybody's bookings.
async function expireOnServer() {
  const { error } = await supabase.rpc('expire_no_shows');
  if (error) console.warn('[cloudSync] expire_no_shows:', error.message);
}

/*
 * Rows the server already has are UPDATEd; only new rows are INSERTed.
 * Not an upsert: Postgres checks an upsert against the INSERT policy even when the row exists,
 * and those policies only allow fresh rows (e.g. a new booking must be 'active', not checked in),
 * so a no-show, cancel or check-in sent as an upsert was always rejected.
 */
async function saveRows(config, rows, known) {
  const table = supabase.from(config.table);
  const existing = rows.filter((row) => known.has(String(row[config.idColumn])));
  const fresh = rows.filter((row) => !known.has(String(row[config.idColumn])));

  for (const row of existing) {
    const { error } = await supabase.from(config.table).update(row).eq(config.idColumn, row[config.idColumn]);
    if (error) return error;
  }
  if (fresh.length) {
    const { error } = await table.insert(fresh);
    // Already on the server (e.g. created by another device just now): update instead.
    if (error?.code === '23505') {
      for (const row of fresh) {
        const res = await supabase.from(config.table).update(row).eq(config.idColumn, row[config.idColumn]);
        if (res.error) return res.error;
      }
    } else if (error) {
      return error;
    }
  }
  return null;
}

async function push(key, value) {
  const me = getCurrentUser();
  if (me.isDemo) return; // not logged in (e.g. door screen kiosk): read-only

  const config = SYNCED[key];
  const allowed = PERMISSIONS[key];
  const rows = config.toRows(value);
  const next = rowMap(config, rows);
  const prev = snapshot[key] ?? new Map();
  const idOf = (row) => String(row[config.idColumn]);

  const changed = rows.filter((row) => prev.get(idOf(row)) !== next.get(idOf(row)) && allowed.canWrite(row, me));
  const removed = config.keepRows
    ? []
    : [...prev.entries()].filter(([id, json]) => !next.has(id) && allowed.canDelete(JSON.parse(json), me)).map(([id]) => id);
  // Rows we may not change are taken as-is; the next pull brings the server's version.
  snapshot[key] = next;
  if (!changed.length && !removed.length) return;

  const restore = (ids) => {
    for (const id of ids) {
      if (prev.has(id)) snapshot[key].set(id, prev.get(id));
      else snapshot[key].delete(id);
    }
  };

  pending[key] = (pending[key] ?? 0) + 1;
  let ownError = null;
  try {
    if (key === 'reservations') {
      await expireOnServer();
      // Demo data first (e.g. a released sample booking), then the user's own rows.
      const demoRows = changed.filter(isDemoData);
      const ownRows = changed.filter((row) => !isDemoData(row));
      const demoError = await saveRows(config, demoRows, prev);
      if (demoError) {
        console.warn('[cloudSync] demo data not saved:', demoError.message);
        restore(demoRows.map(idOf));
      }
      ownError = await saveRows(config, ownRows, prev);
      if (ownError) restore(ownRows.map(idOf));
    } else {
      ownError = await saveRows(config, changed, prev);
      if (ownError) restore(changed.map(idOf));
    }

    if (removed.length) {
      const { error } = await supabase.from(config.table).delete().in(config.idColumn, removed);
      if (error) {
        console.warn(`[cloudSync] could not delete from ${config.table}:`, error.message);
        restore(removed);
      }
    }
  } catch (error) {
    console.warn(`[cloudSync] could not save ${config.table}:`, error.message ?? error);
    snapshot[key] = prev;
  } finally {
    pending[key] -= 1;
  }

  if (ownError) {
    console.warn(`[cloudSync] ${config.table} rejected:`, ownError.message);
    showToast(ownError.code === '23P01'
      ? 'Someone else just booked this room. Please pick another time or room.'
      : 'Your change could not be saved. Showing the latest data.', 'error');
    // Show the truth from the server instead of the change that was refused.
    pull(key).catch(() => {});
  }
}

async function pull(key, { initial = false } = {}) {
  const config = SYNCED[key];
  const { data, error } = await supabase.from(config.table).select('*');
  if (error) throw error;
  if (pending[key]) return; // a local write is in flight; its realtime echo will trigger another pull

  // First connection with an empty table: upload what this device already has instead of wiping it.
  const local = load(key);
  const isEmpty = config.keepRows ? false : data.length === 0;
  if (initial && isEmpty && local && config.toRows(local).length) {
    snapshot[key] = new Map();
    await push(key, local);
    return;
  }

  const value = config.fromRows(data);
  // Normalised through the local shape, so timestamps and extra columns don't count as changes.
  snapshot[key] = rowMap(config, config.toRows(value));

  // Another device already created today's demo reservations: don't regenerate them here.
  if (key === 'reservations' && data.some((row) => row.source === 'seed' && dateKey(new Date(row.start_at)) === dateKey(new Date()))) {
    save('seedDay', dateKey(new Date()), { silent: true });
  }

  if (JSON.stringify(value ?? null) !== JSON.stringify(local ?? null)) applyRemote(key, value);
}

const refreshTimers = {};
function scheduleRefresh(key) {
  clearTimeout(refreshTimers[key]);
  refreshTimers[key] = setTimeout(() => pull(key).catch((e) => console.warn('[cloudSync]', e.message ?? e)), 150);
}

export function isCloudSyncEnabled() {
  return enabled;
}

export async function initCloudSync() {
  try {
    for (const key of Object.keys(SYNCED)) await pull(key, { initial: true });
  } catch (error) {
    console.warn('[cloudSync] Supabase not available, running offline:', error.message ?? error);
    return false;
  }

  enabled = true;
  onSave((key, value) => {
    if (SYNCED[key]) push(key, value);
  });

  // Rooms are released even when nobody touches them; any open app can trigger the server check.
  expireOnServer();
  setInterval(expireOnServer, 30_000);

  const channel = supabase.channel('campus-sync');
  for (const table of Object.keys(TABLE_TO_KEY)) {
    channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => scheduleRefresh(TABLE_TO_KEY[table]));
  }
  channel.subscribe();
  return true;
}
