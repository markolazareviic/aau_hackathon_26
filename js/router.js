/*
 * Minimal hash router: "#/path?query".
 * A view is `(container, { params, query }) => cleanup | null`.
 */
const routes = [];

export function addRoute(pattern, view) {
  const keys = [];
  const source = pattern.replace(/:([^/]+)/g, (_, key) => {
    keys.push(key);
    return '([^/]+)';
  });
  routes.push({ pattern, view, keys, regex: new RegExp(`^${source}$`) });
}

function parseHash(fallback) {
  const raw = location.hash.slice(1) || fallback;
  const [path, queryString = ''] = raw.split('?');
  return { path, query: Object.fromEntries(new URLSearchParams(queryString)) };
}

export function startRouter(outlet, { fallback, onRouteChange, guard }) {
  let cleanup = null;
  let currentPath = null;

  function resolve() {
    const { path, query } = parseHash(fallback);

    // A guard can send the visitor elsewhere first (e.g. to the login page).
    const redirect = guard?.(path);
    if (redirect && redirect !== path) {
      location.replace(`#${redirect}`);
      return;
    }

    for (const route of routes) {
      const match = path.match(route.regex);
      if (!match) continue;

      const params = Object.fromEntries(route.keys.map((key, i) => [key, decodeURIComponent(match[i + 1])]));

      if (typeof cleanup === 'function') cleanup();
      outlet.replaceChildren();
      cleanup = route.view(outlet, { params, query });
      onRouteChange?.(route.pattern);

      // Only reset scroll/focus when the page changes, not when just the query (e.g. floor) changes.
      if (path !== currentPath) {
        window.scrollTo(0, 0);
        outlet.focus({ preventScroll: true });
      }
      currentPath = path;
      return;
    }

    location.replace(`#${fallback}`);
  }

  window.addEventListener('hashchange', resolve);
  resolve();
}
