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
  prompts: [orange, ink, paper],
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
    case 'prompts':
      for (let i = 0; i < 4; i++) {
        c.save();
        c.translate(i % 2 ? 80 : -80, i * 72 - 110 + 8 * Math.sin(phase + i));
        c.rotate(i % 2 ? .14 : -.14);
        c.fillStyle = [lime, pink, ink, paper][i];
        c.beginPath();
        c.roundRect(-144, -54, 288, 108, 54);
        c.moveTo(-92, 38);
        c.lineTo(-110, 75);
        c.lineTo(-40, 45);
        c.fill();
        for (let j = -1; j <= 1; j++) {
          disc(c, j * 45, 6 * Math.sin(phase * 3 + j), 13, i === 2 ? lime : ink);
        }
        c.restore();
      }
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
  const finale = card.kind === 'finale';
  label(card.title, 270, finale ? 357 : 429, 27, 495);
  label(card.value, 270, finale ? 431 : 524, finale ? 76 : 105, 492);
  card.lines.forEach((line, i) => label(line, 270, (finale ? 471 : 570) + i * 31, 21, 488, 'center', true));
  card.stats?.forEach(([name, value], i) => {
    const x = 35 + (i % 2) * 251, y = 510 + Math.floor(i / 2) * 66;
    label(name.toUpperCase(), x, y, 14, 215, 'left', true);
    label(value, x, y + 34, 34, 215, 'left');
  });
  label(scope, 270, 653, 16, 480, 'center', true);
  c.restore();
}
