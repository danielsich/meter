/**
 * Orthographic renderer for a ring of extruded sectors. The camera looks
 * along -z. Painting the two semicircles from back to front keeps adjacent
 * faces in depth order without a GPU, textures or a continuous render loop.
 */
type Point = [number, number];
type Color = [number, number, number];
const spectrum: Color[] = [
  [255, 75, 38],
  [255, 148, 18],
  [255, 206, 35],
  [191, 220, 48],
  [48, 188, 135],
  [9, 179, 193],
  [19, 140, 251],
  [55, 74, 248],
  [118, 66, 236],
  [195, 79, 212],
  [249, 57, 123],
  [255, 75, 38],
];

function tint(rgb: Color, amount = 0) {
  return (
    'rgb(' +
    rgb.map((c) => Math.round(c * (1 - Math.abs(amount)) + Math.max(0, amount) * 255)).join(',') +
    ')'
  );
}

function colorAt(i: number, n: number): Color {
  const pos = (i / n) * (spectrum.length - 1);
  const a = Math.floor(pos);
  return spectrum[a].map((v, j) => v + (spectrum[a + 1][j] - v) * (pos - a)) as Color;
}

export function ringColor(i: number, n: number) {
  return tint(colorAt(i, n), -0.08);
}

const tau = Math.PI * 2;
const width = 810,
  height = 600;
const inner = 168,
  outer = 339;
const elevation = 0.536;
const vertical = Math.sqrt(1 - elevation ** 2);
const project = (r: number, a: number, h: number): Point => [
  width / 2 + r * Math.cos(a),
  362 + r * Math.sin(a) * elevation - h * vertical,
];

