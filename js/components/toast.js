const DURATION_MS = 3500;

function region() {
  let el = document.getElementById('toast-region');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast-region';
    el.className = 'toast-region';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.append(el);
  }
  return el;
}

/** @param {'success' | 'error' | 'info'} type */
export function showToast(message, type = 'info') {
  // The same message already on screen: keep that one up a bit longer instead of stacking copies.
  const same = [...region().children].find((t) => t.textContent === message && t.dataset.type === type);
  if (same) {
    clearTimeout(Number(same.dataset.timer));
    same.dataset.timer = setTimeout(() => same.remove(), DURATION_MS);
    return;
  }

  const toast = document.createElement('div');
  toast.className = `toast toast--${type}`;
  toast.dataset.type = type;
  toast.textContent = message;
  region().append(toast);
  toast.dataset.timer = setTimeout(() => toast.remove(), DURATION_MS);
}
