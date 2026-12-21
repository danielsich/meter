import { stories, type Buildings } from './skyline-data';
import type { Camera, Point } from './skyline-camera';

type Hit = { x: number; y: number; index: number; path: Path2D };

const amber = ['#ff9b38','#ffc170','#ffe2ab','#fff6da'];
const ice = ['#33a2e8','#5bcaff','#adf6ff','#ebffff'];

function random(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function projection(w: number, h: number, buildings: Buildings, camera: Camera) {
  const small = w < 580;
  const { angle, zoom, tilt } = camera;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const defaultPitch = small ? .37 : .31;
  const elevation = Math.asin(defaultPitch) + tilt;
  const pitch = Math.sin(elevation);
  const depth = (x: number, z: number) => x * sin + z * cos;
  const lateral = (x: number, z: number) => x * cos - z * sin;
  const sorted = buildings.map(b => ({ ...b, d: depth(b.x, b.z) })).sort((a,b) => a.d - b.d);
  const extent = Math.max(2.5, ...sorted.map(b => Math.abs(lateral(b.x, b.z)) + .65));
  const front = Math.max(1.7, sorted.at(-1)!.d + .9);
  // Establish the building proportions once at the default elevation. Tilting
  // projects ground depth by sine and vertical height by cosine.
  const unit = Math.min(w * .45 / extent, h * .33 / (front * defaultPitch), small ? 48 : 72);
  const ground = unit * defaultPitch;
  const available = h - 56 - front * ground;
  const towerHeight = Math.min(h * .5, unit * 8,
    ...sorted.map(b => (available + b.d * ground) / b.fraction));
  const vertical = towerHeight * Math.cos(elevation) / Math.sqrt(1 - defaultPitch ** 2);
  const highest = Math.max(...sorted.map(b => b.fraction * vertical - b.d * unit * pitch));
  const lowest = front * unit * pitch;
  const fit = Math.min(1, (h - 56) / (highest + lowest));
  const scale = unit * fit * zoom;
  const height = vertical * fit * zoom;
  const centerX = w * (.5 + camera.x);
  const base = h * (.5 + camera.y) + (18 + (highest - lowest) * fit / 2) * zoom;
  const project = (x: number, z: number, y = 0): Point =>
    ({ x: centerX + lateral(x,z) * scale, y: base + depth(x,z) * scale * pitch - y });
  // Preserve a readable strip of windows when a single floor projects to a few pixels.
  const roofHeight = (fraction: number) => stories(fraction) ? Math.max(6, fraction*height) : 1;
  return { sorted, project, unit, scale, roofHeight };
}

/**
 * Orthographic camera. All plots occupy disjoint, axis-aligned footprints,
 * so depth sorting lot centres before drawing their faces gives correct occlusion.
 * Use canvas paths so the same projection can hit-test and run without a GPU.
 */
export function drawCity(canvas: HTMLCanvasElement, buildings: Buildings, camera: Camera, active: number) {
  const ctx = canvas.getContext('2d')!;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = w * ratio;
  canvas.height = h * ratio;
  ctx.scale(ratio, ratio);
  const hits: Hit[] = [];
  if (!buildings.length || !w || h <= 56) return hits;
  const { sorted, project, unit, scale, roofHeight } = projection(w, h, buildings, camera);
  function face(points: Point[], fill?: string | CanvasGradient, stroke?: string, width = 1) {
    const path = new Path2D();
    points.forEach(p => path.lineTo(p.x,p.y));
    if (fill) {
      path.closePath();
      ctx.fillStyle = fill;
      ctx.fill(path);
    }
    if (stroke) {
      ctx.lineWidth = width;
      ctx.strokeStyle = stroke;
      ctx.stroke(path);
    }
    return path;
  }
  function glow(p: Point, radius: number, color: string) {
    if (p.x < -radius || p.x > w + radius || p.y < -radius || p.y > h + radius) return;
    const halo = ctx.createRadialGradient(p.x,p.y,0,p.x,p.y,radius);
    halo.addColorStop(0, color);
    halo.addColorStop(1, color.slice(0,7) + '00');
    ctx.fillStyle = halo;
    ctx.fillRect(p.x-radius,p.y-radius,radius*2,radius*2);
  }

  // The street pattern continues into the fog around the data.
  const traffic = random(1289);
  const reach = 25;
  for (let n = -17; n <= 17; n++) {
    const street = n + .5 + Math.floor((n+1)/3) * .34;
    const avenue = (n-1)%3 === 0;
    for (const invert of [true,false]) {
      const at = (u: number, v = 0) => invert ? project(street+v,u) : project(u,street+v);
      face([at(-reach),at(reach)], undefined, '#549ad042', .75);
      if (!avenue) continue;
      face([at(-reach,.31),at(reach,.31)],undefined,'#71b5e04d', .8);
      face([at(-reach,.16),at(reach,.16)],undefined,'#4e8db321', scale*.15);
      for (let i = 0; i < 95; i++) {
        const d = (traffic()-.5)*30;
        const lane = traffic() > .5 ? .08 : .22;
        const p = at(d,lane);
        const color = lane === .08 ? '#ff8b38' : '#97d5ff';
        glow(p,scale*.26,color+'40');
        face([p,at(d+.04+traffic()*.22,lane)],undefined,color+'c9',1.25);
      }
    }
  }

  // Fade street lights well before the edge of the viewport, keeping
  // buildings and their picking outlines independent from the haze.
  ctx.save();
  ctx.globalCompositeOperation = 'destination-in';
  ctx.translate(w/2,h/2);
  ctx.scale(w/2,h/2);
  const fade = ctx.createRadialGradient(0,0,.42,0,0,1);
  fade.addColorStop(0,'black');
  fade.addColorStop(1,'transparent');
  ctx.fillStyle = fade;
  ctx.fillRect(-1,-1,2,2);
  ctx.restore();

  for (const b of sorted) {
    const pos = project(b.x,b.z);
    const floors = roofHeight(b.fraction);
    const levels = stories(b.fraction);
    if (pos.x < -scale || pos.x > w + scale || pos.y < -scale || pos.y - floors > h + scale) continue;
    const rng = random(311*b.index + 6);
    const chosen = b.index === active;
    // Upper blue floors show Codex's share of the raw measure, even on a log scale.
    const palette = b.codexShare >= .5 ? ice : amber;
    const half = !levels ? .42 : levels === 1 ? .26 : .32 + rng() * .106;
    const diamond = (r: number, y: number) =>
      [[-r,-r],[-r,r],[r,r],[r,-r]].map(([x,z]) => project(b.x+x,b.z+z,y));
    face(diamond(.486,0),'#1c344b','#5782a09e',.7);
    face(diamond(.46,1),'#081224','#000614',1.4);
    glow(pos,scale*.9,palette[0]+'50');

    function block(r: number, low: number, high: number, windows: boolean) {
      const bottom = diamond(r,low), top = diamond(r,high);
      for (let i = 0; i < 4; i++) {
        const next = (i+1)%4;
        const p = top[i], q = top[next];
        if (p.x >= q.x) continue;
        const light = i%2 === 1;
        const tint = ctx.createLinearGradient(0,p.y,0,bottom[i].y);
        tint.addColorStop(0,light ? '#364968' : '#1f304e');
        tint.addColorStop(.24,light ? '#192b43' : '#0a182f');
        tint.addColorStop(1,light ? '#071221' : '#030c19');
        face([p,q,bottom[next],bottom[i]],tint,'#769fbe65',.7);
        const width = q.x-p.x;
        if (windows && width > 1) {
          ctx.save();
          ctx.transform(1,(q.y-p.y)/width,0,1,p.x,p.y);
          const cols = Math.max(levels === 1 ? 3 : 1,Math.round(r*unit*.41));
          const cell = width / cols;
          const spacing = (high-low) / levels;
          const density = .25+rng()*.5;
          for (let floor = 0; floor < levels; floor++) {
            const y = floor*spacing;
            const row = levels === 1 ? 0 : rng();
            const lights = (y + spacing / 2) / (high - low) < b.codexShare ? ice : amber;
            for (let col = 0; col < cols; col++) {
              const lit = row < .72 && (rng() < density || (levels === 1 && col % 2 === 0));
              ctx.fillStyle = lit ? lights[Math.floor(rng()*3.24)] : '#41618647';
              ctx.fillRect((col+.18)*cell,y+spacing*.24,cell*.65,spacing*.52);
            }
          }
          ctx.fillStyle = b.codexShare > 0 ? ice[1] : amber[1];
          ctx.fillRect(.75,0,width-1.5,Math.min(1.4,spacing*.18));
          ctx.restore();
        }
      }
      face(top,'#455c73',chosen ? '#ffffff' : palette[2],chosen ? 1.6 : .85);
      face(diamond(r*.76,high),'#192b41');
    }
    if (levels) {
      block(half,1,floors,true);
    } else {
      // Pocket park. The paved rim retains the assistant color.
      face(diamond(half,1),'#195547',palette[2],1.2);
      face(diamond(.34,1),'#34836b');
      const pond = [[-.27,-.28],[-.27,.28],[.04,.28],[.04,-.28]];
      face(pond.map(([x,z]) => project(b.x+x,b.z+z,1)), '#30b8ca','#92f7ee',.8);
      for (const z of [-.21,0,.21]) {
        const tree = (x:number,d:number,h:number) => project(b.x+.21+x,b.z+z+d,1+scale*h);
        const tip = tree(0,0,.19);
        const base = [[-.085,-.085],[-.085,.085],[.085,.085],[.085,-.085]].map(([x,d]) => tree(x,d,0));
        base.forEach((v,i) => {
          const next = base[(i+1)%4];
          if (v.x < next.x) face([v,next,tip],i%2 ? '#40b487' : '#81e1a3');
        });
      }
    }
    if (b.fraction > .25) block(half*.48,floors,floors+scale*.1,false);
    const roof = project(b.x,b.z,floors);
    glow(roof,scale*(levels > 2 ? .87 : .52),levels ? palette[0]+(chosen?'cc':'52') : '#24ebbf40');
    if (b.fraction > .55 && rng() > .4) {
      const tip = project(b.x,b.z,floors+scale*.62);
      face([roof,tip],undefined,'#90a0ad',1);
      glow(tip,6,'#ff5539');
      ctx.fillStyle = '#ffdbbf';
      ctx.fillRect(tip.x-1,tip.y-1,2,2);
    }
    const outline = new Path2D();
    const top = diamond(half,floors);
    const bottom = diamond(half,1);
    if (!levels) {
      for (const p of top) outline.lineTo(p.x,p.y);
    } else {
      const left = top.findIndex(p => p.x === Math.min(...top.map(c=>c.x)));
      const back = top.findIndex(p => p.y === Math.min(...top.map(c=>c.y)));
      for (const p of [top[left],top[back],top[(left+2)%4],bottom[(left+2)%4],bottom[(back+2)%4],bottom[left]]) outline.lineTo(p.x,p.y);
    }
    outline.closePath();
    if (chosen) {
      ctx.strokeStyle = '#ffffffdf';
      ctx.lineWidth = 1.5;
      ctx.stroke(outline);
    }
    hits.unshift({ ...roof,path:outline,index:b.index });
  }
  return hits;
}
