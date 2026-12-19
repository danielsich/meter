// Shared front plate for the flat preview, the 3D texture and the recap cover.
export function drawLabel(pen: CanvasRenderingContext2D, duration: string, range: string, pattern?: number[]) {
  const box = (x: number, y: number, w: number, h: number, r: number, color: string | CanvasGradient) => {
    pen.fillStyle = color;
    pen.beginPath();
    pen.roundRect(x, y, w, h, r);
    pen.fill();
  };
  const silver = pen.createLinearGradient(0, 0, 1100, 700);
  ['#acb5ca','#f5f8ff','#c6cfdf','#959eb4','#dee6fa'].forEach((color, i) => silver.addColorStop(i / 4, color));
  pen.textAlign = 'left';
  box(0, 0, 1200, 750, 36, silver);
  box(58, 60, 1084, 514, 32, '#687388');
  box(62, 64, 1076, 506, 29, '#edf1f8');
  pen.save();
  pen.clip();
  box(62, 210, 1076, 360, 0, '#294de4');
  if (pattern) {
    // Seven stacked ribbons, Monday to Sunday. The hourly peaks of each
    // weekday displace its edge and the busiest hour selects the palette.
    const seed = pattern.indexOf(Math.max(...pattern)) % 24;
    for (let day = 0; day < 7; day++) {
      pen.fillStyle = `hsl(${(seed * 15 + day * 26) % 360} 92% ${day % 2 ? 72 : 54}%)`;
      pen.beginPath();
      pen.moveTo(60, 570);
      const sample = (i: number) => pattern[day * 24 + i % 24];
      for (let x = 0; x <= 1080; x += 3) {
        const hour = x / 45, h = Math.floor(hour);
        const amplitude = sample(h) + (sample(h + 1) - sample(h)) * (.5 - .5 * Math.cos(Math.PI * (hour - h)));
        pen.lineTo(60 + x, 248 + day * 50 - 36 * amplitude + 16 * Math.sin(hour * .8 + day * .6));
      }
      pen.lineTo(1140, 570);
      pen.fill();
    }
  } else for (let i = 0; i < 17; i++) {
    pen.fillStyle = ['#142e97', '#4273ff', '#8ebcff'][i % 3];
    pen.beginPath();
    pen.moveTo(20 + i * 87, 210);
    pen.lineTo(66 + i * 87, 210);
    pen.lineTo(-140 + i * 87, 570);
    pen.lineTo(-186 + i * 87, 570);
    pen.fill();
  }
  pen.restore();
  box(104, 96, 84, 84, 12, '#11192b');
  pen.fillStyle = 'white';
  pen.font = 'bold 62px Arial';
  pen.fillText('A', 124, 160);
  pen.fillStyle = '#11192b';
  pen.font = 'bold 72px "Space Grotesk", Arial';
  pen.fillText('meter', 218, 159);
  pen.font = 'bold 34px monospace';
  pen.textAlign = 'right';
  pen.fillText(range + '  /  ' + duration, 1087, 152, 540);
  pen.textAlign = 'left';
  box(195, 234, 810, 268, 134, '#a7b6dc');
  box(200, 239, 800, 259, 130, '#111623');
  box(466, 308, 268, 120, 11, '#495168');
  box(475, 317, 250, 102, 6, silver);
  if (pattern) {
    for (let hour = 0; hour < 24; hour++) {
      const height = 4 + 84 * Math.max(...Array.from({ length: 7 }, (_, day) => pattern[day * 24 + hour]));
      box(482 + hour * 10, 368 - height / 2, 7, height, 3, '#19223f');
    }
  }
  for (let i = 0; i <= 20; i++) box(500 + i * 10, 438, 3, i % 5 ? 10 : 21, 0, '#dbe2ef');
  for (const x of [335, 865]) {
    box(x - 109, 259, 218, 218, 109, '#050713');
    box(x - 83, 285, 166, 166, 83, silver);
    box(x - 56, 312, 112, 112, 56, '#101524');
  }
  for (const x of [39, 1161]) for (const y of [38, 710]) {
    box(x - 22, y - 22, 44, 44, 22, '#535e76');
    box(x - 17, y - 17, 34, 34, 17, silver);
    box(x - 12, y - 3, 24, 6, 1, '#444a58');
    box(x - 3, y - 12, 6, 24, 1, '#444a58');
  }
  pen.fillStyle = '#79859c';
  pen.beginPath();
  pen.moveTo(138, 750);
  pen.lineTo(186, 606);
  pen.lineTo(1014, 606);
  pen.lineTo(1062, 750);
  pen.fill();
  pen.save();
  pen.clip();
  box(140, 612, 920, 138, 0, silver);
  pen.restore();
  for (let i = 0; i < 14; i++) {
    for (const x of [18, 1040]) box(x, 594 + i * 6, 142, 2, 1, '#8994a9');
  }
  for (const x of [260, 940, 390, 810]) box(x - 29, 650, 58, 58, 29, '#182037');
}
