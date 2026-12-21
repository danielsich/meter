import { esc } from './explore-ui.ts';

function popup(host: HTMLElement, label: string, open: () => void) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'ex-trigger';
  const panel = document.createElement('div');
  panel.className = 'ex-popup';
  panel.popover = 'auto';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', label);
  button.popoverTargetElement = panel;
  host.append(button, panel);
  function place() {
    const rect = button.getBoundingClientRect();
    const below = innerHeight - rect.bottom;
    const above = below < 370 && rect.top > below;
    panel.style.maxHeight = Math.max(130, (above ? rect.top : below) - 16) + 'px';
    panel.style.top = Math.max(8, above ? rect.top - panel.offsetHeight - 6 : rect.bottom + 6) + 'px';
    panel.style.left = Math.max(8, Math.min(innerWidth - panel.offsetWidth - 12, rect.left)) + 'px';
  }
  panel.onbeforetoggle = (e) => {
    if ((e as ToggleEvent).newState === 'open') open();
  };
  panel.ontoggle = () => {
    if (panel.matches(':popover-open')) {
      place();
      (
        panel.querySelector<HTMLElement>('input:not([hidden]), [aria-pressed=true]') ??
        panel.querySelector<HTMLElement>('button:not(:disabled)')
      )?.focus({ preventScroll: true });
      panel.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' });
      window.addEventListener('resize', place);
      window.addEventListener('scroll', place);
    } else {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place);
    }
  };
  function close() {
    panel.hidePopover();
    button.focus({ preventScroll: true });
  }
  return { button, panel, close, place };
}

export function chooseOption(select: HTMLSelectElement, index: number) {
  select.selectedIndex = index;
  select.dispatchEvent(new Event('change', { bubbles: true }));
  (select.parentElement!.querySelector<HTMLButtonElement>('.ex-trigger') ?? select).focus();
}

export function enhanceChoices(host: HTMLElement) {
  for (const select of host.querySelectorAll<HTMLSelectElement>('select:not([hidden])')) {
    const label = select.closest('label');
    const title = select.getAttribute('aria-label') ?? label!.firstChild!.textContent!.trim();
    const choices = [...select.options].map((o) => o.text);
    const segments = ['Style', 'Compare', 'Measure', 'File'].includes(title);
    if (!segments && !HTMLElement.prototype.showPopover) continue;
    const wrapper = document.createElement('div');
    wrapper.className = 'ex-choice';
    (label ?? select).replaceWith(wrapper);
    wrapper.append(select);
    select.hidden = true;
    if (segments) {
      wrapper.classList.add('ex-segments');
      wrapper.setAttribute('role', 'group');
      wrapper.setAttribute('aria-label', title);
      const buttons = choices.map((name, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = name;
        b.onclick = () => {
          select.selectedIndex = i;
          select.dispatchEvent(new Event('change', { bubbles: true }));
        };
        wrapper.append(b);
        return b;
      });
      const update = () =>
        buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === select.selectedIndex)));
      select.addEventListener('change', update);
      update();
      continue;
    }
    if (label) wrapper.append(title);
    const { button, panel, close, place } = popup(wrapper, title, () => {
      search.value = '';
      filter();
    });
    function update() {
      const name = choices[select.selectedIndex];
      const suffix = name.match(/ · (Claude|Codex)$/)?.[0] ?? '';
      button.innerHTML = '<span>' + esc(name.slice(0, name.length - suffix.length)) + '</span>' + esc(suffix);
      button.title = name;
      button.setAttribute('aria-label', title + ', ' + name);
    }
    select.addEventListener('change', update);
    update();
    panel.innerHTML =
      '<input type="search" placeholder="Search…" aria-label="Search ' +
      esc(title) +
      '"><div class="ex-options"></div>';
    const search = panel.querySelector('input')!;
    search.hidden = choices.length <= 5;
    const list = panel.querySelector<HTMLElement>('.ex-options')!;
    function filter() {
      const query = search.value.trim().toLowerCase();
      list.innerHTML =
        choices
          .map((name, i) =>
            name.toLowerCase().includes(query)
              ? `<button type="button" value="${i}" aria-pressed="${select.selectedIndex === i}">${esc(name)}</button>`
              : '',
          )
          .join('') || '<p>No matches</p>';
      list.scrollTop = 0;
    }
    search.oninput = () => {
      filter();
      place();
    };
    list.onclick = (e) => {
      if (!(e.target instanceof HTMLButtonElement)) return;
      close();
      chooseOption(select, Number(e.target.value));
    };
    panel.onkeydown = (e) => {
      const items = [...list.querySelectorAll('button')];
      const i = items.indexOf(e.target as HTMLButtonElement);
      if (e.key === 'Enter' && i < 0) items[0]?.click();
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const first = search.hidden ? items[0] : search;
      const last = search.hidden ? items.at(-1) : search;
      (e.key === 'ArrowDown'
        ? (items[i + 1] ?? first)
        : i === 0
          ? last
          : items[i < 0 ? items.length - 1 : i - 1]
      )?.focus();
    };
  }
}

