import { ordinalToDateStr, type tokenDays } from './stats';

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));

/** Overview stays in daily units even when the main plot switches to weekly totals. */
export function mountZoom(
  container: HTMLElement,
  days: ReturnType<typeof tokenDays>,
  change: (first: number, last: number) => void,
) {
  const end = days.length - 1;
  let first = 0;
  let last = end;
  const peak = days.reduce((max, day) => Math.max(max, day.total), 1);
  const points = days.map((d, i) => `${i},${(100 - d.total * 100 / peak).toFixed(2)}`).join(' ');
  const ranges = [3, 7, 14, 30, 90].filter(n => n < days.length).slice(-3);
  container.hidden = end < 2;
  container.innerHTML = `
    <div class="wk-overview">
      <svg viewBox="0 0 ${end || 1} 100" preserveAspectRatio="none" aria-hidden="true">
        <polyline points="${points}"/>
      </svg>
      <div class="wk-window">
        <span tabindex="0" role="slider" aria-label="Start date"></span>
        <span tabindex="0" role="slider" aria-label="End date"></span>
      </div>
    </div>
    <div class="wk-tools">
      <span class="wk-hint">Drag to zoom</span>
      <button type="button" class="wk-zoom-week" hidden>Zoom to week</button>
      <div role="group" aria-label="Zoom to recent days">
        ${ranges.map(n => `<button type="button" data-days="${n}">${n}d</button>`).join('')}
        <button type="button" data-days="${days.length}" title="Reset zoom">All</button>
      </div>
    </div>`;
  const track = container.querySelector<HTMLElement>('.wk-overview')!;
  const band = container.querySelector<HTMLElement>('.wk-window')!;
  const handles = band.querySelectorAll('span');
  const buttons = container.querySelectorAll<HTMLButtonElement>('[data-days]');

  function update() {
    band.style.left = 100 * first / (end || 1) + '%';
    band.style.right = 100 * (end - last) / (end || 1) + '%';
    handles.forEach((handle, i) => {
      const current = i ? last : first;
      handle.setAttribute('aria-valuemin', String(i ? first + 1 : 0));
      handle.setAttribute('aria-valuemax', String(i ? end : last - 1));
      handle.setAttribute('aria-valuenow', String(current));
      handle.setAttribute('aria-valuetext', ordinalToDateStr(days[current].date));
    });
    buttons.forEach(button => button.setAttribute('aria-pressed',
      String(last === end && first === days.length - Number(button.dataset.days))));
  }

  function zoom(from = 0, to = end) {
    if (from === first && to === last) return;
    first = from;
    last = to;
    update();
    change(first, last);
  }

  function resize(right: boolean, value: number) {
    if (right) zoom(first, clamp(value, first + 1, end));
    else zoom(clamp(value, 0, last - 1), last);
  }

  buttons.forEach(button => button.onclick = () => zoom(days.length - Number(button.dataset.days)));
  handles.forEach((handle, i) => handle.onkeydown = event => {
    const current = i ? last : first;
    const keys: Record<string, number> = {
      ArrowLeft: current - 1, ArrowDown: current - 1, ArrowRight: current + 1,
      ArrowUp: current + 1, Home: 0, End: end,
    };
    if (typeof keys[event.key] !== 'number') return;
    event.preventDefault();
    resize(Boolean(i), keys[event.key]);
  });

  track.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0) return;
    const { left, width } = track.getBoundingClientRect();
    const day = (x: number) => (x - left) * end / width;
    const origin = day(event.clientX);
    const span = last - first;
    const pan = (start: number) => {
      const next = clamp(Math.round(start), 0, end - span);
      zoom(next, next + span);
    };
    const right = event.target === handles[1];
    const edge = event.target === handles[0] || right;
    if (!edge && event.target !== band) pan(origin - span / 2);
    const anchor = right ? last : first;
    track.setPointerCapture(event.pointerId);
    track.onpointermove = move => {
      if (move.pointerId !== event.pointerId) return;
      const delta = day(move.clientX) - origin;
      if (edge) resize(right, Math.round(anchor + delta));
      else pan(anchor + delta);
    };
    track.onlostpointercapture = () => { track.onpointermove = null; };
  };
  update();
  return zoom;
}
