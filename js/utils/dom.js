const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => HTML_ESCAPES[char]);
}

// Each view renders into its own root so event listeners are dropped together with the view.
export function createViewRoot(container, className = 'view') {
  const root = document.createElement('div');
  root.className = className;
  container.append(root);
  return root;
}

const rendered = new WeakMap();

// Only touches the DOM when the markup changed, so 1-second live refreshes don't reset focus or flicker.
export function setHTML(el, html) {
  if (rendered.get(el) === html) return false;
  rendered.set(el, html);
  el.innerHTML = html;
  return true;
}
