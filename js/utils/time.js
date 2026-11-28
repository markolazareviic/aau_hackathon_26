const MINUTE_MS = 60_000;

const pad = (n) => String(n).padStart(2, '0');

export function formatTime(date) {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function dateKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function addMinutes(date, minutes) {
  return new Date(date.getTime() + minutes * MINUTE_MS);
}

export function startOfDay(date) {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

export function atTime(day, hours, minutes = 0) {
  const copy = new Date(day);
  copy.setHours(hours, minutes, 0, 0);
  return copy;
}

export function floorToMinutes(date, step) {
  const copy = new Date(date);
  copy.setSeconds(0, 0);
  copy.setMinutes(copy.getMinutes() - (copy.getMinutes() % step));
  return copy;
}

export function ceilToMinutes(date, step) {
  const floored = floorToMinutes(date, step);
  return floored < date ? addMinutes(floored, step) : floored;
}

export function formatDuration(minutes) {
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export function addDays(date, days) {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  return copy;
}

export function isSameDay(a, b) {
  return dateKey(a) === dateKey(b);
}

export function minutesOfDay(date) {
  return date.getHours() * 60 + date.getMinutes();
}

export function formatDate(date) {
  return date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

export function formatDayLabel(date, today) {
  const diffDays = Math.round((startOfDay(date) - startOfDay(today)) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Tomorrow';
  return formatDate(date);
}
