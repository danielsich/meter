import type { RecapCard } from './recap';

type Pen = CanvasRenderingContext2D;
const tau = 2 * Math.PI;
const ink = '#17112c', paper = '#fff9e9', pink = '#ff70ba', lime = '#dbfc54';
const violet = '#5222c5', orange = '#ff592f', blue = '#95e4ff';
const themes = {
  time: [violet, paper, lime],
  record: [pink, ink, violet],
  peak: [ink, paper, orange],
  streak: [lime, ink, violet],
  hour: ['#20207f', paper, pink],
  tokens: [ink, paper, blue],
  tempo: [lime, ink, violet],
  duet: [ink, paper, pink],
  take: ['#102e38', paper, lime],
  breakout: [blue, ink, violet],
  tracklist: [ink, paper, lime],
  weekday: [ink, paper, lime],
  comeback: [orange, ink, paper],
  night: ['#201853', paper, '#ffde88'],
  single: ['#702146', paper, '#ffd853'],
  length: ['#faadc9', ink, violet],
  rush: ['#132d31', paper, lime],
  models: [blue, ink, violet],
  finale: ['#bcabff', ink, violet],
};

function disc(c: Pen, x: number, y: number, r: number, color: string) {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, r, 0, tau);
  c.fill();
}

// A trefoil built from colored cross sections. Rotate in 3D, perspective
// project, then paint from back to front so the lobes weave over one another.
export function ribbon(c: Pen, phase: number, tilt: number, twist: number) {
  const pitch = .42 + tilt;
  const yaw = phase * .32 + twist;
  const slices = [];
  for (let i = 0; i < 360; i++) {
    const t = i * tau / 360;
    const x = Math.sin(t) + 2 * Math.sin(2 * t);
    const y = Math.cos(t) - 2 * Math.cos(2 * t);
    const z = -Math.sin(3 * t);
    const v = y * Math.cos(pitch) - z * Math.sin(pitch);
    const depth = z * Math.cos(pitch) + y * Math.sin(pitch);
    const scale = 48 / (1 - depth / 11);
    slices.push({ i, depth, x: (x * Math.cos(yaw) - v * Math.sin(yaw)) * scale,
      y: (v * Math.cos(yaw) + x * Math.sin(yaw)) * scale, r: scale * .73 });
  }
  const palette = [pink, orange, lime, blue, '#a78aff', paper];
  for (const { i, x, y, r } of slices.sort((a, b) => a.depth - b.depth)) {
    const band = (i + Math.floor(phase * 16)) % 360;
    disc(c, x, y, r, band % 6 === 0 ? ink : palette[Math.floor(band / 60)]);
  }
}

function spark(c: Pen, x: number, y: number, radius: number, points = 4) {
  c.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = i * Math.PI / points;
    const r = i % 2 ? radius * (points === 4 ? .23 : .78) : radius;
    c.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  c.closePath();
  c.fill();
}

