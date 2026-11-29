/*
 * Ghost animation for released rooms: the ghost stays in its corner and sways a little left and right.
 *
 * The map is re-rendered on live updates, so each ghost's state is kept per room (data-ghost key)
 * and applied to whatever element currently carries that key. One requestAnimationFrame loop for all.
 */
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const ghosts = new Map(); // key -> { start, duration, from, to }

const rand = (min, max) => min + Math.random() * (max - min);
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

const SWAY_PX = 6;

// Sway to the other side of home.
function next(ghost, now) {
  const side = ghost.to > 0 ? -1 : 1;
  Object.assign(ghost, { start: now, duration: rand(900, 1400), from: ghost.to, to: side * rand(SWAY_PX * 0.5, SWAY_PX) });
}

function frame(now) {
  if (!reducedMotion.matches) {
    const seen = new Set();
    for (const el of document.querySelectorAll('[data-ghost]')) {
      const key = el.dataset.ghost;
      seen.add(key);
      let ghost = ghosts.get(key);
      if (!ghost) {
        // Random start, so several ghosts never move in sync.
        ghost = { start: now, duration: rand(300, 1400), from: 0, to: 0 };
        ghosts.set(key, ghost);
      }
      let t = (now - ghost.start) / ghost.duration;
      if (t >= 1) {
        next(ghost, now);
        t = 0;
      }
      const x = ghost.from + (ghost.to - ghost.from) * easeInOut(Math.min(1, t));
      el.style.transform = `translate(${x.toFixed(1)}px, 0px) rotate(${(x * 1.2).toFixed(1)}deg)`;
    }
    // Forget rooms that are no longer ghosted.
    for (const key of ghosts.keys()) if (!seen.has(key)) ghosts.delete(key);
  }
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
