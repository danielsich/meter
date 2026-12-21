/**
 * Canvas painters for printed surfaces on the bench: time cards, the blotter
 * calendar, stamp labels, tape, dials. Everything is generated in the browser,
 * so no image or texture is ever fetched.
 */
import type { Card, CalendarDay, ModelRoll } from '../bench-data';
import { WEEKDAYS, punchSize } from '../bench-data';
import { formatMinutes, formatModel, formatNumber, formatTokens } from '../display';

export const INK = {
  graphite: '#23262a',
  faint: 'rgba(35,38,42,.38)',
  claude: '#5140b0',
  codex: '#2f7a62',
  other: '#6b5d45',
  red: '#a8322a',
  manila: '#e8d9ab',
  manilaDark: '#d9c792',
};
export const MONO = '"IBM Plex Mono", ui-monospace, monospace';
export const SANS = '"Archivo Variable", "Archivo", system-ui, sans-serif';

export function inkFor(assistant: string | null | undefined) {
  return assistant === 'claude' ? INK.claude : assistant === 'codex' ? INK.codex : INK.other;
}

export function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!] as const;
}

/** Deterministic noise so textures do not shimmer between rebuilds. */
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function hash(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Fibrous paper base. */
export function paper(ctx: CanvasRenderingContext2D, w: number, h: number, base = INK.manila, seed = 7) {
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  const r = rng(seed);
  for (let i = 0; i < (w * h) / 220; i++) {
    ctx.fillStyle = `rgba(${r() < 0.5 ? '90,70,30' : '255,250,230'},${0.025 + r() * 0.04})`;
    ctx.fillRect(r() * w, r() * h, 1 + r() * 3, 1);
  }
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(80,55,20,.16)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/** Text that looks rubber-stamped: slightly uneven ink. */
export function stamp(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, seed = 1) {
  const r = rng(seed);
  ctx.save();
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.86;
  ctx.fillText(text, x, y);
  ctx.globalCompositeOperation = 'destination-out';
  const m = ctx.measureText(text);
  const h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
  const left = ctx.textAlign === 'center' ? x - m.width / 2 : ctx.textAlign === 'right' ? x - m.width : x;
  for (let i = 0; i < m.width * 0.9; i++) {
    ctx.globalAlpha = 0.15 + r() * 0.35;
    ctx.fillRect(left + r() * m.width, y - m.actualBoundingBoxAscent + r() * h, 1 + r() * 2, 1 + r() * 2);
  }
  ctx.restore();
}

export function fit(ctx: CanvasRenderingContext2D, text: string, max: number) {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1);
  return t + '…';
}

const time = (s: number) => new Date(s * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const day = (s: number) => new Date(s * 1000).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });

/** Card geometry in canvas pixels; shared with the hole mask. */
export const CARD_PX = { w: 512, h: 1024, gridX: 92, gridY: 236, cellW: 54, cellH: 27 };

export function holeCenters(card: Card) {
  const out: { x: number; y: number; r: number }[] = [];
  if (!card.punch) return out;
  const { gridX, gridY, cellW, cellH } = CARD_PX;
  card.punch.grid.forEach((row, d) =>
    row.forEach((count, h) => {
      const size = punchSize(count, card.punch!.max);
      if (size) out.push({ x: gridX + d * cellW + cellW / 2, y: gridY + h * cellH + cellH / 2, r: [0, 6, 9.5, 12.5][size] });
    }),
  );
  return out;
}