export function calendar(
  host: HTMLElement,
  dates: Map<string, number>,
  busy: string,
  change: (date: string) => void,
) {
  const days = [...dates.keys()].sort();
  const months = [...new Set(days.map((day) => day.slice(0, 7)))];
  let selected = days.indexOf(busy);
  let month = 0;
  const format = (day: string, opts: Intl.DateTimeFormatOptions) =>
    new Date(day + 'T00:00:00Z').toLocaleDateString('en-US', { ...opts, timeZone: 'UTC' });
  const arrow = (direction: string, unit: string) =>
    `<button type="button" aria-label="${direction} active ${unit}">${direction === 'Next' ? '›' : '‹'}</button>`;
  host.innerHTML = arrow('Previous', 'day') + '<span></span>' + arrow('Next', 'day');
  const [prev, next] = host.querySelectorAll('button');
  if (!HTMLElement.prototype.showPopover) {
    const input = document.createElement('input');
    input.type = 'date';
    input.setAttribute('aria-label', 'Local day');
    input.min = days[0];
    input.max = days.at(-1)!;
    host.querySelector('span')!.append(input);
    function go(i: number) {
      if (i >= 0 && i < days.length) selected = i;
      prev.disabled = selected === 0;
      next.disabled = selected === days.length - 1;
      input.value = days[selected];
      change(input.value);
    }
    input.onchange = () => go(days.indexOf(input.value));
    prev.onclick = () => go(selected - 1);
    next.onclick = () => go(selected + 1);
    go(selected);
    return;
  }
  const { button, panel, close, place } = popup(host.querySelector('span')!, 'Select local day', () => {
    month = months.indexOf(days[selected].slice(0, 7));
    draw();
  });
  panel.classList.add('ex-calendar');
  function choose(i: number) {
    selected = i;
    button.textContent = format(days[i], {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
    button.setAttribute('aria-label', 'Local day, ' + button.textContent);
    prev.disabled = i === 0;
    next.disabled = i === days.length - 1;
    change(days[i]);
  }
  function draw() {
    const m = months[month],
      first = new Date(m + '-01T00:00:00Z');
    const count = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    let cells = '<span></span>'.repeat((first.getUTCDay() + 6) % 7);
    for (let d = 1; d <= count; d++) {
      const date = m + '-' + String(d).padStart(2, '0');
      const n = dates.get(date);
      cells += `<button type="button" value="${date}" ${n ? '' : 'disabled'} aria-label="${date}" aria-pressed="${date === days[selected]}">${d}</button>`;
    }
    panel.innerHTML = `<header>${arrow('Previous', 'month')}<b>${format(m + '-01', { month: 'long', year: 'numeric' })}</b>${arrow('Next', 'month')}</header>
      <div class="ex-month">${['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => '<span>' + d + '</span>').join('')}${cells}</div>
      <footer><button type="button" value="${busy}">Busiest day</button><button type="button" value="${days.at(-1)}">Latest day</button></footer>`;
    const [back, forward] = panel.querySelectorAll('header button') as NodeListOf<HTMLButtonElement>;
    back.disabled = month === 0;
    forward.disabled = month === months.length - 1;
    function move(delta: number) {
      month += delta;
      draw();
      place();
      const arrows = panel.querySelectorAll<HTMLButtonElement>('header button');
      const target = arrows[delta === 1 ? 1 : 0];
      (target.disabled
        ? panel.querySelector<HTMLButtonElement>('.ex-month button:enabled')!
        : target
      ).focus();
    }
    back.onclick = () => move(-1);
    forward.onclick = () => move(1);
    panel.querySelectorAll<HTMLButtonElement>('button[value]').forEach(
      (b) =>
        (b.onclick = () => {
          close();
          choose(days.indexOf(b.value));
        }),
    );
  }
  panel.onkeydown = (e) => {
    if (!(e.target instanceof HTMLButtonElement) || !e.target.closest('.ex-month')) return;
    const delta: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (typeof delta[e.key] !== 'number') return;
    e.preventDefault();
    let t = new Date(e.target.value + 'T00:00:00Z').getTime() + delta[e.key] * 86400000;
    let day = new Date(t).toISOString().slice(0, 10);
    while (!dates.has(day) && day >= days[0] && day <= days.at(-1)!) {
      t += Math.sign(delta[e.key]) * 86400000;
      day = new Date(t).toISOString().slice(0, 10);
    }
    if (!dates.has(day)) return;
    month = months.indexOf(day.slice(0, 7));
    draw();
    panel.querySelector<HTMLButtonElement>('.ex-month button[value="' + day + '"]')!.focus();
  };
  prev.onclick = () => choose(selected - 1);
  next.onclick = () => choose(selected + 1);
  choose(selected);
}
