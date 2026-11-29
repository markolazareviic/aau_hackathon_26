const DURATION_MS = 3500;
const LEAVE_MS = 220;

// Small icon per type, drawn in a 24×24 box (stroke only, coloured by CSS).
const ICONS = {
  success: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  error: '<path d="M7 7l10 10M17 7 7 17"/>',
  info: '<circle cx="12" cy="12" r="0.6"/><path d="M12 11v6M12 7.5v.01"/>',
  ghosted: '<path d="M6 20V11a6 6 0 0 1 12 0v9l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5z"/><path d="M10 11h.01M14 11h.01"/>',
};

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

// Slides out, then is removed.
function dismiss(toast) {
  if (toast.classList.contains('is-leaving')) return;
  clearTimeout(Number(toast.dataset.timer));
  toast.classList.add('is-leaving');
  setTimeout(() => toast.remove(), LEAVE_MS);
}

/**
 * @param {'success' | 'error' | 'info' | 'ghosted'} type
 * @param {{ action?: { label: string, onClick: () => void }, duration?: number }} options
 */
export function showToast(message, type = 'info', { action = null, duration = DURATION_MS } = {}) {
  // The same message already on screen: keep that one up a bit longer instead of stacking copies.
  const same = [...region().children].find((t) => t.dataset.message === message && t.dataset.type === type);
  if (same && !same.classList.contains('is-leaving')) {
    clearTimeout(Number(same.dataset.timer));
    same.dataset.timer = setTimeout(() => dismiss(same), duration);
    return;
  }

  const toast = document.createElement('div');
  toast.className = `toast toast--${type}`;
  toast.dataset.type = type;
  toast.dataset.message = message;
  toast.style.setProperty('--toast-ms', `${duration}ms`);
  toast.innerHTML = `<span class="toast-icon" aria-hidden="true"><svg viewBox="0 0 24 24">${ICONS[type] ?? ICONS.info}</svg></span>`;

  const text = document.createElement('span');
  text.className = 'toast-text';
  text.textContent = message;
  toast.append(text);

  if (action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'toast-action';
    button.textContent = action.label;
    button.addEventListener('click', () => {
      dismiss(toast);
      action.onClick();
    });
    toast.append(button);
  }

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'toast-close';
  close.setAttribute('aria-label', 'Dismiss');
  close.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17"/></svg>';
  close.addEventListener('click', () => dismiss(toast));
  toast.append(close);

  region().append(toast);
  toast.dataset.timer = setTimeout(() => dismiss(toast), duration);
}