export function cardFront(card: Card, rank: number) {
  const { w, h, gridX, gridY, cellW, cellH } = CARD_PX;
  const [c, ctx] = canvas(w, h);
  paper(ctx, w, h, INK.manila, hash(card.key));
  const ink = inkFor(card.assistant);
  // Header band
  ctx.fillStyle = INK.graphite;
  ctx.font = `600 20px ${MONO}`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('NO. ' + String(rank).padStart(3, '0'), 28, 50);
  ctx.textAlign = 'right';
  ctx.fillText('TIME CARD', w - 28, 50);
  ctx.textAlign = 'left';
  ctx.fillRect(28, 64, w - 56, 3);
  ctx.font = `800 44px ${SANS}`;
  ctx.fillText(fit(ctx, card.name, w - 56), 28, 122);
  ctx.font = `600 28px ${MONO}`;
  stamp(ctx, card.assistant.toUpperCase(), 28, 166, ink, hash(card.key + 'a'));
  ctx.fillStyle = INK.graphite;
  ctx.font = `500 17px ${MONO}`;
  ctx.textAlign = 'right';
  ctx.fillText('PROMPTS BY LOCAL HOUR', w - 28, 162);
  ctx.textAlign = 'left';
  ctx.fillRect(28, 182, w - 56, 1.5);

  // Grid: 7 weekday columns × 24 hour rows.
  ctx.font = `600 17px ${MONO}`;
  ctx.textAlign = 'center';
  WEEKDAYS.forEach((d, i) => ctx.fillText(d.slice(0, 2).toUpperCase(), gridX + i * cellW + cellW / 2, gridY - 14));
  ctx.textAlign = 'right';
  ctx.font = `500 15px ${MONO}`;
  for (let hr = 0; hr < 24; hr++) {
    ctx.fillStyle = hr % 6 === 0 ? INK.graphite : INK.faint;
    ctx.fillText(String(hr).padStart(2, '0'), gridX - 14, gridY + hr * cellH + cellH / 2 + 5);
  }
  ctx.strokeStyle = INK.faint;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 7; i++) {
    ctx.beginPath();
    ctx.moveTo(gridX + i * cellW, gridY - 4);
    ctx.lineTo(gridX + i * cellW, gridY + 24 * cellH);
    ctx.stroke();
  }
  for (let hr = 0; hr <= 24; hr += 6) {
    ctx.beginPath();
    ctx.moveTo(gridX - 4, gridY + hr * cellH);
    ctx.lineTo(gridX + 7 * cellW, gridY + hr * cellH);
    ctx.stroke();
  }
  // Dotted guide for every empty slot, like the pre-printed punch positions.
  ctx.fillStyle = 'rgba(35,38,42,.16)';
  for (let d = 0; d < 7; d++)
    for (let hr = 0; hr < 24; hr++) {
      ctx.beginPath();
      ctx.arc(gridX + d * cellW + cellW / 2, gridY + hr * cellH + cellH / 2, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  // Burnt edge around every punched hole.
  for (const hole of holeCenters(card)) {
    ctx.beginPath();
    ctx.arc(hole.x, hole.y, hole.r + 2.5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(70,50,20,.45)';
    ctx.fill();
  }
  if (!card.punch) {
    ctx.fillStyle = 'rgba(232,217,171,.9)';
    ctx.fillRect(gridX + 8, gridY + 9 * cellH, 7 * cellW - 16, 6 * cellH);
    ctx.fillStyle = INK.graphite;
    ctx.textAlign = 'center';
    ctx.font = `600 18px ${MONO}`;
    ctx.fillText('NOT PUNCHED', gridX + 3.5 * cellW, gridY + 11 * cellH);
    ctx.font = `500 15px ${MONO}`;
    ctx.fillText('needs prompt timestamps', gridX + 3.5 * cellW, gridY + 12.2 * cellH);
    ctx.fillText('(--detail raw)', gridX + 3.5 * cellW, gridY + 13.2 * cellH);
  }

  // Totals footer
  const fy = gridY + 24 * cellH + 34;
  ctx.textAlign = 'left';
  ctx.fillStyle = INK.graphite;
  ctx.fillRect(28, fy - 18, w - 56, 1.5);
  const cells: [string, string][] = [
    ['TIME', formatMinutes(card.minutes)],
    ['PROMPTS', formatNumber(card.prompts)],
    ['SESSIONS', formatNumber(card.sessions)],
  ];
  cells.forEach(([k, v], i) => {
    const x = 28 + i * 156;
    ctx.font = `500 14px ${MONO}`;
    ctx.fillStyle = INK.faint;
    ctx.fillText(k, x, fy + 8);
    ctx.font = `600 24px ${MONO}`;
    ctx.fillStyle = INK.graphite;
    ctx.fillText(v, x, fy + 40);
  });
  return c;
}

/** White = paper, black = punched hole. Used as the alpha map. */
export function cardMask(card: Card, mirror = false) {
  const { w, h } = CARD_PX;
  const [c, ctx] = canvas(w / 2, h / 2);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w / 2, h / 2);
  ctx.fillStyle = '#000';
  for (const hole of holeCenters(card)) {
    ctx.beginPath();
    ctx.arc((mirror ? w - hole.x : hole.x) / 2, hole.y / 2, hole.r / 2, 0, Math.PI * 2);
    ctx.fill();
  }
  // Corner notch, like a real time card.
  ctx.beginPath();
  ctx.moveTo(mirror ? w / 2 : 0, 0);
  ctx.lineTo(mirror ? w / 2 - 18 : 18, 0);
  ctx.lineTo(mirror ? w / 2 : 0, 18);
  ctx.fill();
  return c;
}

export function cardBack(card: Card) {
  const { w, h } = CARD_PX;
  const [c, ctx] = canvas(w, h);
  paper(ctx, w, h, INK.manilaDark, hash(card.key + 'b'));
  ctx.fillStyle = INK.graphite;
  ctx.font = `600 20px ${MONO}`;
  ctx.fillText('IN / OUT · LOCAL TIME', 28, 50);
  ctx.fillRect(28, 64, w - 56, 3);
  ctx.font = `500 15px ${MONO}`;
  ctx.fillStyle = INK.faint;
  ['DATE', 'IN', 'OUT', 'MIN', 'PR'].forEach((k, i) => ctx.fillText(k, [28, 150, 250, 350, 430][i], 96));
  const ink = inkFor(card.assistant);
  card.recent.forEach((s, i) => {
    const y = 132 + i * 40;
    ctx.fillStyle = INK.graphite;
    ctx.font = `600 19px ${MONO}`;
    ctx.fillText(day(s.start), 28, y);
    ctx.font = `600 21px ${MONO}`;
    stamp(ctx, time(s.start), 150, y, ink, i * 7 + 3);
    stamp(ctx, time(s.end), 250, y, ink, i * 7 + 5);
    ctx.fillStyle = INK.graphite;
    ctx.font = `500 19px ${MONO}`;
    ctx.fillText(String(Math.round(s.minutes)), 350, y);
    ctx.fillText(String(s.prompts), 430, y);
    ctx.fillStyle = INK.faint;
    ctx.fillRect(28, y + 12, w - 56, 1);
  });
  if (!card.recent.length) {
    ctx.font = `500 17px ${MONO}`;
    ctx.fillStyle = INK.graphite;
    ctx.fillText('No sessions in this export.', 28, 140);
    ctx.fillText('Sessions need --detail sessions.', 28, 168);
  }
  // Daily strip: last 28 UTC days with activity on this card.
  const days = card.daily.slice(-28);
  const top = 520;
  ctx.fillStyle = INK.graphite;
  ctx.font = `600 18px ${MONO}`;
  ctx.fillText('MINUTES PER UTC DAY', 28, top);
  ctx.fillRect(28, top + 14, w - 56, 1.5);
  const peak = Math.max(1, ...days.map((d) => d.minutes));
  const bw = (w - 56) / 28;
  days.forEach((d, i) => {
    const bh = (d.minutes / peak) * 300;
    ctx.fillStyle = ink;
    ctx.globalAlpha = 0.8;
    ctx.fillRect(28 + i * bw + 2, top + 340 - bh, bw - 4, bh);
    ctx.globalAlpha = 1;
  });
  ctx.fillStyle = INK.graphite;
  ctx.fillRect(28, top + 340, w - 56, 1.5);
  ctx.font = `500 15px ${MONO}`;
  if (days.length) {
    ctx.fillText(days[0].date, 28, top + 366);
    ctx.textAlign = 'right';
    ctx.fillText(days[days.length - 1].date, w - 28, top + 366);
    ctx.textAlign = 'left';
  }
  ctx.font = `500 15px ${MONO}`;
  ctx.fillStyle = INK.faint;
  ctx.fillText(`${formatNumber(card.activeDays)} active days · peak ${formatMinutes(peak)}`, 28, top + 400);
  return c;
}

/** Calendar printed on the blotter's paper insert. */
export function blotter(days: CalendarDay[], w = 2048, h = 940) {
  const [c, ctx] = canvas(w, h);
  paper(ctx, w, h, '#efe6cc', 99);
  ctx.fillStyle = INK.graphite;
  ctx.font = `700 34px ${SANS}`;
  ctx.fillText('TIME LOGGED', 60, 80);
  ctx.font = `500 24px ${MONO}`;
  ctx.fillStyle = INK.faint;
  ctx.fillText('per UTC day · darker stamp = more time', 330, 80);
  const layout = calendarLayout(days, w, h);
  ctx.font = `500 20px ${MONO}`;
  ctx.fillStyle = INK.faint;
  ctx.textAlign = 'right';
  ['MON', '', 'WED', '', 'FRI', '', 'SUN'].forEach((d, i) => d && ctx.fillText(d, layout.x0 - 18, layout.y0 + i * layout.cell + layout.cell * 0.6));
  ctx.textAlign = 'left';
  // Legend: the four stamp strengths.
  const ly = h - 52;
  ctx.fillStyle = INK.faint;
  ctx.font = `500 20px ${MONO}`;
  ctx.fillText('LESS', w - 520, ly + 22);
  [0.22, 0.42, 0.64, 0.88].forEach((a, i) => {
    ctx.fillStyle = INK.claude;
    ctx.globalAlpha = a;
    ctx.fillRect(w - 450 + i * 54, ly, 40, 30);
  });
  ctx.globalAlpha = 1;
  ctx.fillStyle = INK.faint;
  ctx.fillText('MORE   <30m · <90m · <3h · 3h+', w - 230, ly + 22);
  let lastMonth = '';
  days.forEach((d, i) => {
    const { x, y } = layout.pos(i);
    const month = d.date.slice(0, 7);
    if (month !== lastMonth && layout.weekday(i) <= 3) {
      lastMonth = month;
      ctx.fillStyle = INK.graphite;
      ctx.font = `600 20px ${MONO}`;
      const label = new Date(d.date + 'T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' });
      ctx.fillText(label.toUpperCase(), x, layout.y0 - 18);
    }
    const s = layout.cell - layout.gap;
    ctx.strokeStyle = 'rgba(35,38,42,.18)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x + 0.5, y + 0.5, s - 1, s - 1);
    if (d.level) {
      const r = rng(i * 31 + d.level);
      ctx.fillStyle = INK.claude;
      ctx.globalAlpha = [0, 0.22, 0.42, 0.64, 0.88][d.level];
      const inset = 3;
      ctx.fillRect(x + inset + r() * 2, y + inset + r() * 2, s - inset * 2 - 2, s - inset * 2 - 2);
      ctx.globalAlpha = 1;
    }
  });
  return { canvas: c, layout };
}

