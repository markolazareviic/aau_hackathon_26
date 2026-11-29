import { remove } from './storage.js';

const THEME_KEY = 'theme';
const HEADER_COLORS = { light: '#ffffff', dark: '#09090b' };

export function getTheme() {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

function applyTheme(theme, toggle) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', HEADER_COLORS[theme]);

  const label = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
  toggle.setAttribute('aria-label', label);
  toggle.title = label;
}

// Always opens in light mode. The moon button switches to dark mode for the current visit only.
export function initThemeToggle(toggle) {
  remove(THEME_KEY); // forget a dark-mode choice saved by an older version
  applyTheme('light', toggle);

  toggle.addEventListener('click', () => {
    applyTheme(getTheme() === 'dark' ? 'light' : 'dark', toggle);
  });
}
