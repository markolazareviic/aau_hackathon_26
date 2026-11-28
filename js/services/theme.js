import { load, save } from './storage.js';

const THEME_KEY = 'theme';
const HEADER_COLORS = { light: '#0b5cad', dark: '#13263a' };
const systemDark = window.matchMedia('(prefers-color-scheme: dark)');

export function getTheme() {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

function applyTheme(theme, toggle) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', HEADER_COLORS[theme]);

  const isDark = theme === 'dark';
  toggle.setAttribute('aria-checked', String(isDark));
  toggle.title = isDark ? 'Switch to light mode' : 'Switch to dark mode';
}

// Follows the OS setting until the user picks a theme explicitly; the choice is then remembered.
export function initThemeToggle(toggle) {
  const saved = load(THEME_KEY);
  applyTheme(saved ?? (systemDark.matches ? 'dark' : 'light'), toggle);

  toggle.addEventListener('click', () => {
    const next = getTheme() === 'dark' ? 'light' : 'dark';
    save(THEME_KEY, next);
    applyTheme(next, toggle);
  });

  systemDark.addEventListener('change', (event) => {
    if (!load(THEME_KEY)) applyTheme(event.matches ? 'dark' : 'light', toggle);
  });
}
