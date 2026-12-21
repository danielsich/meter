import { wireSound } from './recap-sound';
import { activityFilter, filterByMinSession, type RangePreset } from './stats';
import { isSample } from './upload';
import { paint } from './recap-art';
import type { ClockworkExport } from './clockwork';
import { recapCards, recapTracklist, reportCards, type RecapCard } from './recap';

const dialog = document.querySelector<HTMLDialogElement>('#recap')!;
const canvas = dialog.querySelector('canvas')!;
const back = dialog.querySelector<HTMLButtonElement>('#recap-back')!;
const next = dialog.querySelector<HTMLButtonElement>('#recap-next')!;
const jump = dialog.querySelector<HTMLSelectElement>('#recap-jump')!;
const progress = dialog.querySelector<HTMLElement>('#recap-progress')!;

const motion = matchMedia('(prefers-reduced-motion: reduce)');
const play = dialog.querySelector<HTMLButtonElement>('#recap-play')!;
const flip = dialog.querySelector<HTMLButtonElement>('#recap-flip')!;
const track = dialog.querySelector<HTMLElement>('#recap-track')!;

function openRecap(cards: RecapCard[], scope: string, file: ClockworkExport) {
  const tracklist = recapTracklist(file);
  const stopSound = wireSound(dialog.querySelector<HTMLButtonElement>('#recap-sound')!, file);
  const pen = canvas.getContext('2d')!;
  const duration = 7500;
  let index = 0, elapsed = 0, frame = 0, last = 0;
  let paused = motion.matches;
  const segments = cards.map((card, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.title = `Jump to card ${i + 1} · ${card.title}`;
    button.setAttribute('aria-label', button.title);
    button.onclick = () => show(i);
    return button;
  });
  track.replaceChildren(...segments);
  jump.replaceChildren(...cards.map((card, i) => new Option((i + 1) + '. ' +
    (card.kind === 'finale' ? 'Your cassette & persona' : card.title), String(i))));
  jump.onpointerdown = () => playback(true);
  jump.onchange = () => {
    show(jump.selectedIndex);
    next.focus({ preventScroll: true });
  };

  function tick(now: number) {
    if (!dialog.open || paused) return;
    if (now - last < 32) {
      frame = requestAnimationFrame(tick);
      return;
    }
    elapsed += Math.min(100, now - last);
    last = now;
    if (elapsed >= duration && index < cards.length - 1) {
      show(index + 1);
      return;
    }
    paint(pen, cards[index], scope, motion.matches ? 0 : elapsed / 1150);
    segments[index].style.setProperty('--fill', Math.min(100, elapsed / duration * 100) + '%');
    frame = requestAnimationFrame(tick);
  }
  function playback(stop: boolean) {
    cancelAnimationFrame(frame);
    paused = stop;
    play.textContent = paused ? 'Play' : 'Pause';
    if (!paused) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }
  let current = cards[0];
  function show(i: number, reverse = false) {
    index = i;
    jump.selectedIndex = i;
    elapsed = 0;
    const final = i === cards.length - 1;
    const card = reverse && final && tracklist ? tracklist : cards[i];
    current = card;
    flip.hidden = !final || !tracklist;
    flip.textContent = reverse ? 'Persona' : 'Tracklist';
    flip.title = reverse ? 'Show your persona without project names' : 'Show your top projects by name';
    paint(pen, card, scope, 0);
    const cover = card.kind === 'finale' && card.bars;
    const description = [card.title, card.value, ...card.lines,
      ...(cover ? ['Cassette art based on your activity by weekday and local hour'] : []),
      ...(card.stats ?? []).map(pair => pair.join(' ')), scope].join('. ');
    canvas.setAttribute('aria-label', description);
    progress.textContent = `Track ${i + 1} / ${cards.length}`;
    progress.setAttribute('aria-label', progress.textContent + '. ' + description);
    segments.forEach((segment, j) => {
      segment.style.setProperty('--fill', j < i || final ? '100%' : '0%');
      if (j === i) segment.setAttribute('aria-current', 'step');
      else segment.removeAttribute('aria-current');
    });
    back.disabled = i === 0;
    next.textContent = final ? 'Replay' : 'Next →';
    play.hidden = final;
    if (final) cancelAnimationFrame(frame);
    else playback(paused);
    if (!motion.matches) canvas.animate([{ opacity: .5, transform: 'scale(.96)' },
      { opacity: 1, transform: 'scale(1)' }], 260);
  }
  flip.onclick = () => show(index, current !== tracklist);
  back.onclick = () => show(index - 1);
  next.onclick = () => {
    if (index === cards.length - 1) {
      paused = motion.matches;
      show(0);
    } else show(index + 1);
  };
  play.onclick = () => playback(!paused);
  dialog.onkeydown = event => {
    if (event.target === jump) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    let destination = index;
    switch (event.key) {
      case 'ArrowLeft': destination--; break;
      case 'ArrowRight': destination++; break;
      case 'Home': destination = 0; break;
      case 'End': destination = cards.length - 1; break;
      default: return;
    }
    event.preventDefault();
    if (destination < 0 || destination >= cards.length) return;
    show(destination);
    if (track.contains(event.target as Node)) segments[destination].focus();
  };
  canvas.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0) return;
    const { clientX, clientY, pointerId } = event;
    canvas.setPointerCapture(pointerId);
    canvas.onpointerup = end => {
      if (end.pointerId !== pointerId) return;
      const dx = end.clientX - clientX;
      const dy = end.clientY - clientY;
      if (Math.abs(dy) > Math.max(12, Math.abs(dx))) return;
      const rect = canvas.getBoundingClientRect();
      const goBack = Math.abs(dx) >= 36 ? dx > 0 : clientX < rect.left + rect.width / 2;
      if (goBack && index > 0) show(index - 1);
      if (!goBack && index + 1 < cards.length) show(index + 1);
    };
  };
  canvas.onlostpointercapture = () => { canvas.onpointerup = null; };
  dialog.querySelector<HTMLButtonElement>('#recap-save')!.onclick = () => {
    playback(true);
    const link = document.createElement('a');
    link.download = `meter-recap-${current.kind}.png`;
    link.href = canvas.toDataURL();
    link.click();
  };
  dialog.onclose = () => {
    stopSound();
    cancelAnimationFrame(frame);
    // Drop references to the uploaded history, including labels and artwork.
    for (const button of dialog.querySelectorAll<HTMLButtonElement>('button:not(#recap-close)')) button.onclick = null;
    dialog.onkeydown = dialog.onclose = null;
    canvas.onpointerdown = canvas.onpointerup = canvas.onlostpointercapture = null;
    jump.onchange = jump.onpointerdown = null;
    canvas.removeAttribute('aria-label');
    pen.clearRect(0, 0, canvas.width, canvas.height);
    progress.removeAttribute('aria-label');
    progress.replaceChildren();
    track.replaceChildren();
    jump.replaceChildren();
    const sound = dialog.querySelector<HTMLButtonElement>('#recap-sound')!;
    sound.replaceChildren();
    sound.removeAttribute('aria-label');
    sound.removeAttribute('title');
  };
  show(0);
  dialog.showModal();
  play.focus({ preventScroll: true });
}

