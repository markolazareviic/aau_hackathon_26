import { FEATURES } from './config.js';
import { initDemoClockBanner } from './components/demoClockBanner.js';
import { addRoute, startRouter } from './router.js';
import { initCloudSync } from './services/cloudSync.js';
import { initDemoControls } from './services/demoControls.js';
import { onLiveUpdate } from './services/live.js';
import { initEmailAlerts } from './services/emailAlerts.js';
import { initLiveSensor } from './services/liveSensor.js';
import { getCurrentUser, initSession } from './services/session.js';
import { initThemeToggle } from './services/theme.js';
import { renderDoorView } from './views/doorView.js';
import { renderBookView } from './views/bookView.js';
import { renderFindView } from './views/findView.js';
import { renderHomeView } from './views/homeView.js';
import { renderLoginView } from './views/loginView.js';
import { renderLostView } from './views/lostView.js';
import { renderMapView } from './views/mapView.js';
import { renderReservationsView } from './views/reservationsView.js';
import { renderRoomView } from './views/roomView.js';

if (FEATURES.home) {
  addRoute('/home', renderHomeView);
  addRoute('/book', renderBookView);
}
if (FEATURES.find) addRoute('/find', renderFindView);
addRoute('/map', renderMapView);
addRoute('/room/:id', renderRoomView);
addRoute('/reservations', renderReservationsView);
if (FEATURES.lostAndFound) addRoute('/lost', renderLostView);
addRoute('/door', renderDoorView);
addRoute('/door/:id', renderDoorView);
addRoute('/login', renderLoginView);

// Which navigation item is highlighted for each route.
const NAV_SECTION = {
  '/home': 'home',
  '/book': 'home',
  '/find': 'find',
  '/map': 'map',
  '/room/:id': 'map',
  '/reservations': 'reservations',
  '/lost': 'lost',
  '/door': 'door',
  '/door/:id': 'door',
  '/login': 'login',
};

function highlightNav(pattern) {
  const active = NAV_SECTION[pattern];
  for (const link of document.querySelectorAll('[data-route]')) {
    const isActive = link.dataset.route === active;
    link.classList.toggle('is-active', isActive);
    if (isActive) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

function updateAccountLink() {
  const user = getCurrentUser();
  const label = document.querySelector('[data-account-label]');
  // Logged in: show the account's email (the demo account has none).
  label.textContent = user.isDemo ? 'Log in' : user.isAnonymous ? 'Demo account' : user.email;
  label.closest('a').title = label.textContent;
}

// Everyone has to log in first. The door screen is a kiosk on the wall, so it stays open.
const PUBLIC_PATHS = [/^\/login$/, /^\/door(\/.*)?$/];
const isPublic = (path) => PUBLIC_PATHS.some((re) => re.test(path));
const currentPath = () => (location.hash.slice(1) || '/map').split('?')[0];

function requireLogin(path) {
  if (!getCurrentUser().isDemo || isPublic(path)) return null;
  return path && path !== '/map' ? `/login?next=${encodeURIComponent(path)}` : '/login';
}

// Logged out in another tab or the session expired: go to the login page.
function enforceLogin() {
  updateAccountLink();
  const path = currentPath();
  const redirect = requireLogin(path);
  if (redirect) location.replace(`#${redirect}`);
}

// Remove links to switched-off features (see FEATURES in config.js).
for (const el of document.querySelectorAll('[data-feature]')) {
  if (!FEATURES[el.dataset.feature]) el.remove();
}

initThemeToggle(document.getElementById('theme-toggle'));
initDemoClockBanner(document.querySelector('[data-demo-clock]'));

// Coming back from the email link: continue where the user wanted to go (or show why it failed).
const login = await initSession();
if (login.error) location.replace(`#/login?error=${encodeURIComponent(login.error)}`);
else if (login.next) location.replace(`#${login.next}`);
updateAccountLink();
onLiveUpdate(enforceLogin);
startRouter(document.getElementById('app'), { fallback: '/map', onRouteChange: highlightNav, guard: requireLogin });
initCloudSync();
initLiveSensor();
initDemoControls(); // Shift+Alt+R / G / C for the demo (see services/demoControls.js)
initEmailAlerts(); // reminder + release emails for your own bookings (via /api/send-email)