export function calendarLayout(days: CalendarDay[], w = 2048, h = 940) {
  const first = days.length ? (new Date(days[0].date + 'T00:00:00Z').getUTCDay() + 6) % 7 : 0;
  const weeks = Math.max(1, Math.ceil((days.length + first) / 7));
  const y0 = 170;
  const cell = Math.min((w - 210) / weeks, (h - y0 - 90) / 7, 118);
  // Centre the grid; day labels sit to its left.
  const x0 = Math.max(150, (w - weeks * cell) / 2 + 40);
  const gap = Math.max(2, cell * 0.12);
  const weekday = (i: number) => (i + first) % 7;
  const pos = (i: number) => ({
    x: x0 + Math.floor((i + first) / 7) * cell,
    y: y0 + weekday(i) * cell,
  });
  return { x0, y0, cell, gap, weeks, pos, weekday, w, h };
}

export function label(text: string, sub: string | null, opts: { w?: number; h?: number; bg?: string; ink?: string; size?: number } = {}) {
  const { w = 512, h = 160, bg = INK.manila, ink = INK.graphite, size = 64 } = opts;
  const [c, ctx] = canvas(w, h);
  paper(ctx, w, h, bg, hash(text));
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.font = `700 ${size}px ${SANS}`;
  ctx.fillText(fit(ctx, text, w - 30), w / 2, sub ? h * 0.52 : h * 0.62);
  if (sub) {
    ctx.font = `600 ${Math.round(size * 0.5)}px ${MONO}`;
    ctx.fillText(fit(ctx, sub, w - 30), w / 2, h * 0.86);
  }
  return c;
}

