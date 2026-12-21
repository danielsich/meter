import { cityData, measures, skyline, stories, type Measure, type Group, type Scale } from './skyline-data';
import { home, magnify, orbit, minZoom, maxZoom, minTilt, maxTilt, type Point } from './skyline-camera';
import { fly } from './flight-view';
import { drawCity, projection } from './skyline-scene';
import type { RangePreset } from './stats';
import type { ProjectChart } from './project-rows';
import { formatMinutes, formatNumber, formatTokens } from './display';
import { escapeHtml } from './validate';

let camera = home;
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
  const zoomLevel = controls.querySelector<HTMLElement>('.zoom-level')!;
  const buttons = (action: string) => controls.querySelector<HTMLButtonElement>(`[value="${action}"]`)!;
  const launch = host.querySelector<HTMLButtonElement>('.launch')!;
  let closeFlight: (() => void) | undefined;
  launch.onclick = () => {
    closeFlight = fly(layout.towers, picked, index => {
      const t = layout.towers[index].info;
      const source = t.parts[0].provider;
      const provider = t.parts.length > 1 ? 'Both' : source === 'codex' ? 'Codex' : source === 'claude' ? 'Claude Code' : source;
      return provider + ' · ' + measures[measure] + ' · ' + formatValue(t[measure]);
    }, index => select(index));
  };
  let focusTower = false;
  let layout: ReturnType<typeof skyline>;
  let picked = 0;
  let hits: ReturnType<typeof drawCity> = [];
  let disposed = false;
  let frame = 0;

  function redraw() {
    frame = 0;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || h <= 56 || !layout.towers.length) return;
    if (focusTower && camera.zoom > 1) {
      // Keep the selected roof in view even if the previous rank was across town.
      const { project, roofHeight } = projection(w, h, layout.towers, camera);
      const tower = layout.towers[picked];
      const roof = project(tower.x, tower.z, roofHeight(tower.fraction));
      camera = magnify(camera, 1, { x: roof.x / w - .5, y: roof.y / h - .5 }, { x: 0, y: -.15 });
    }
    focusTower = false;
    hits = drawCity(canvas, layout.towers, camera, picked);
    zoomLevel.textContent = Math.round(camera.zoom * 100) + '%';
    buttons('in').disabled = camera.zoom >= maxZoom;
    buttons('out').disabled = camera.zoom <= minZoom;
    buttons('up').disabled = camera.tilt >= maxTilt;
    buttons('down').disabled = camera.tilt <= minTilt;
    const anchor = hits.find(h => h.index === picked);
    if (!anchor) { label.hidden = true; return; }
    label.style.left = Math.max(45, Math.min(canvas.clientWidth - 45, anchor.x)) + 'px';
    label.style.top = Math.max(50, anchor.y) + 'px';
    label.hidden = anchor.x < 0 || anchor.x > canvas.clientWidth || anchor.y < 0 || anchor.y > canvas.clientHeight;
  }
  function queue() {
    if (!disposed && !frame) frame = requestAnimationFrame(redraw);
  }
  function updateLegend() {
    const { towers, count } = layout;
    const items = data.daily ? 'project days by assistant (UTC)' : count === 1 ? 'project' : 'projects';
    const prefix = count === towers.length ? formatNumber(count) : 'Top '+towers.length+' of '+formatNumber(count);
    const parks = towers.filter(b => !stories(b.fraction)).length;
    legend.textContent = `${prefix} ${items} · Height by ${measures[measure].toLowerCase()}` +
      (parks ? ` · ${parks} ${parks === 1 ? 'park' : 'parks'} below one story` : '');
  }
  function select(index: number, focus = true) {
    focusTower = focus;
    picked = index;
    const { info: t, codexShare } = layout.towers[index];
    const value = formatValue(t[measure]);
    const levels = stories(layout.towers[index].fraction);
    const lot = levels ? (levels === 1 ? '1 story' : levels + ' stories') : 'Park · Below one story';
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
    canvas.setAttribute('aria-valuetext', [t.name, scope, lot, measures[measure], value,
      ...parts.map(part => part.name + ' ' + part.value)].join(', '));
    info.innerHTML = `
      <div class="building-id">${t.date ? 'Daily activity' : 'Project total'}<span>${scope}</span></div>
      <div class="lot-label">${lot}</div>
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
    camera = home;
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
    for (const element of [canvas, launch, controls, info, label, measuresBar, scaleBar]) element.hidden = !count;
    rank.hidden = towers.length < 2;
    if (!count) {
      legend.textContent = 'No activity to map. Try a wider date range or choose All under Sessions.';
      return;
    }
    updateLegend();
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
    updateLegend();
    select(picked);
  };
  rank.onclick = event => {
    const button = (event.target as Element).closest('button');
    if (!button) return;
    const size = layout.towers.length;
    select((picked + Number(button.value) + size) % size);
  };
  function adjust(action: string) {
    switch (action) {
      case 'reset': reset(); return;
      case 'turn': camera = orbit(camera, Math.PI / 4, 0); break;
      case 'left': camera = orbit(camera, -.15, 0); break;
      case 'right': camera = orbit(camera, .15, 0); break;
      case 'up': camera = orbit(camera, 0, .14); break;
      case 'down': camera = orbit(camera, 0, -.14); break;
      case 'in': case 'out':
        camera = magnify(camera, action === 'in' ? 1.25 : .8, { x: 0, y: 0 });
        break;
    }
    focusTower = true;
    queue();
  }
  controls.onclick = event => {
    const button = (event.target as Element).closest('button');
    if (button) adjust(button.value);
  };
  canvas.onkeydown = event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const end = layout.towers.length - 1;
    if (event.shiftKey && event.key.startsWith('Arrow')) {
      adjust(event.key.slice(5).toLowerCase());
    } else switch (event.key) {
      case '+': case '=': adjust('in'); break;
      case '-': adjust('out'); break;
      case 'ArrowLeft': case 'ArrowDown': select(Math.max(0,picked-1)); break;
      case 'ArrowUp': case 'ArrowRight': select(Math.min(end,picked+1)); break;
      case 'Home': case 'Escape': reset(); select(0); break;
      case 'End': select(end); break;
      case 'Enter': open(layout.towers[picked].info.project); break;
      default: return;
    }
    event.preventDefault();
  };

  function local(a: Point, b = a): Point {
    const box = canvas.getBoundingClientRect();
    return {
      x: ((a.x + b.x) / 2 - box.left) / box.width - .5,
      y: ((a.y + b.y) / 2 - box.top) / box.height - .5,
    };
  }
  function wheel(event: WheelEvent) {
    if (!event.deltaY) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
    const factor = Math.exp(-event.deltaY * unit * (event.ctrlKey ? .009 : .002));
    const next = magnify(camera, factor, local({ x: event.clientX, y: event.clientY }));
    if (next.zoom === camera.zoom && !event.ctrlKey) return;
    event.preventDefault();
    camera = next;
    queue();
  }
  canvas.addEventListener('wheel', wheel, { passive: false });

  const pointers = new Map<number, Point>();
  let moved = false;
  canvas.onpointerdown = event => {
    if (event.button !== 0 || pointers.size >= 2) return;
    canvas.setPointerCapture(event.pointerId);
    moved = pointers.size > 0;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  };
  canvas.onpointermove = event => {
    const prev = pointers.get(event.pointerId);
    if (!prev) return;
    const next = { x: event.clientX, y: event.clientY };
    const dx = prev.x - next.x, dy = prev.y - next.y;
    if (!moved && Math.hypot(dx, dy) < 4) return;
    moved = true;
    pointers.set(event.pointerId, next);
    if (pointers.size === 2) {
      const other = [...pointers.values()].find(p => p !== next)!;
      const distance = (p: Point) => Math.max(1, Math.hypot(p.x - other.x, p.y - other.y));
      camera = magnify(camera, distance(next) / distance(prev), local(prev, other), local(next, other));
    } else if (event.shiftKey && camera.zoom > 1) {
      camera = magnify(camera, 1, local(prev), local(next));
    } else {
      camera = orbit(camera, dx * .009, dy * .006);
    }
    queue();
  };
  canvas.onpointerup = event => {
    if (!pointers.delete(event.pointerId) || moved) return;
    const ctx = canvas.getContext('2d')!;
    const box = canvas.getBoundingClientRect();
    const hit = hits.find(h => ctx.isPointInPath(h.path,
      (event.clientX-box.left)*canvas.width/box.width, (event.clientY-box.top)*canvas.height/box.height));
    if (hit) select(hit.index, false);
  };
  canvas.onpointercancel = canvas.onlostpointercapture = event => {
    pointers.delete(event.pointerId);
  };
  const observer = new ResizeObserver(queue);
  observer.observe(canvas);
  mount();
  return () => {
    disposed = true;
    launch.onclick = null;
    closeFlight?.();
    observer.disconnect();
    cancelAnimationFrame(frame);
    canvas.onpointerdown = canvas.onpointermove = canvas.onpointerup = canvas.onkeydown = null;
    canvas.onpointercancel = canvas.onlostpointercapture = null;
    canvas.removeEventListener('wheel', wheel);
    pointers.clear();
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
