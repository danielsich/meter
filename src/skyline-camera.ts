/** Pan offsets are fractions of the viewport, so a resize keeps the same framing. */
export const home = { angle: .61, tilt: 0, zoom: 1, x: 0, y: 0 };
export type Camera = typeof home;
export type Point = { x: number; y: number };

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
export const minZoom = .55;
export const maxZoom = 4;
export const minTilt = -.21;
export const maxTilt = 1.02;

export function orbit(camera: Camera, yaw: number, tilt: number): Camera {
  return { ...camera, angle: camera.angle + yaw, tilt: clamp(camera.tilt + tilt, minTilt, maxTilt) };
}

/** Transform around a pointer or pinch midpoint relative to the canvas centre.
 * At fit or below, centre the scene. When magnified, keep the viewport in bounds. */
export function magnify(camera: Camera, factor: number, from: Point, to = from): Camera {
  const zoom = clamp(camera.zoom * factor, minZoom, maxZoom);
  if (zoom <= 1) return { ...camera, zoom, x: 0, y: 0 };
  const limit = (zoom - 1) / 2;
  const offset = (axis: keyof Point) =>
    clamp(to[axis] + (camera[axis] - from[axis]) * zoom / camera.zoom, -limit, limit);
  return { ...camera, zoom, x: offset('x'), y: offset('y') };
}
