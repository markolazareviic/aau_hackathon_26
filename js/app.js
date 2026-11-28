import { initDemoClockBanner } from './components/demoClockBanner.js';
import { addRoute, startRouter } from './router.js';
import { initCloudSync } from './services/cloudSync.js';
import { onLiveUpdate } from './services/live.js';
import { getCurrentUser } from './services/session.js';
import { initThemeToggle } from './services/theme.js';
import { renderDoorView } from './views/doorView.js';
import { renderFindView } from './views/findView.js';
import { renderLoginView } from './views/loginView.js';
import { renderLostView } from './views/lostView.js';
import { renderMapView } from './views/mapView.js';
import { renderReservationsView } from './views/reservationsView.js';
import { renderRoomView } from './views/roomView.js';

addRoute('/find', renderFindView);
addRoute('/map', renderMapView);
addRoute('/room/:id', renderRoomView);
addRoute('/reservations', renderReservationsView);
addRoute('/lost', renderLostView);
addRoute('/door', renderDoorView);
addRoute('/door/:id', renderDoorView);
addRoute('/login', renderLoginView);

// Which navigation item is highlighted for each route.
const NAV_SECTION = {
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
  document.querySelector('[data-account-label]').textContent = user.isDemo ? 'Log in' : user.name.split(' ')[0];
}

initThemeToggle(document.getElementById('theme-toggle'));
initDemoClockBanner(document.querySelector('[data-demo-clock]'));
updateAccountLink();
onLiveUpdate(updateAccountLink);
startRouter(document.getElementById('app'), { fallback: '/find', onRouteChange: highlightNav });
initCloudSync();