function illustration(c: Pen, card: RecapCard, phase: number, accent: string) {
  const bars = card.bars ?? [];
  const pulse = Math.sin(phase);
  c.save();
  c.translate(270, 218);
  switch (card.kind) {
    case 'time':
    case 'tokens':
      if (card.kind === 'tokens') {
        for (let i = 0; i < 18; i++) {
          c.rotate(.1 + pulse * .025);
          c.strokeStyle = i % 2 ? pink : violet;
          c.lineWidth = 6;
          const n = 250 - i * 11;
          c.strokeRect(-n, -n, n * 2, n * 2);
        }
        c.scale(.72, .72);
      }
      ribbon(c, phase, pulse * .22, 0);
      break;
    case 'record':
      c.rotate(-.25);
      for (let i = bars.length - 1; i >= 0; i--) {
        const x = (i - (bars.length - 1) / 2) * 112;
        const r = 95 + bars[i] * 66;
        disc(c, x, 0, r + 3, paper);
        disc(c, x, 0, r, ink);
        for (let j = 63; j < r; j += 7) {
          c.beginPath();
          c.arc(x, 0, j, 0, tau);
          c.strokeStyle = '#494167';
          c.stroke();
        }
        disc(c, x, 0, 57, [lime, orange, blue][i]);
        disc(c, x, 0, 10, ink);
        c.save();
        c.translate(x, 0);
        c.rotate(phase + i);
        c.fillStyle = paper;
        spark(c, 92, 0, 25);
        c.restore();
      }
      break;
    case 'peak': {
      // Layer the daily time series like ridgelines on an album sleeve.
      const stride = Math.max(1, Math.ceil(bars.length / 270));
      for (let row = 0; row < 12; row++) {
        c.beginPath();
        c.moveTo(-280, 180);
        for (let i = 0; i < bars.length; i += stride) {
          const x = (i + .5) / bars.length * 540 - 270;
          const y = 10 + row * 23 - 155 * bars[i] + 9 * Math.sin(i + row * .4 + phase);
          c.lineTo(x, y);
        }
        c.lineTo(280, 180);
        c.fillStyle = row === 0 ? accent : ink;
        c.fill();
        c.lineWidth = 3;
        c.strokeStyle = row < 4 ? orange : row < 8 ? pink : paper;
        c.stroke();
      }
      break;
    }
    case 'hour': {
      disc(c, 0, -22 + pulse * 10, 124, accent);
      for (let i = 0; i < 8; i++) {
        c.fillStyle = '#20207f';
        c.fillRect(-130, -30 + i * 16 + 4 * pulse, 260, 2 + i);
      }
      const width = 540 / bars.length;
      for (let i = 0; i < bars.length; i++) {
        const height = bars[i] * (174 + 12 * Math.sin(phase + i));
        c.fillStyle = bars[i] === 1 ? lime : blue;
        c.fillRect(-270 + i * width, 156 - height, Math.max(.8, width * .8), height);
      }
      break;
    }
    case 'streak':
      c.rotate(-.14);
      for (let i = 0; i < 13; i++) {
        c.fillStyle = i % 2 ? violet : ink;
        const x = i * 53 - 318;
        const y = 93 * Math.sin(i * .65 + phase);
        c.fillRect(x, y - 70, 46, 140);
      }
      c.fillStyle = orange;
      spark(c, 0, 0, 133 + 8 * pulse, 14);
      c.fillStyle = paper;
      spark(c, 0, 0, 90);
      break;
    case 'tempo': {
      // The peaks get closer together as the prompt rate increases.
      const frequency = 2 + Math.log2(1 + bars[0]);
      for (let layer = 0; layer < 3; layer++) {
        c.fillStyle = [violet, pink, ink][layer];
        for (let x = -270; x <= 270; x += 6) {
          const t = x / 540 * tau * frequency - phase;
          const envelope = Math.pow(.5 + .5 * Math.cos(t), 4);
          const height = 4 + envelope * (86 + 32 * Math.sin(t * .41 + phase));
          const y = Math.sin(x / 88 + phase + layer * 1.8) * 47;
          c.fillRect(x, y - height, 4, height * 2);
        }
      }
      break;
    }
    case 'take': {
      const start = bars[0] * tau - Math.PI / 2;
      const sweep = Math.max(.005, bars[1] * tau);
      disc(c, 0, 0, 162, ink);
      for (let j = 0; j < 96; j++) {
        c.fillStyle = j % 4 ? '#817da0' : paper;
        c.fillRect(-1.5, -155, 3, j % 4 ? 6 : 14);
        c.rotate(tau / 96);
      }
      c.lineCap = 'round';
      c.lineWidth = 19;
      c.strokeStyle = '#393450';
      c.beginPath();
      c.arc(0, 0, 122, 0, tau);
      c.stroke();
      c.strokeStyle = accent;
      c.beginPath();
      c.arc(0, 0, 122, start, start + sweep);
      c.stroke();
      c.fillStyle = paper;
      c.font = '600 16px "JetBrains Mono"';
      c.textAlign = 'center';
      for (const [j, number] of ['00', '06', '12', '18'].entries()) {
        c.fillText(number, Math.sin(j * tau / 4) * 90, 6 - Math.cos(j * tau / 4) * 90);
      }
      const hand = start + sweep * (.5 - .5 * Math.cos(phase));
      c.rotate(hand);
      c.fillStyle = pink;
      c.fillRect(-16, -2, 138, 4);
      disc(c, 0, 0, 9, pink);
      disc(c, 122, 0, 7, pink);
      break;
    }
    case 'duet': {
      // Sort short ribbon segments by depth to alternate the overpasses.
      const strands = [];
      for (let x = -330; x <= 330; x += 2) {
        const a = x / 62 + phase;
        for (const side of [1, -1]) {
          const share = side === 1 ? bars[0] : 1 - bars[0];
          strands.push({ x, y: side * Math.sin(a) * 79, z: side * Math.cos(a),
            radius: 11 + 46 * share, color: side === 1 ? orange : blue });
        }
      }
      for (const {x, y, radius, color} of strands.sort((a, b) => a.z - b.z)) {
        disc(c, x, y, radius, color);
      }
      break;
    }
    case 'breakout': {
      c.rotate(-.16);
      for (let i = 0; i < 17; i++) {
        const t = i / 16;
        const height = 14 + 239 * (bars[0] + (bars[1] - bars[0]) * t);
        c.fillStyle = i === 16 ? ink : violet;
        c.fillRect(i * 30 - 251, 114 - height, 22, height);
      }
      c.fillStyle = lime;
      spark(c, 168, -60, 68 + pulse * 7, 11);
      c.fillStyle = ink;
      c.font = '700 64px "Space Grotesk"';
      c.textAlign = 'center';
      c.fillText('↗', 168, -40);
      break;
    }
    case 'weekday':
    case 'length': {
      const week = card.kind === 'weekday';
      const labels = week ? ['M','T','W','T','F','S','S'] : ['<15m','15–29m','30–59m','1–2h','2h+'];
      const stride = 482 / bars.length;
      const max = Math.max(...bars);
      c.font = '700 17px "JetBrains Mono"';
      c.textAlign = 'center';
      bars.forEach((value, i) => {
        const x = (i - (bars.length - 1) / 2) * stride;
        const height = 237 * value / max;
        if (week) {
          for (let j = 0; j < 17; j++) {
            c.fillStyle = j * 14 >= height ? '#332c4b' : value === max ? lime : j > 9 ? pink : violet;
            c.fillRect(x - 27, 98 - j * 14, 54, 10);
          }
          if (value === max) {
            c.fillStyle = lime;
            spark(c, x, -144, 13 + pulse * 3);
          }
        } else {
          c.fillStyle = ink;
          c.fillRect(x - 4, -130, 8, 240);
          for (let j = 0; j <= 10; j++) c.fillRect(x - 19, 110 - j * 24, 38, 2);
          const y = 110 - height;
          c.fillRect(x - 35, y - 17, 70, 40);
          c.fillStyle = value === max ? lime : paper;
          c.fillRect(x - 32, y - 14, 64, 30);
          c.fillStyle = ink;
          c.fillText(Math.round(value * 100) + '%', x, y + 7);
        }
        c.fillStyle = week ? paper : ink;
        c.fillText(labels[i], x, 146);
      });
      break;
    }
    case 'night':
      for (let i = 1; i < 50; i++) {
        c.fillStyle = i % 3 ? paper : pink;
        spark(c, (i * 197 % 526) - 263, (i * 71 % 313) - 157, 5 + 4 * Math.sin(i + phase));
      }
      disc(c, -14, 0, 136, accent);
      disc(c, 44, -39, 120, themes.night[0]);
      c.fillStyle = pink;
      spark(c, 62, -23, 58 + 6 * pulse);
      break;
    case 'single':
      disc(c, 0, 0, 158, ink);
      c.lineWidth = 94;
      c.strokeStyle = accent;
      c.beginPath();
      c.arc(0, 0, 106, -tau / 4, tau * (bars[0] - .25));
      c.stroke();
      disc(c, 0, 0, 54, orange);
      disc(c, 0, 0, 10, ink);
      c.rotate(phase);
      c.fillStyle = paper;
      spark(c, 101, 2, 39);
      break;
    case 'comeback':
      c.lineWidth = 24;
      for (let i = 0; i < 4; i++) {
        c.strokeStyle = [ink, violet, pink, paper][i];
        c.beginPath();
        c.moveTo(-280, 35 + i * 27);
        c.arc(58, 0, 35 + i * 27, tau / 4, -tau / 4, true);
        c.lineTo(-96, -35 - i * 27);
        c.stroke();
      }
      c.fillStyle = lime;
      c.beginPath();
      c.moveTo(-92, -155);
      c.lineTo(-196 - 10 * pulse, -76);
      c.lineTo(-92, 3);
      c.fill();
      break;
    case 'rush':
      bars.forEach((v, i) => {
        const x = (i - 5.5) * 42;
        const y = 102 - v * 216;
        c.fillStyle = v === 1 ? lime : blue;
        c.fillRect(x - 2, y, 4, 125 - y);
        disc(c, x, y, 9 + v * 10, v === 1 ? lime : pink);
        if (v === 1) spark(c, x, y - 36, 12 + pulse * 4);
      });
      break;
    case 'models':
      c.textAlign = 'left';
      card.stats?.forEach(([name, total], i) => {
        const y = (i - (bars.length - 1) / 2) * 104;
        c.fillStyle = ink;
        c.font = '700 23px "Space Grotesk"';
        c.fillText(name.slice(0, 48), -222, y - 11, 315);
        c.font = '600 19px "JetBrains Mono"';
        c.fillText(total, 133, y - 11, 90);
        c.fillRect(-222, y + 3, 444, 28);
        c.fillStyle = [violet, orange, pink][i];
        c.fillRect(-222, y + 3, 444 * bars[i], 28);
      });
      break;
    case 'finale':
      c.translate(0, -32);
      c.rotate(-.13 + pulse * .1);
      c.fillStyle = ink;
      spark(c, 0, 8, 142, 14);
      c.fillStyle = lime;
      spark(c, 0, 0, 142, 14);
      for (const x of [-36, 36]) {
        disc(c, x, -20, 35, ink);
        disc(c, x, -20, 31, paper);
        disc(c, x + pulse * 11, -18, 19, ink);
        disc(c, x + pulse * 11 + 6, -25, 5, paper);
      }
      c.beginPath();
      c.arc(0, 19, 51, .28, Math.PI - .28);
      c.strokeStyle = ink;
      c.lineWidth = 9;
      c.stroke();
      break;
  }
  c.restore();
}