/** Engraved brass tag face. */
export function brassTag(skill: string, uses: number) {
  const [c, ctx] = canvas(256, 384);
  const g = ctx.createLinearGradient(0, 0, 256, 384);
  g.addColorStop(0, '#d2b47a');
  g.addColorStop(0.5, '#b8955a');
  g.addColorStop(1, '#9c7a44');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 384);
  const r = rng(hash(skill));
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = `rgba(${r() < 0.5 ? '60,40,10' : '255,240,200'},${r() * 0.08})`;
    ctx.fillRect(r() * 256, r() * 384, r() * 30, 1);
  }
  ctx.fillStyle = 'rgba(40,28,8,.88)';
  ctx.textAlign = 'center';
  ctx.font = `600 34px ${MONO}`;
  const words = skill.length > 11 ? [skill.slice(0, 11), skill.slice(11, 22)] : [skill];
  words.forEach((wd, i) => ctx.fillText(fit(ctx, wd, 230), 128, 190 + i * 40));
  ctx.font = `700 64px ${SANS}`;
  ctx.fillText(formatNumber(uses), 128, 320);
  return c;
}

/** Printed adding-machine tape for one model. */
export function tape(roll: ModelRoll) {
  const rows: [string, number][] = [
    ['INPUT', roll.input],
    ['OUTPUT', roll.output],
    ['  of which reasoning', roll.reasoning],
    ['CACHE READ', roll.cache_read],
    ['CACHE WRITE', roll.cache_write],
  ];
  const [c, ctx] = canvas(384, 1024);
  paper(ctx, 384, 1024, '#f4efe2', hash(roll.model));
  ctx.fillStyle = INK.graphite;
  ctx.font = `600 26px ${MONO}`;
  ctx.fillText(fit(ctx, formatModel(roll.model), 330), 26, 70);
  ctx.font = `500 20px ${MONO}`;
  ctx.fillStyle = INK.faint;
  ctx.fillText(formatNumber(roll.responses) + ' responses', 26, 104);
  let y = 180;
  for (const [k, v] of rows) {
    ctx.fillStyle = INK.faint;
    ctx.font = `500 19px ${MONO}`;
    ctx.fillText(k, 26, y);
    ctx.fillStyle = INK.graphite;
    ctx.font = `600 28px ${MONO}`;
    ctx.textAlign = 'right';
    ctx.fillText(formatNumber(v), 358, y + 36);
    ctx.textAlign = 'left';
    y += 96;
  }
  ctx.fillRect(26, y - 30, 332, 2);
  ctx.fillRect(26, y - 24, 332, 2);
  ctx.font = `500 19px ${MONO}`;
  ctx.fillText('TOTAL', 26, y + 6);
  ctx.font = `700 34px ${MONO}`;
  ctx.textAlign = 'right';
  stamp(ctx, formatNumber(roll.total), 358, y + 50, inkFor(roll.assistant), 4);
  ctx.textAlign = 'left';
  ctx.font = `500 19px ${MONO}`;
  ctx.fillStyle = INK.faint;
  ctx.fillText(`${(roll.share * 100).toFixed(1)}% of all tokens`, 26, y + 96);
  ctx.fillText('reasoning is part of output', 26, y + 126);
  return c;
}