dialog.querySelector<HTMLButtonElement>('#recap-close')!.onclick = () => dialog.close();

export function renderRecapActions(files: { view: ClockworkExport; source: ClockworkExport }[],
  sample: boolean, range: RangePreset | 'all', minSession: number) {
  const actions = document.getElementById('recap-actions')!;
  actions.replaceChildren();
  if (sample || files.every(({ source }) => isSample(source))) {
    actions.innerHTML = '<button type="button" class="btn">Open an export to play recap</button>';
    actions.querySelector('button')!.onclick = () => document.getElementById('load')!.click();
    return;
  }
  for (const { view: file, source } of files) {
    if (isSample(source)) continue;
    const t = file.totals;
    if (!t.minutes && !t.sessions && !t.prompts && !t.tokens?.total && !t.tools?.calls && !t.skills?.uses && !reportCards(file).length) continue;
    const button = document.createElement('button');
    button.className = 'btn';
    button.type = 'button';
    button.textContent = files.length > 1 ? `${file.provider} recap` : 'Play recap';
    button.onclick = () => {
      const scope = [file.provider === 'both' ? 'Claude + Codex' : file.provider, range === 'all' ? 'All time' : range,
        minSession ? minSession + 'm+ sessions' : ''].filter(Boolean).join(' · ');
      const period = activityFilter(range);
      // Keep assistant and session filters when looking back beyond the date range.
      const history = period ? { source: filterByMinSession(source, minSession), period } : undefined;
      const cards = recapCards(file, !!period, history);
      openRecap(cards, scope, file);
    };
    actions.append(button);
  }
}