export function paint(c: Pen, card: RecapCard, scope: string, phase: number) {
  c.save();
  c.scale(2, 2);
  const [bg, fg, accent] = themes[card.kind];
  c.fillStyle = bg;
  c.fillRect(0, 0, 540, 675);
  c.save();
  c.beginPath();
  c.rect(0, 49, 540, 341);
  c.clip();
  illustration(c, card, phase, accent);
  c.restore();
  function label(text: string, x: number, y: number, size: number, width: number,
    align: CanvasTextAlign = 'center', mono = false) {
    c.textAlign = align;
    c.fillStyle = fg;
    const font = mono ? '"JetBrains Mono"' : '"Space Grotesk"';
    c.font = `700 ${size}px ${font}`;
    const letters = Array.from(text.slice(0, 100));
    if (text.length > 100) letters.push('…');
    while (letters.length > 1 && c.measureText(letters.join('')).width > width * size / 17) {
      letters.splice(-2, 2, '…');
    }
    const value = letters.join('');
    c.font = `700 ${Math.min(size, size * width / Math.max(1, c.measureText(value).width))}px ${font}`;
    c.fillText(value, x, y, width);
  }
  label('meter', 25, 36, 28, 120, 'left');
  label('ACTIVITY RECAP', 515, 34, 15, 290, 'right', true);
  if (card.kind === 'tracklist') {
    // A cassette label with a ranked B-side. Keep a fixed duration column
    // even for very long project names.
    c.fillStyle = accent;
    c.fillRect(25, 62, 490, 138);
    for (let i = 0; i < 4; i++) {
      c.fillStyle = [pink, orange, violet, blue][i];
      c.fillRect(25, 85 + i * 23, 490, 23);
    }
    c.fillStyle = ink;
    c.beginPath();
    c.roundRect(124, 80, 292, 102, 51);
    c.fill();
    c.fillStyle = paper;
    c.fillRect(194, 118, 152, 26);
    for (const x of [180, 360]) {
      disc(c, x, 131, 43, ink);
      disc(c, x, 131, 31, paper);
      disc(c, x, 131, 18, ink);
      for (let i = 0; i < 6; i++) {
        disc(c, x + Math.cos(i * tau / 6) * 18, 131 + Math.sin(i * tau / 6) * 18, 5, paper);
      }
    }
    label(card.title, 24, 262, 49, 490, 'left');
    label(card.lines[0].toUpperCase(), 26, 297, 16, 300, 'left', true);
    label(card.value + ' total', 514, 297, 16, 180, 'right', true);
    card.stats?.forEach(([name, time], i, tracks) => {
      const spacing = Math.min(93, 305 / tracks.length);
      const y = 349 + (spacing - 61) / 2 + i * spacing;
      label('0' + (i + 1), 26, y, 19, 34, 'left', true);
      label(name, 74, y, 28, 298, 'left');
      label(time, 514, y, 22, 126, 'right', true);
      c.fillStyle = [lime, pink, blue, orange, '#b8afff'][i];
      c.fillRect(74, y + 11, 440 * (card.bars?.[i] ?? 0), 4);
    });
    label(scope, 270, 653, 16, 480, 'center', true);
    c.restore();
    return;
  }
  const finale = card.kind === 'finale';
  label(card.title, 270, finale ? 357 : 429, 27, 495);
  label(card.value, 270, finale ? 431 : 524, finale ? 76 : 105, 492);
  card.lines.forEach((line, i) => {
    const y = (finale ? 471 : 570) + i * 31;
    if (card.kind === 'duet') {
      disc(c, 112, y - 7, 8, i === 0 ? orange : blue);
      label(line, 134, y, 21, 360, 'left', true);
    } else label(line, 270, y, 21, 488, 'center', true);
  });
  if (finale) card.stats?.forEach(([name, value], i) => {
    const x = 35 + (i % 2) * 251, y = 510 + Math.floor(i / 2) * 66;
    label(name.toUpperCase(), x, y, 14, 215, 'left', true);
    label(value, x, y + 34, 34, 215, 'left');
  });
  label(scope, 270, 653, 16, 480, 'center', true);
  c.restore();
}
