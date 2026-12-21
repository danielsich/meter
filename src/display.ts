/** Format a duration in minutes as "Xh Ym" (e.g. 1234.76 → "20h 34m"). */
export function formatMinutes(minutesValue: number): string {
  const value = Number(minutesValue);
  const total = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return `${hours}h ${minutes}m`;
}

/** Compact axis-tick label, e.g. 300 → "5h", 90 → "1h30m", 30 → "30m". */
export function formatTick(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const remainder = Math.round(minutes % 60);
  if (hours === 0) return `${remainder}m`;
  if (remainder === 0) return `${hours}h`;
  return `${hours}h${remainder}m`;
}

export function formatNumber(value: number): string {
  // Coerce first: a "numeric" field that is actually a string would otherwise
  // pass through String.prototype.toLocaleString() unchanged and reach innerHTML.
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue.toLocaleString('en-US') : '0';
}

/** Display the exported version and variant together. Keep the raw ID for grouping. */
export function formatModel(model: string): string {
  const gpt = /^gpt-(\d+(?:\.\d+)*)(?:-([a-z]+))?$/i.exec(model);
  if (gpt) {
    const [, version, variant] = gpt;
    return 'GPT-' + version + (variant ? ' ' + variant[0].toUpperCase() + variant.slice(1) : '');
  }
  return model.replace(/^claude-(sonnet|opus|haiku)-(\d+)-(\d+)$/i,
    (_, family: string, major, minor) => `Claude ${family[0].toUpperCase()}${family.slice(1)} ${major}.${minor}`);
}

/** Compact token count matching clockwork's CLI output (for example 1.2M). */
export function formatTokens(value: number): string {
  const tokenValue = Number(value);
  const safe = Number.isFinite(tokenValue) ? Math.max(0, tokenValue) : 0;
  if (safe >= 1_000_000_000) return `${(safe / 1_000_000_000).toFixed(1)}B`;
  if (safe >= 1_000_000) return `${(safe / 1_000_000).toFixed(1)}M`;
  if (safe >= 1_000) return `${(safe / 1_000).toFixed(1)}K`;
  return formatNumber(safe);
}

export function formatGeneratedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

/** Epoch seconds → medium date, e.g. "Jul 6, 2026". */
export function formatDate(seconds: number): string {
  const date = new Date(seconds * 1000);
  if (Number.isNaN(date.getTime())) return 'not available';
  return date.toLocaleDateString('en-US', { dateStyle: 'medium' });
}

/** "YYYY-MM-DD" (UTC) → "Mon, Jul 6" for calendar tooltips. */
export function formatDayLabel(dateStr: string): string {
  const date = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return dateStr;
  return date.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

/** "YYYY-MM-DD" (UTC) → "Jul 6" for compact axis labels. */
export function shortDate(dateStr: string): string {
  const date = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return dateStr;
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

/** Round `range` to a "nice" 1/2/5×10ⁿ value for tick spacing. */
function niceNum(range: number, round: boolean): number {
  const exponent = Math.floor(Math.log10(range));
  const fraction = range / Math.pow(10, exponent);
  let nice: number;
  if (round) {
    if (fraction < 1.5) nice = 1;
    else if (fraction < 3) nice = 2;
    else if (fraction < 7) nice = 5;
    else nice = 10;
  } else {
    if (fraction <= 1) nice = 1;
    else if (fraction <= 2) nice = 2;
    else if (fraction <= 5) nice = 5;
    else nice = 10;
  }
  return nice * Math.pow(10, exponent);
}

/** Build a graduated scale (in minutes) that comfortably contains `maxMinutes`. */
export function buildScale(maxMinutes: number): { axisMax: number; ticks: number[] } {
  if (!(maxMinutes > 0)) return { axisMax: 60, ticks: [0, 60] };
  const maxHours = maxMinutes / 60;
  const stepHours = niceNum(maxHours / 5, true);
  const count = Math.ceil(maxHours / stepHours);
  const ticks: number[] = [];
  for (let i = 0; i <= count; i++) ticks.push(Math.round(i * stepHours * 60));
  return { axisMax: count * stepHours * 60, ticks };
}

export function duration(minutes: number): string {
  if (minutes > 0 && minutes < 1) return '<1m';
  const whole = Math.floor(minutes);
  return whole < 60 ? whole + 'm' : formatNumber(Math.floor(whole / 60)) + 'h ' + whole % 60 + 'm';
}

/** Vertical position as a percentage from the top, with zero at the baseline. */
export function tokenAxis(values: Iterable<number>, log: boolean) {
  let min = Infinity;
  let max = 0;
  for (const n of values) {
    if (n > 0) min = Math.min(min, n);
    max = Math.max(max, n);
  }
  if (!log) {
    const step = Math.max(1, niceNum(Math.max(max, 1) / 4, true));
    const count = Math.max(1, Math.ceil(max / step));
    const ticks = Array.from({ length: count + 1 }, (_, i) => i * step);
    return { ticks, y: (n: number) => 100 * (1 - n / (step * count)) };
  }

  const low = max ? Math.floor(Math.log10(min)) : 0;
  const high = Math.max(low + 1, Math.ceil(Math.log10(max)));
  const stride = Math.ceil((high - low) / 5);
  // Reserve a separate baseline below the lowest positive decade. This keeps
  // ratios accurate above zero and paths continuous through idle periods.
  const positiveHeight = 88;
  const ticks = [0];
  for (let power = low; power < high; power += stride) {
    for (const factor of high - low <= 2 ? [1, 2, 5] : [1]) ticks.push(factor * 10 ** power);
  }
  ticks.push(10 ** high);
  return {
    ticks,
    y: (n: number) => n > 0 ? positiveHeight * (high - Math.log10(n)) / (high - low) : 100,
  };
}
