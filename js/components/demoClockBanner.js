import { getClockSpeed, isDemoClock, now, resetClock } from '../services/clock.js';
import { notifyLive, onLiveUpdate } from '../services/live.js';
import { setHTML } from '../utils/dom.js';
import { formatDayLabel, formatTime } from '../utils/time.js';

// Visible whenever the demo clock is active, so nobody is confused by "wrong" times.
export function initDemoClockBanner(el) {
  function render() {
    el.hidden = !isDemoClock();
    if (el.hidden) return;
    const at = now();
    setHTML(el, `
      <span>Demo clock: <strong>${formatDayLabel(at, new Date())} ${formatTime(at)}</strong> · speed ×${getClockSpeed()}</span>
      <button type="button" class="link-button" data-reset-clock>Back to real time</button>`);
  }

  el.addEventListener('click', (event) => {
    if (!event.target.closest('[data-reset-clock]')) return;
    resetClock();
    notifyLive();
  });

  onLiveUpdate(render);
  render();
}
