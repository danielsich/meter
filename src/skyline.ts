import { cityData, measures, skyline, type Measure } from './skyline-data';
import { drawCity } from './skyline-scene';
import type { ProjectChart } from './project-rows';
import { formatMinutes, formatNumber, formatTokens } from './display';
import { escapeHtml } from './validate';

const initialAngle = .61;
let angle = initialAngle;
let zoom = 1;
let measure: Measure = 'minutes';

export function renderCity(host: HTMLElement, chart: ProjectChart, open: (row: number) => void) {
  const { all, daily } = cityData(chart);
  const metrics = (Object.keys(measures) as Measure[]).filter(metric => all.some(t => (t[metric] ?? 0) > 0));
  if (!metrics.includes(measure)) measure = metrics[0] ?? 'minutes';
  const canvas = host.querySelector('canvas')!;
  const label = host.querySelector<HTMLElement>('.pin')!;
  const info = host.querySelector<HTMLElement>('.inspect')!;
  const rank = host.querySelector<HTMLElement>('.rank')!;
  const legend = host.querySelector<HTMLElement>('.map-key')!;
  const measuresBar = host.querySelector<HTMLElement>('.measures')!;
  const controls = host.querySelector<HTMLElement>('.camera')!;
  let layout = skyline(all, measure);
  let picked = 0;
  let hits: ReturnType<typeof drawCity> = [];
  let disposed = false;
  let frame = 0;

  function redraw() {
    frame = 0;
    if (!canvas.clientWidth) return;
    hits = drawCity(canvas, layout.towers, angle, zoom, picked);
    const anchor = hits.find(h => h.index === picked);
    if (!anchor) return;
    label.style.left = Math.max(45, Math.min(canvas.clientWidth - 45, anchor.x)) + 'px';
    label.style.top = Math.max(50, anchor.y) + 'px';
    label.hidden = anchor.x < 0 || anchor.x > canvas.clientWidth || anchor.y < 0 || anchor.y > canvas.clientHeight;
  }
  function queue() {
    if (!disposed && !frame) frame = requestAnimationFrame(redraw);
  }
  function select(index: number) {
    picked = index;
    const { info: t } = layout.towers[index];
    const value = measure === 'minutes' ? formatMinutes(t.minutes) :
      measure === 'tokens' ? formatTokens(t.tokens!) : formatNumber(t[measure]!);
    rank.querySelector('span')!.textContent = 'Rank ' + (index + 1) + ' of ' + layout.towers.length;
    label.textContent = value;
    label.style.setProperty('--tone', t.provider === 'codex' ? 'var(--patina)' : 'var(--accent)');
    canvas.setAttribute('aria-valuenow', String(index + 1));
    canvas.setAttribute('aria-valuetext', [t.name,t.provider,t.date && t.date+' UTC',measures[measure],value].filter(Boolean).join(', '));
    const provider = t.provider === 'claude' ? 'Claude Code' : t.provider === 'codex' ? 'Codex' : escapeHtml(t.provider);
    info.innerHTML = `
      <div class="building-id"><span class="dot ${t.provider === 'codex' ? 'cool' : ''}"></span>${provider}
        <span>${t.date ? escapeHtml(t.date)+' UTC' : 'Period total'}</span></div>
      <button type="button" class="open-project" title="Open project">${escapeHtml(t.name)} <span>↗</span></button>
      <p>${formatMinutes(t.minutes)} <i>·</i> ${formatNumber(t.prompts)} prompts${t.tokens != null ? ' <i>·</i> '+formatTokens(t.tokens)+' tokens' : ''}</p>`;
    info.querySelector('button')!.onclick = () => open(t.project);
    queue();
  }
  function reset() {
    angle = initialAngle;
    zoom = 1;
    queue();
  }
  function mount() {
    hits = [];
    const { towers, count } = layout;
    measuresBar.innerHTML = metrics.map(key => `<button type="button" aria-pressed="${measure === key}" data-sort="${key}">${key === 'minutes' ? 'Time' : measures[key]}</button>`).join('');
    for (const element of [canvas, controls, info, label, measuresBar]) element.hidden = !count;
    rank.hidden = towers.length < 2;
    if (!count) {
      legend.textContent = 'No activity to map. Try a wider date range or choose All under Sessions.';
      return;
    }
    const items = daily ? 'project days (UTC)' : 'project totals';
    const prefix = count === towers.length ? formatNumber(count) : 'Top '+towers.length+' of '+formatNumber(count);
    legend.textContent = `${prefix} ${items} by assistant · Height by ${measures[measure].toLowerCase()}`;
    canvas.setAttribute('aria-valuemax',String(towers.length));
    select(0);
  }
  measuresBar.onclick = event => {
    const button = (event.target as Element).closest('button');
    if (!button) return;
    measure = button.dataset.sort as Measure;
    layout = skyline(all, measure);
    reset();
    mount();
    measuresBar.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({ preventScroll:true });
  };
  rank.onclick = event => {
    const button = (event.target as Element).closest('button');
    if (!button) return;
    const size = layout.towers.length;
    select((picked + Number(button.value) + size) % size);
  };
  controls.onclick = event => {
    const button = (event.target as Element).closest('button');
    if (!button) return;
    switch (button.value) {
      case 'reset': reset(); break;
      case 'turn': angle += Math.PI/4; break;
      case 'in': zoom = Math.min(1.7,zoom+.15); break;
      case 'out': zoom = Math.max(.55,zoom-.15); break;
    }
    queue();
  };
  canvas.onkeydown = event => {
    const end = layout.towers.length - 1;
    switch (event.key) {
      case 'ArrowLeft': case 'ArrowDown': select(Math.max(0,picked-1)); break;
      case 'ArrowUp': case 'ArrowRight': select(Math.min(end,picked+1)); break;
      case 'Home': case 'Escape': reset(); select(0); break;
      case 'End': select(end); break;
      case 'Enter': open(layout.towers[picked].info.project); break;
      default: return;
    }
    event.preventDefault();
  };
  let drag: { x:number; angle:number; moved:boolean } | undefined;
  canvas.onpointerdown = event => {
    canvas.setPointerCapture(event.pointerId);
    drag = { x:event.clientX, angle, moved:false };
  };
  canvas.onpointermove = event => {
    if (!drag || Math.abs(drag.x-event.clientX) < 4) return;
    drag.moved = true;
    angle = drag.angle+(drag.x-event.clientX)*.009;
    queue();
  };
  canvas.onpointerup = event => {
    if (drag && !drag.moved) {
      const ctx = canvas.getContext('2d')!;
      const box = canvas.getBoundingClientRect();
      const hit = hits.find(h => ctx.isPointInPath(h.path,
        (event.clientX-box.left)*canvas.width/box.width, (event.clientY-box.top)*canvas.height/box.height));
      if (hit) select(hit.index);
    }
    drag = undefined;
  };
  canvas.onlostpointercapture = () => { drag = undefined; };
  const observer = new ResizeObserver(queue);
  observer.observe(canvas);
  mount();
  return () => {
    disposed = true;
    observer.disconnect();
    cancelAnimationFrame(frame);
    canvas.onpointerdown = canvas.onpointermove = canvas.onpointerup = canvas.onkeydown = null;
    canvas.onlostpointercapture = null;
    measuresBar.onclick = controls.onclick = rank.onclick = null;
    rank.querySelector('span')!.textContent = '';
    legend.textContent = '';
    label.textContent = '';
    canvas.removeAttribute('aria-valuetext');
    canvas.removeAttribute('aria-valuemax');
    canvas.removeAttribute('aria-valuenow');
    info.replaceChildren();
    canvas.width = 0;
  };
}