/** Roll end cap: cardboard core, paper wraps, model label. */
export function rollEnd(roll: ModelRoll) {
  const [c, ctx] = canvas(256, 256);
  ctx.fillStyle = '#f2ecdc';
  ctx.fillRect(0, 0, 256, 256);
  for (let r = 128; r > 34; r -= 2.2) {
    ctx.strokeStyle = `rgba(90,80,60,${0.06 + (r % 7) * 0.01})`;
    ctx.beginPath();
    ctx.arc(128, 128, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = inkFor(roll.assistant);
  ctx.beginPath();
  ctx.arc(128, 128, 126, 0, Math.PI * 2);
  ctx.lineWidth = 6;
  ctx.strokeStyle = inkFor(roll.assistant);
  ctx.stroke();
  ctx.fillStyle = '#a17c4d';
  ctx.beginPath();
  ctx.arc(128, 128, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#3b2c1a';
  ctx.beginPath();
  ctx.arc(128, 128, 26, 0, Math.PI * 2);
  ctx.fill();
  return c;
}

export function rollSide(roll: ModelRoll) {
  const [c, ctx] = canvas(512, 128);
  paper(ctx, 512, 128, '#f4efe2', hash(roll.model) + 3);
  ctx.fillStyle = inkFor(roll.assistant);
  ctx.fillRect(0, 0, 512, 10);
  ctx.fillStyle = 'rgba(35,38,42,.5)';
  ctx.font = `500 16px ${MONO}`;
  for (let i = 0; i < 5; i++) ctx.fillText(formatTokens(roll.total) + '   ' + formatModel(roll.model), 10 + i * 30, 40 + i * 18);
  return c;
}

export interface DialHand {
  value: number;
  color: string;
  width: number;
  length: number;
}

/** Round dial face from `min` to `max` over 270 degrees. */
export function dial(opts: { title: string; unit: string; max: number; ticks: number; face?: string; ink?: string; sub?: string }) {
  const { title, unit, max, ticks, face = '#f3efe4', ink = INK.graphite, sub } = opts;
  const [c, ctx] = canvas(512, 512);
  ctx.fillStyle = face;
  ctx.beginPath();
  ctx.arc(256, 256, 256, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  const start = Math.PI * 0.75;
  const sweep = Math.PI * 1.5;
  for (let i = 0; i <= ticks * 5; i++) {
    const a = start + (sweep * i) / (ticks * 5);
    const major = i % 5 === 0;
    ctx.lineWidth = major ? 5 : 2;
    ctx.beginPath();
    ctx.moveTo(256 + Math.cos(a) * 222, 256 + Math.sin(a) * 222);
    ctx.lineTo(256 + Math.cos(a) * (major ? 190 : 206), 256 + Math.sin(a) * (major ? 190 : 206));
    ctx.stroke();
    if (major) {
      ctx.font = `600 30px ${MONO}`;
      const v = (max * i) / (ticks * 5);
      const text = v >= 1000 ? formatTokens(v) : Number.isInteger(v) ? String(v) : v.toFixed(1);
      ctx.fillText(text, 256 + Math.cos(a) * 156, 256 + Math.sin(a) * 156 + 10);
    }
  }
  ctx.font = `700 30px ${SANS}`;
  ctx.fillText(title, 256, 350);
  ctx.font = `500 22px ${MONO}`;
  ctx.fillText(unit, 256, 384);
  if (sub) {
    ctx.font = `500 20px ${MONO}`;
    ctx.fillStyle = INK.faint;
    ctx.fillText(sub, 256, 430);
  }
  return c;
}

export function dialAngle(value: number, max: number) {
  const t = Math.max(0, Math.min(1, max ? value / max : 0));
  return Math.PI * 0.75 + Math.PI * 1.5 * t;
}

/** Major tick count that gives whole-number steps for a nice maximum. */
export function dialTicks(max: number) {
  return [5, 4, 6, 3, 2].find((n) => Number.isInteger(max / n)) ?? 5;
}

/** "Nice" upper bound for a dial. */
export function niceMax(v: number) {
  if (!(v > 0)) return 1;
  const e = 10 ** Math.floor(Math.log10(v));
  for (const f of [1, 1.2, 1.5, 2, 2.4, 3, 4, 5, 6, 8, 10]) if (v <= f * e) return f * e;
  return 10 * e;
}

/** Strip of wood grain for the bench top. */
export function woodGrain(w = 1024, h = 512) {
  const [c, ctx] = canvas(w, h);
  ctx.fillStyle = '#b8956a';
  ctx.fillRect(0, 0, w, h);
  const r = rng(42);
  for (let plank = 0; plank < 6; plank++) {
    const y0 = (plank * h) / 6;
    ctx.fillStyle = `rgba(${120 + r() * 30},${80 + r() * 20},${40 + r() * 10},${0.12 + r() * 0.1})`;
    ctx.fillRect(0, y0, w, h / 6);
    for (let i = 0; i < 70; i++) {
      const y = y0 + r() * (h / 6);
      ctx.strokeStyle = `rgba(90,58,26,${0.05 + r() * 0.12})`;
      ctx.lineWidth = 0.6 + r() * 1.6;
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x <= w; x += 32) ctx.lineTo(x, y + Math.sin(x * 0.006 + i) * (2 + r() * 3));
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(40,25,10,.35)';
    ctx.fillRect(0, y0, w, 1.5);
  }
  return c;
}

export function wallTexture(w = 512, h = 512) {
  const [c, ctx] = canvas(w, h);
  ctx.fillStyle = '#26312f';
  ctx.fillRect(0, 0, w, h);
  const r = rng(5);
  for (let i = 0; i < 9000; i++) {
    ctx.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${r() * 0.035})`;
    ctx.fillRect(r() * w, r() * h, 2, 2);
  }
  return c;
}

/** Tent card that stands where a missing report would be. */
export function tent(title: string, flag: string) {
  const [c, ctx] = canvas(512, 256);
  paper(ctx, 512, 256, '#f1ead6', hash(title));
  ctx.strokeStyle = INK.red;
  ctx.lineWidth = 4;
  ctx.setLineDash([14, 8]);
  ctx.strokeRect(14, 14, 484, 228);
  ctx.setLineDash([]);
  ctx.fillStyle = INK.graphite;
  ctx.textAlign = 'center';
  ctx.font = `700 40px ${SANS}`;
  ctx.fillText(fit(ctx, title, 460), 256, 100);
  ctx.font = `600 34px ${MONO}`;
  stamp(ctx, 'NOT EXPORTED', 256, 152, INK.red, 9);
  ctx.fillStyle = INK.graphite;
  ctx.font = `500 30px ${MONO}`;
  ctx.fillText(flag, 256, 206);
  return c;
}
