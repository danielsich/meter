import type { ClockworkExport } from './clockwork';
import { ordinal, ordinalToDateStr } from './stats.ts';
import { shortDate } from './display.ts';

const sampleRate = 24000;
const beatSeconds = .48;
const samplesPerBeat = sampleRate * beatSeconds;

export interface Beat {
  date: string;
  level: number;
  voices: { instrument: number; weight: number }[];
}

// Keep the last 32 calendar days of the performance, including rests. Merge
// provider rows before assigning a voice so the same project keeps its sound.
export function score(data: ClockworkExport): Beat[] {
  const days = new Map<number, Map<string, number>>();
  let start = Infinity, end = -Infinity;
  for (const p of data.projects) for (const day of p.daily ?? []) {
    if (!(day.minutes > 0)) continue;
    const n = ordinal(day.date);
    if (!Number.isFinite(n)) continue;
    const key = p.path ?? p.id;
    const parts = days.get(n) ?? new Map<string, number>();
    parts.set(key, (parts.get(key) ?? 0) + day.minutes);
    days.set(n, parts);
    start = Math.min(start, n);
    end = Math.max(end, n);
  }
  const instruments = new Map<string, number>();
  const beats: Beat[] = [];
  let peak = 0;
  start = Math.max(start, end - 31);
  while (start < end && !days.has(start)) start++;
  for (let day = start; day <= end; day++) {
    const parts = [...(days.get(day) ?? [])].sort((a, b) => b[1] - a[1]);
    const level = parts.reduce((sum, [, minutes]) => sum + minutes, 0);
    peak = Math.max(peak, level);
    // Eight simultaneous notes is plenty for a chord on small speakers.
    const chord = parts.slice(0, 8);
    const total = chord.reduce((sum, [, minutes]) => sum + Math.sqrt(minutes), 0);
    const voices = chord.map(([key, minutes]) => {
      if (!instruments.has(key)) instruments.set(key, instruments.size);
      return { instrument: instruments.get(key)!, weight: Math.sqrt(minutes) / total };
    });
    beats.push({ date: ordinalToDateStr(day), level, voices });
  }
  for (const beat of beats) beat.level = Math.sqrt(beat.level / peak);
  return beats;
}

// A pentatonic phrase with plucked, bell, bass and reed harmonics. Render a
// single bounded buffer so timers, frame rate and background tabs can't drift.
export function synthesize(beats: Beat[]) {
  const samples = new Float32Array(samplesPerBeat * beats.length);
  const scale = [0, 2, 4, 7, 9];
  const phrase = [0, 2, 4, 2, 1, 3, 2, 1];
  beats.forEach(({ level, voices }, i) => {
    for (const [j, { instrument, weight }] of voices.entries()) {
      const step = phrase[i % phrase.length] + (instrument * 3) % 10;
      const semitone = scale[step % 5] + 12 * Math.floor(step / 5);
      const frequency = 130.8128 * 2 ** (semitone / 12);
      const timbre = instrument % 4;
      const harmonic = [2, 3.01, 2, 3][timbre];
      const decay = [8, 5, 6, 9][timbre];
      const delay = Math.round(j * .022 * sampleRate);
      for (let k = delay; k < samplesPerBeat; k++) {
        const t = (k - delay) / sampleRate;
        const phase = 2 * Math.PI * frequency * t;
        const envelope = Math.min(1, t * 160, (samplesPerBeat - k) / 400) * Math.exp(-decay * t);
        const wave = Math.sin(phase) + (.2 + timbre * .12) * Math.sin(phase * harmonic) * Math.exp(-6 * t);
        samples[i * samplesPerBeat + k] += .4 * level * weight * envelope * wave;
      }
    }
  });
  return samples;
}

export function wireSound(button: HTMLButtonElement, data: ClockworkExport) {
  const beats = typeof AudioContext === 'undefined' ? [] : score(data);
  button.hidden = !beats.length;
  if (!beats.length) {
    button.onclick = null;
    button.replaceChildren();
    return () => {};
  }
  const name = document.createElement('span');
  const label = document.createElement('span');
  const wave = document.createElement('span');
  wave.className = 'mix-wave';
  const ticks = beats.map(beat => {
    const tick = document.createElement('i');
    tick.style.height = 2 + beat.level * 21 + 'px';
    wave.append(tick);
    return tick;
  });
  button.replaceChildren(name, wave, label);
  button.title = shortDate(beats[0].date) + ' – ' + shortDate(beats[beats.length - 1].date) +
    ' UTC · One beat per day, one voice per project. More time means louder notes.';
  let context: AudioContext | undefined;
  let frame = 0;
  function stop() {
    cancelAnimationFrame(frame);
    void context?.close();
    context = undefined;
    name.textContent = '♪ Hear your mix';
    label.textContent = beats.length + (beats.length === 1 ? ' day' : ' days');
    button.setAttribute('aria-label', 'Hear your mix. ' + button.title);
    for (const tick of ticks) tick.classList.remove('played');
  }
  stop();
  button.onclick = async () => {
    if (context) return stop();
    let audio: AudioContext | undefined;
    try {
      audio = context = new AudioContext();
      name.textContent = '■ Stop mix';
      button.setAttribute('aria-label', 'Stop mix');
      await audio.resume();
      if (audio !== context) return;
      const samples = synthesize(beats);
      const buffer = audio.createBuffer(1, samples.length, sampleRate);
      buffer.getChannelData(0).set(samples);
      const source = audio.createBufferSource();
      source.buffer = buffer;
      source.connect(audio.destination);
      source.onended = () => { if (context === audio) stop(); };
      const start = audio.currentTime;
      source.start(start);
      let last = -1;
      function update() {
        if (!context || context !== audio) return;
        const index = Math.floor((context.currentTime - start) / beatSeconds);
        if (index !== last && beats[index]) {
          label.textContent = shortDate(beats[index].date);
          while (last < index) ticks[++last].classList.add('played');
        }
        frame = requestAnimationFrame(update);
      }
      update();
    } catch {
      if (context !== audio) return;
      stop();
      label.textContent = 'Unavailable';
    }
  };
  return stop;
}
