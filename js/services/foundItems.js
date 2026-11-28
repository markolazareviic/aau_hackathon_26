import { now } from './clock.js';
import { getCurrentUser } from './session.js';
import { load, save } from './storage.js';

/* Found item shape: { id, roomId, description, location, handedTo, reportedAt, reportedBy, source: 'app' | 'board' } */
const FOUND_ITEMS_KEY = 'foundItems';
const MAX_DESCRIPTION = 100;

export const HANDED_TO_OPTIONS = Object.freeze([
  'Left in the room',
  "Taken to the porter's desk",
  'Taken to the lost & found office',
]);

export function getFoundItems(roomId) {
  return load(FOUND_ITEMS_KEY, [])
    .filter((item) => !roomId || item.roomId === roomId)
    .sort((a, b) => Date.parse(b.reportedAt) - Date.parse(a.reportedAt));
}

export function reportFoundItem({ roomId, description, location = '', handedTo, source = 'app' }, at = now()) {
  if (getCurrentUser().isDemo) return { ok: false, error: 'Please log in to report a found item.' };
  const text = description?.trim() ?? '';
  if (!text) return { ok: false, error: 'Please describe what you found.' };
  if (text.length > MAX_DESCRIPTION) return { ok: false, error: `Keep the description under ${MAX_DESCRIPTION} characters.` };

  const item = {
    id: crypto.randomUUID?.() ?? `item-${Date.now().toString(36)}`,
    roomId,
    description: text,
    location: location.trim(),
    handedTo: HANDED_TO_OPTIONS.includes(handedTo) ? handedTo : HANDED_TO_OPTIONS[0],
    reportedAt: at.toISOString(),
    reportedBy: getCurrentUser().id,
    source,
  };
  save(FOUND_ITEMS_KEY, [...load(FOUND_ITEMS_KEY, []), item]);
  return { ok: true, item };
}
