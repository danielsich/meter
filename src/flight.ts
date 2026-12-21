import { stories, type Buildings } from './skyline-data.ts';

export type Position = { x: number; y: number; z: number };
export type Pilot = Position & { yaw: number; pitch: number };
export type Block = { x: number; z: number; height: number; levels: number; half: number; share: number; index: number };
export type City = ReturnType<typeof flightCity>;
export const lens = 1.36;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export function flightCity(towers: Buildings) {
  const blocks: Block[] = towers.map(t => {
    const levels = stories(t.fraction);
    return {
      x: t.x, z: t.z, height: levels ? t.fraction * 4.2 : .012, levels,
      half: !levels ? .42 : levels === 1 ? .26 : .32 + .054 * (.5 + .5 * Math.sin(t.index * 45)),
      share: t.codexShare, index: t.index,
    };
  });
  const radius = Math.max(1, ...blocks.map(b => Math.max(Math.abs(b.x), Math.abs(b.z))));
  return { blocks, radius, limit: radius + 5, length: radius + 3.5 };
}

// The street between lots -1 and 0 stays open for the entire length of the map.
export function route(city: City, progress: number): Pilot {
  const t = clamp(progress, 0, 1);
  const z = city.length * (1 - 2 * t);
  const approach = Math.cos(Math.PI * t) ** 2;
  const turn = clamp((t - .55) / .45, 0, 1);
  const yaw = Math.PI * turn * turn * (3 - 2 * turn);
  return {
    x: -.5, y: .32 + (2.3 + .18 * city.radius) * approach, z,
    yaw, pitch: .13 - .34 * approach,
  };
}

export function look(p: Pilot, yaw: number, pitch: number): Pilot {
  return { ...p, yaw: p.yaw + yaw, pitch: clamp(p.pitch + pitch, -1.5, 1.5) };
}

/** Slide along walls, stop on roofs, and subdivide fast steps to prevent tunnelling. */
export function move(city: City, p: Pilot, forward: number, right: number, rise: number): Pilot {
  const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
  const steps = Math.max(1, Math.ceil(Math.hypot(forward, right, rise) / .05));
  const dx = (s * forward + c * right) / steps, dz = (s * right - c * forward) / steps;
  let { x, y, z } = p;
  const blocked = (a: number, b: number, h: number) => city.blocks.some(t =>
    h <= t.height + .05 && Math.abs(a - t.x) < t.half + .045 && Math.abs(b - t.z) < t.half + .045);
  for (let i = 0; i < steps; i++) {
    const nextY = clamp(y + rise / steps, .09, 10);
    if (!blocked(x, z, nextY)) y = nextY;
    const nextX = clamp(x + dx, -city.limit, city.limit);
    if (!blocked(nextX, z, y)) x = nextX;
    const nextZ = clamp(z + dz, -city.limit, city.limit);
    if (!blocked(x, nextZ, y)) z = nextZ;
  }
  return { ...p, x, y, z };
}

export function basis(p: Pilot) {
  const s = Math.sin(p.yaw), c = Math.cos(p.yaw), u = Math.sin(p.pitch), v = Math.cos(p.pitch);
  return { forward: [s * v, u, -c * v], right: [c, 0, s], up: [-s * u, v, c * u] };
}

/** Ray/box intersection in the same camera basis as the vertex shader.
 * x and y are offsets from centre in units of half the viewport height. */
export function pickBlock(city: City, p: Pilot, x: number, y: number) {
  const { forward, right, up } = basis(p);
  const origin = [p.x, p.y, p.z];
  const ray = forward.map((v, i) => lens * v + right[i] * x + up[i] * y);
  let nearest = Infinity, hit: number | undefined;
  for (const b of city.blocks) {
    const min = [b.x - b.half, 0, b.z - b.half], max = [b.x + b.half, b.height, b.z + b.half];
    let near = 0, far = Infinity;
    for (let i = 0; i < 3; i++) {
      if (Math.abs(ray[i]) < 1e-8) {
        if (origin[i] < min[i] || origin[i] > max[i]) far = -1;
        continue;
      }
      const a = (min[i] - origin[i]) / ray[i], end = (max[i] - origin[i]) / ray[i];
      near = Math.max(near, Math.min(a, end));
      far = Math.min(far, Math.max(a, end));
    }
    if (near <= far && near < nearest) {
      nearest = near;
      hit = b.index;
    }
  }
  return hit;
}
