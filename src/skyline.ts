import { cityData, measures, skyline, type Measure, type Group, type Scale } from './skyline-data';
import { drawCity } from './skyline-scene';
import type { RangePreset } from './stats';
import type { ProjectChart } from './project-rows';
import { formatMinutes, formatNumber, formatTokens } from './display';
import { escapeHtml } from './validate';

const initialAngle = .61;
let angle = initialAngle;
let zoom = 1;
let measure: Measure = 'minutes';
let group: Group = 'projects';
let scale: Scale = 'linear';

function formatValue(value: number | undefined) {
  if (value === undefined) return '—';
  return measure === 'minutes' ? formatMinutes(value) :
    measure === 'tokens' ? formatTokens(value) : formatNumber(value);
}

function pressed(bar: HTMLElement, value: string) {
  bar.querySelectorAll('button').forEach(button => {
    button.setAttribute('aria-pressed', String(button.value === value));
  });
}

export function renderCity(host: HTMLElement, chart: ProjectChart, preset: RangePreset | 'all', open: (row: number) => void) {
  let data = cityData(chart, group);
  const grouping = host.querySelector<HTMLElement>('.grouping')!;
  const scaleBar = host.querySelector<HTMLElement>('.height-scale')!;
  const period = preset === 'all' ? 'All time' : 'Last ' + parseInt(preset, 10) + ' days · UTC';
  const canvas = host.querySelector('canvas')!;
  const label = host.querySelector<HTMLElement>('.pin')!;
  const info = host.querySelector<HTMLElement>('.inspect')!;
  const rank = host.querySelector<HTMLElement>('.rank')!;
  const legend = host.querySelector<HTMLElement>('.map-key')!;
  const measuresBar = host.querySelector<HTMLElement>('.measures')!;
  const controls = host.querySelector<HTMLElement>('.camera')!;
  let layout: ReturnType<typeof skyline>;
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
    const { info: t, codexShare } = layout.towers[index];
    const value = formatValue(t[measure]);
    const scope = t.date ? t.date + ' UTC' : period;
    const metric = measure === 'files' || measure === 'tools' ?
      ' <i>·</i> ' + value + ' ' + measures[measure].toLowerCase() : '';
    rank.querySelector('span')!.textContent = 'Rank ' + (index + 1) + ' of ' + layout.towers.length;
    label.textContent = value;
    label.style.setProperty('--tone', codexShare >= .5 ? 'var(--patina)' : 'var(--accent)');
    canvas.setAttribute('aria-valuenow', String(index + 1));
    const parts = t.parts.map(part => ({
      name: part.provider === 'claude' ? 'Claude Code' : part.provider === 'codex' ? 'Codex' : part.provider,
      value: formatValue(part[measure]), cool: part.provider === 'codex',
    }));
    canvas.setAttribute('aria-valuetext', [t.name, scope, measures[measure], value,
      ...parts.map(part => part.name + ' ' + part.value)].join(', '));
    info.innerHTML = `
      <div class="building-id">${t.date ? 'Daily activity' : 'Project total'}<span>${scope}</span></div>
      <button type="button" class="open-project" title="Open project">${escapeHtml(t.name)} <span>↗</span></button>
      <p>${formatMinutes(t.minutes)} <i>·</i> ${formatNumber(t.prompts)} prompts${t.tokens != null ? ' <i>·</i> '+formatTokens(t.tokens)+' tokens' : ''}${metric}</p>
      <div class="tower-split" role="group" aria-label="${measures[measure]} by assistant">${parts.map(part =>
        `<span><i class="dot ${part.cool ? 'cool' : ''}"></i>${escapeHtml(part.name)} <b>${part.value}</b></span>`
      ).join('')}</div>
      ${parts.some(part => part.value === '—') ? '<p>Only reported values count toward height.</p>' : ''}`;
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
    const metrics = (Object.keys(measures) as Measure[]).filter(metric =>
      data.all.some(t => (t[metric] ?? 0) > 0),
    );
    if (!metrics.includes(measure)) measure = metrics[0] ?? 'minutes';
    layout = skyline(data.all, measure, scale);
    grouping.hidden = !data.dailyAvailable;
    pressed(grouping, data.daily ? 'daily' : 'projects');
    pressed(scaleBar, scale);
    const { towers, count } = layout;
    measuresBar.innerHTML = metrics.map(key => `<button type="button" aria-pressed="${measure === key}" data-sort="${key}">${key === 'minutes' ? 'Time' : measures[key]}</button>`).join('');
    for (const element of [canvas, controls, info, label, measuresBar, scaleBar]) element.hidden = !count;
    rank.hidden = towers.length < 2;
    if (!count) {
      legend.textContent = 'No activity to map. Try a wider date range or choose All under Sessions.';
      return;
    }
    const items = data.daily ? 'project days by assistant (UTC)' : count === 1 ? 'project' : 'projects';
    const prefix = count === towers.length ? formatNumber(count) : 'Top '+towers.length+' of '+formatNumber(count);
    legend.textContent = `${prefix} ${items} · Height by ${measures[measure].toLowerCase()}`;
    canvas.setAttribute('aria-valuemax',String(towers.length));
    select(0);
  }
  measuresBar.onclick = event => {
    const button = (event.target as Element).closest('button');
    if (!button) return;
    measure = button.dataset.sort as Measure;
    reset();
    mount();
    measuresBar.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({ preventScroll:true });
  };
  grouping.onclick = event => {
    const button = (event.target as Element).closest('button');
    if (!button || button.value === group) return;
    group = button.value as Group;
    data = cityData(chart, group);
    reset();
    mount();
  };
  scaleBar.onclick = event => {
    const button = (event.target as Element).closest('button');
    if (!button || button.value === scale) return;
    scale = button.value as Scale;
    pressed(scaleBar, scale);
    layout = skyline(data.all, measure, scale);
    hits = [];
    queue();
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
    grouping.onclick = scaleBar.onclick = measuresBar.onclick = controls.onclick = rank.onclick = null;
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
