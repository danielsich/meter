import { drawLabel } from './cassette-art.ts';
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
  tools: ['#111529', paper, lime],
  signature: [violet, paper, orange],
  credits: ['#332577', paper, blue],
  gold: ['#481e42', paper, '#ffdc6b'],
  medley: [ink, paper, lime],
  stage: ['#102e38', paper, blue],
  response: [violet, paper, lime],
  hands: ['#142c36', paper, lime],
  edits: [ink, paper, lime],
  context: ['#122d36', paper, blue],
  latency: [blue, ink, violet],
  agents: [violet, paper, lime],
  retries: ['#481e42', paper, orange],
  overdub: ['#241661', paper, pink],
  lineup: [ink, paper, lime],
  debut: ['#113d40', paper, lime],
  remastered: ['#17205a', paper, blue],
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
  function typeLine(text: string, x: number, y: number, width: number, color: string,
    align: CanvasTextAlign = 'left') {
    c.fillStyle = color;
    c.font = '700 23px "Space Grotesk"';
    c.textAlign = align;
    let value = text.slice(0, 80);
    while (value.length > 1 && c.measureText(value).width > width * 1.36) value = value.slice(0, -1);
    c.fillText(value + (value.length < text.length ? '…' : ''), x, y, width);
  }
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
    case 'tools': {
      // The faders mark call share. Only the signal lights pulse.
      const colors = [lime, blue, pink, '#ffb765'];
      c.fillStyle = '#303155';
      c.beginPath();
      c.roundRect(-242, -153, 484, 306, 20);
      c.fill();
      c.textAlign = 'center';
      card.stats?.forEach(([name, share], i) => {
        const x = (i - (bars.length - 1) / 2) * 116;
        const level = Math.min(1, bars[i]);
        c.fillStyle = paper;
        c.font = '700 17px "Space Grotesk"';
        c.fillText(name.length > 14 ? name.slice(0, 12) + '…' : name, x, -115, 106);
        c.fillStyle = ink;
        c.fillRect(x - 15, -90, 8, 180);
        for (let j = 0; j < 19; j++) {
          const y = 90 - j * 10;
          c.fillStyle = '#9697b2';
          c.fillRect(x - 39, y, j % 3 ? 9 : 15, 2);
          c.fillStyle = j <= level * 18 + Math.sin(phase * 3 + i) ? colors[i] : ink;
          c.fillRect(x + 19, y, 15, 6);
        }
        const y = 90 - level * 180;
        c.fillStyle = colors[i];
        c.fillRect(x - 32, y - 11, 42, 22);
        c.fillStyle = ink;
        c.fillRect(x - 32, y - 2, 42, 4);
        c.fillStyle = colors[i];
        c.font = '700 21px "JetBrains Mono"';
        c.fillText(share, x, 134, 98);
      });
      break;
    }
    case 'signature': {
      // A torn concert ticket stamped with the skill's first and last dates.
      c.rotate(-.11 + pulse * .045);
      c.fillStyle = ink;
      c.fillRect(-216, -100, 454, 235);
      c.fillStyle = paper;
      c.fillRect(-227, -112, 454, 224);
      for (const x of [-227, 227]) for (let i = -4; i <= 4; i++) disc(c, x, i * 25, 7, violet);
      c.fillStyle = ink;
      c.textAlign = 'left';
      c.font = '700 33px "Space Grotesk"';
      c.fillText('SKILL PASS', -197, -60);
      c.font = '600 14px "JetBrains Mono"';
      c.fillText('UTC', 46, -62);
      c.fillRect(-197, -44, 272, 3);
      card.stats?.forEach(([name, date], i) => {
        c.font = '600 15px "JetBrains Mono"';
        c.fillText(name, -197, 8 + i * 49);
        c.font = '700 23px "JetBrains Mono"';
        c.fillText(date, -75, 9 + i * 49);
      });
      for (let y = -112; y < 112; y += 14) c.fillRect(97, y, 2, 8);
      c.fillStyle = orange;
      spark(c, 159, -36, 45, 12);
      c.fillStyle = ink;
      spark(c, 159, -36, 25);
      for (let j = 0; j < 20; j++) c.fillRect(120 + j * 4, 33, j % 3 ? 3 : 1, 49);
      break;
    }
    case 'credits': {
      // The outer groove divides the record by initiator. The label spins independently.
      const colors = [lime, pink, blue];
      disc(c, -91, 0, 150, ink);
      for (let r = 65; r < 130; r += 7) {
        c.beginPath();
        c.arc(-91, 0, r, 0, tau);
        c.strokeStyle = '#3a3554';
        c.lineWidth = 2;
        c.stroke();
      }
      let angle = -tau / 4;
      c.textAlign = 'left';
      card.stats?.forEach(([name, value], i) => {
        const end = angle + bars[i] * tau;
        c.strokeStyle = colors[i];
        c.lineWidth = 15;
        c.beginPath();
        c.arc(-91, 0, 136, angle, end);
        c.stroke();
        angle = end;
        const y = (i - (bars.length - 1) / 2) * 90;
        disc(c, 82, y - 19, 6, colors[i]);
        c.fillStyle = paper;
        c.font = '600 18px "Space Grotesk"';
        c.fillText(name, 99, y - 12, 144);
        c.fillStyle = colors[i];
        c.font = '700 34px "JetBrains Mono"';
        c.fillText(value, 98, y + 28, 140);
      });
      c.translate(-91, 0);
      c.rotate(phase * 1.4);
      disc(c, 0, 0, 58, paper);
      c.fillStyle = violet;
      spark(c, 0, 0, 51, 6);
      disc(c, 0, 0, 9, ink);
      break;
    }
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
    case 'gold': {
      c.rotate(phase * .56);
      const foil = c.createLinearGradient(-115, -80, 115, 80);
      ['#b26212', '#ffd14f', '#fff8c0', '#eea529', '#ffed91', '#d08017'].forEach((color, i) =>
        foil.addColorStop(i / 5, color));
      c.fillStyle = foil;
      c.beginPath();
      c.arc(0, 0, 147, 0, tau);
      c.fill();
      c.strokeStyle = '#71281466';
      for (let r = 62; r < 147; r += 5) {
        c.beginPath();
        c.arc(0, 0, r, 0, tau);
        c.stroke();
      }
      disc(c, 0, 0, 56, ink);
      c.fillStyle = accent;
      spark(c, 0, 0, 44, 8);
      disc(c, 0, 0, 10, ink);
      c.fillStyle = paper;
      spark(c, 90, -110, 30 + pulse * 10);
      spark(c, -125, 19, 17 - pulse * 8);
      break;
    }
    case 'medley': {
      const colors = [lime, pink, blue, orange, '#b8afff'];
      c.save();
      c.translate(0, -103);
      c.rotate(-.08);
      c.transform(1, 0, -.34, 1, 0, 0);
      const width = 560 / bars.length;
      bars.forEach((id, i) => {
        c.fillStyle = colors[id % colors.length];
        c.fillRect(-280 + width * i, -38, width * .98, 76);
      });
      c.fillStyle = ink;
      for (let i = -300; i < 300; i += 21) {
        for (const y of [-31, 24]) c.fillRect(i + phase * 14 % 21, y, 11, 7);
      }
      c.restore();
      card.stats?.forEach(([name, time], i, rows) => {
        const y = 55 + (i - (rows.length - 1) / 2) * 41;
        disc(c, -201, y - 8, 10, colors[i]);
        typeLine(name, -178, y, 280, paper);
        typeLine(time, 214, y, 95, colors[i], 'right');
      });
      break;
    }
    case 'stage':
      card.stats?.forEach(([name, share], i) => {
        const y = i * 147 - 92;
        typeLine(name, -220, y, 236, paper);
        typeLine(share, 220, y, 188, i ? blue : orange, 'right');
        for (let j = 0; j < 50; j++) {
          const h = 26 + 24 * Math.abs(Math.sin(j * .17 + phase + i));
          c.fillStyle = j < 50 * bars[i] ? orange : blue;
          c.fillRect(-220 + j * 8.85, y + 46 - h / 2, 6, h);
        }
      });
      break;
    case 'edits': {
      c.rotate(-.16);
      for (let i=0;i<13;i++) {
        const up=i<Math.round(bars[0]*13), y=(i-6)*22;
        c.fillStyle=up?lime:pink;
        c.fillRect(-182,y-3,16,6);
        if(up)c.fillRect(-177,y-8,6,16);
        c.fillRect(-145,y-5,174+130*Math.sin(i*2.7+phase*.6),10);
      }
      break;
    }
    case 'context': {
      for(let i=12;i>0;i--){
        const r=i*12;
        c.strokeStyle=i<=bars[0]*12?lime:blue;
        c.lineWidth=7;
        c.beginPath();c.arc(0,0,r,phase*.4+i*.3,phase*.4+i*.3+tau*.87);c.stroke();
      }
      break;
    }
    case 'latency': {
      const ratio=bars[0]/Math.max(...bars,.01);
      for(let i=0;i<57;i++){
        const h=12+108*Math.abs(Math.sin(.3*i+phase))*Math.sin(i*Math.PI/56);
        c.fillStyle=i/56<ratio?violet:ink;
        c.fillRect(i*8-224,-h,5,h*2);
      }
      c.fillStyle=orange;c.fillRect(ratio*448-224,-146,4,292);
      break;
    }
    case 'agents': {
      const n=Math.max(1,bars.length);
      for(let i=0;i<n;i++){
        const a=tau*i/n+phase*.35;
        const x=172*Math.cos(a),y=108*Math.sin(a);
        c.strokeStyle=paper;c.lineWidth=3;
        c.beginPath();c.moveTo(0,0);c.lineTo(x,y);c.stroke();
        disc(c,x,y,15+35*Math.sqrt(bars[i]??0),i%2?pink:blue);
        disc(c,x,y,8,ink);
      }
      disc(c,0,0,45,lime);disc(c,0,0,18,ink);
      break;
    }
    case 'retries': {
      c.rotate(phase*.4);
      for (let i=0;i<3;i++){
        c.rotate(tau/3);
        c.strokeStyle=[lime,pink,blue][i];c.lineWidth=27;
        c.beginPath();c.arc(0,0,109,-1.62,0);c.stroke();
        c.fillStyle=c.strokeStyle;c.beginPath();c.moveTo(74,-3);c.lineTo(144,-3);c.lineTo(109,42);c.fill();
      }
      disc(c,0,0,21+3*pulse,paper);
      break;
    }
    case 'hands': {
      disc(c, -271, 0, 29, lime);
      const n = Math.min(42, bars[0]);
      for (let i=0; i<n; i++) {
        const x = -210 + 490*i/n;
        const h = 18 + 114 * Math.abs(Math.sin(i*.72 + phase)) * Math.sin(Math.PI * (i+1)/(n+1));
        c.fillStyle = i%3 ? blue : pink;
        c.fillRect(x,-h,Math.min(15,328/n),2*h);
      }
      break;
    }
    case 'response': {
      c.rotate(-.18);
      const count = Math.min(20, Math.max(1, Math.round(bars[0])));
      for (let i = 0; i < count; i++) {
        const t = (i + 1) / count;
        c.strokeStyle = [lime, blue, pink][i % 3];
        c.lineWidth = Math.min(34, 214 / count);
        c.beginPath();
        c.arc(-160, 0, 80 + 267 * t + 6 * pulse, -.45, .45);
        c.stroke();
      }
      disc(c, -160, 0, 43 + pulse * 7, paper);
      disc(c, -160, 0, 14, ink);
      break;
    }
    case 'overdub':
      for (let i = 0; i < 2; i++) {
        c.strokeStyle = i ? pink : blue;
        c.lineWidth = 6;
        for (let j = -5; j <= 5; j++) {
          c.beginPath();
          for (let x = -275; x <= 275; x += 2) {
            const wave = Math.sin(x / 88 + phase + i * Math.PI);
            c.lineTo(x, 90 * wave + j * 9 * (1 - bars[0] * .6 * wave));
          }
          c.stroke();
        }
      }
      break;
    case 'lineup':
      for (let i = 0; i < 2; i++) {
        const color = i ? lime : pink;
        const y1 = 81 - 162 * bars[i * 2], y2 = 81 - 162 * bars[i * 2 + 1];
        c.lineWidth = 10;
        c.strokeStyle = color;
        c.beginPath();
        c.moveTo(-202, y1);
        c.bezierCurveTo(0, y1, 0, y2, 202, y2);
        c.stroke();
        for (const [x, y] of [[-202, y1], [202, y2]]) {
          disc(c, x, y, 13 + pulse * 2, color);
          disc(c, x, y, 6, ink);
        }
        const [name, total] = card.stats![i];
        const y = i ? 143 : -121;
        typeLine(name, -216, y, 286, color);
        typeLine(total, 216, y, 127, color, 'right');
      }
      break;
    case 'debut':
      card.stats?.forEach(([name, date], i, rows) => {
        c.save();
        c.translate(0, (i - (rows.length - 1) / 2) * 68);
        c.rotate((i % 2 ? 1 : -1) * (.04 + .015 * pulse));
        c.fillStyle = [lime, pink, blue, paper][i];
        c.fillRect(-220, -32, 440, 64);
        c.fillStyle = ink;
        spark(c, -185, 0, 20, 10);
        typeLine(name, -150, 8, 238, ink);
        typeLine(date, 202, 8, 100, ink, 'right');
        c.restore();
      });
      break;
    case 'remastered':
      card.stats?.forEach(([time, prompts], i) => {
        const y = i * 164 - 108, color = i ? lime : blue;
        typeLine((i ? 'Now   ' : 'Then  ') + time, -220, y, 230, color);
        typeLine(prompts, 220, y, 200, paper, 'right');
        bars.slice(i * 30, (i + 1) * 30).forEach((level, j) => {
          const height = 4 + 86 * level;
          c.fillStyle = color;
          c.fillRect(-220 + j * 14.8, y + 64 - height / 2, 10, height);
        });
      });
      break;
    case 'finale':
      c.translate(0, -30);
      c.rotate(-.095);
      c.scale(.31, .31);
      c.translate(-600, -375);
      c.fillStyle = ink;
      c.beginPath();
      c.roundRect(-5, 0, 1210, 779, 43);
      c.fill();
      drawLabel(c, card.stats![0][1], bars.length ? 'YOUR MIX' : 'SIDE A', card.bars);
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
  const customCover = card.kind === 'finale' && card.bars;
  label(customCover ? 'MON–SUN  ×  LOCAL HOURS' : 'ACTIVITY RECAP', 515, 34, 15, 290, 'right', true);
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