export function renderRing(canvas: HTMLCanvasElement, values: number[], inspect: (i: number) => void) {
  const pen = canvas.getContext('2d');
  if (!pen) return () => {};
  const n = values.length;
  const peak = Math.max(1, ...values);
  const sector = tau / n;
  const half = sector / 2 - Math.min(0.008, sector * 0.045);
  const subdivisions = Math.ceil(128 / n);
  const arc = (r: number, a: number, h: number) =>
    Array.from({ length: subdivisions + 1 }, (_, j) =>
      project(r, a - half + (half * 2 * j) / subdivisions, h),
    );
  const faces: { i: number; path: Path2D }[] = [];
  const rotation = -2.95;
  let spin = rotation;
  let active = -1;
  let pending = 0;
  const fill = (points: Point[], paint: string | CanvasGradient, i: number, edge: string) => {
    const path = new Path2D();
    for (const point of points) path.lineTo(...point);
    path.closePath();
    pen.fillStyle = paint;
    pen.fill(path);
    pen.lineWidth = 1.15;
    pen.strokeStyle = edge;
    pen.stroke(path);
    faces.push({ path, i });
  };
  const gradient = (p: Point, q: Point, stops: [number, number][], color: Color) => {
    const grad = pen.createLinearGradient(...p, ...q);
    for (const [pos, value] of stops) grad.addColorStop(pos, tint(color, value));
    return grad;
  };
  // Diffuse and contact shadows on the studio floor, cached across rotations.
  const floor = document.createElement('canvas');
  floor.width = canvas.width;
  floor.height = canvas.height;
  const light = floor.getContext('2d')!;
  light.scale(canvas.width / width, canvas.height / height);
  light.translate(width / 2, 362);
  light.scale(1, elevation);
  for (const [x, y, radius, alpha] of [
    [8, 24, 395, 0.14],
    [0, 7, 370, 0.23],
    [0, 2, 347, 0.3],
  ]) {
    const shade = light.createRadialGradient(x, y, 80, x, y, radius);
    const color = (a: number) => 'rgba(42,34,32,' + a + ')';
    shade.addColorStop(0, color(0));
    shade.addColorStop(0.38, color(alpha * 0.8));
    shade.addColorStop(0.78, color(alpha));
    shade.addColorStop(1, color(0));
    light.fillStyle = shade;
    light.fillRect(-430, -430, 860, 860);
  }
  function draw() {
    pending = 0;
    faces.length = 0;
    pen!.resetTransform();
    pen!.clearRect(0, 0, canvas.width, canvas.height);
    pen!.drawImage(floor, 0, 0);
    pen!.scale(canvas.width / width, canvas.height / height);
    const sectors = values
      .map((value, i) => {
        const a = spin + i * sector;
        return { i, a, value, depth: Math.sin(a) };
      })
      .sort((a, b) => a.depth - b.depth);
    for (const { i, a, value } of sectors) {
      const picked = i === active;
      const lift = picked ? 18 : 0;
      const h = lift + 24 + (165 * value) / peak;
      const color: Color = value ? colorAt(i, n) : [214, 215, 210];
      const edge = picked ? '#151517' : '#ffffff66';
      const x = Math.cos(a);
      const side = x > 0 ? 1 : -1;
      const angle = a + half * side;
      // Light comes from high left. The lower portion receives bounced
      // light and the grooves between adjacent slabs collect occlusion.
      const neighbor = values[(i + side + n) % n] / peak;
      const occlusion = 0.19 * Math.min(1, (24 + 165 * neighbor) / h);
      const dim = 0.25 + 0.115 * x + occlusion;
      const sideColor = gradient(
        project(outer, angle, h),
        project(outer, angle, lift),
        [
          [0, -dim * 0.35],
          [0.1, -dim * 0.6],
          [0.56, -dim],
          [0.95, -dim - 0.1],
          [1, -0.12],
        ],
        color,
      );
      fill(
        [
          project(inner, angle, lift),
          project(outer, angle, lift),
          project(outer, angle, h),
          project(inner, angle, h),
        ],
        sideColor,
        i,
        '#11092d38',
      );
      for (const r of [inner, outer]) {
        const back = r === inner;
        const top = arc(r, a, h),
          base = arc(r, a, lift);
        for (let j = 0; j < subdivisions; ++j) {
          const mid = a - half + (half * 2 * (j + 0.5)) / subdivisions;
          if (Math.sin(mid) < 0 !== back) continue;
          const normal = Math.cos(mid) * (back ? -1 : 1);
          const light =
            -0.15 - 0.17 * normal + 0.23 * Math.exp(-65 * (normal + 0.52) ** 2) - (back ? 0.16 : 0);
          const face = gradient(
            top[j],
            base[j],
            [
              [0, light + 0.16],
              [0.09, light + 0.055],
              [0.5, light],
              [0.97, light - 0.18],
              [1, light - 0.02],
            ],
            color,
          );
          fill(
            [top[j], top[j + 1], base[j + 1], base[j]],
            face,
            i,
            subdivisions <= 3 ? '#ffffff27' : tint(color, light),
          );
        }
      }
      const topFace = gradient(
        project(inner, a, h),
        project(outer, a, h),
        [
          [0, 0.09],
          [0.43, 0.22],
          [0.97, 0.145],
          [1, 0.36],
        ],
        color,
      );
      fill([...arc(inner, a, h), ...arc(outer, a, h).reverse()], topFace, i, edge);
      if (picked) {
        const [cx, cy] = project((outer + inner) / 2, a, h);
        pen!.beginPath();
        pen!.ellipse(cx, cy, Math.min(7, half * 160), Math.min(5, half * 100), 0, 0, tau);
        pen!.fillStyle = '#141415';
        pen!.fill();
      }
    }
  }
  draw();
  const refresh = () => {
    if (!pending) pending = requestAnimationFrame(draw);
  };
  let drag: { x: number; spin: number } | null = null;
  function hit(event: PointerEvent) {
    const rect = canvas.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((event.clientY - rect.top) / rect.height) * canvas.height;
    for (let i = faces.length - 1; i >= 0; --i) {
      if (pen!.isPointInPath(faces[i].path, x, y)) return inspect(faces[i].i);
    }
  }
  canvas.onpointerdown = (e) => {
    if (e.button || !e.isPrimary) return;
    canvas.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, spin };
    hit(e);
  };
  canvas.onpointermove = (e) => {
    if (drag && e.isPrimary) {
      spin = drag.spin + ((drag.x - e.clientX) * tau) / canvas.clientWidth;
      refresh();
    } else if (e.pointerType === 'mouse') hit(e);
  };
  canvas.onlostpointercapture = () => {
    drag = null;
  };
  canvas.onkeydown = (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      spin += (e.key === 'ArrowLeft' ? 1 : -1) * Math.min(0.35, Math.max(sector, 0.12));
    } else if (e.key === 'Escape' || e.key === 'Home') spin = rotation;
    else return;
    refresh();
  };
  return (i: number) => {
    if (i === active) return;
    active = i;
    refresh();
  };
}
