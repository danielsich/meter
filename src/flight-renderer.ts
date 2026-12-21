import { basis, lens, type City, type Pilot } from './flight';
import vertex from './flight.vert?raw';
import fragment from './flight.frag?raw';

/** A single static mesh. The sky and ground are projected by the first triangle. */
function mesh(city: City) {
  const values: number[] = [];
  for (const [x, y] of [[-1,-1], [3,-1], [-1,3]]) values.push(x,y,0,0,0,0,0,0,-1);
  for (const b of city.blocks) {
    const { x, z, half: r, height } = b;
    const corners = [[x-r,z-r], [x+r,z-r], [x+r,z+r], [x-r,z+r]];
    const quad = [[0,0],[1,0],[0,1],[0,1],[1,0],[1,1]];
    for (let side = 0; side < 5; side++) {
      for (const [u,v] of quad) {
        const roof = side === 4;
        const [px,pz] = roof ? [x-r+u*2*r, z-r+v*2*r] : corners[(side+u)%4];
        values.push(px, roof ? height : v*height, pz, u, v, b.levels, b.share, !b.levels ? 3 : roof ? 2 : side%2, b.index);
      }
    }
    if (!b.levels) {
      // Three small, faceted evergreens alongside the pool.
      for (const offset of [-.21,0,.21]) {
        for (let side = 0; side < 4; side++) {
          for (const corner of [side,(side+1)%4,-1]) {
            const [dx,dz] = corner < 0 ? [0,0] : [[-1,-1],[-1,1],[1,1],[1,-1]][corner];
            values.push(x+.21+dx*.084, height+(corner<0 ? .19 : 0), z+offset+dz*.084,
              0,0,0,b.share,4+side%2,b.index);
          }
        }
      }
    }
  }
  return new Float32Array(values);
}

export function renderer(canvas: HTMLCanvasElement, city: City) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: true });
  if (!gl) return;
  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error(gl.getProgramInfoLog(program));
    gl.deleteProgram(program);
    return;
  }
  gl.useProgram(program);
  const buffer = gl.createBuffer();
  const vertices = mesh(city);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
  for (const [loc, size, offset] of [[0,3,0], [1,2,3], [2,4,5]]) {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 36, offset*4);
  }
  gl.enable(gl.DEPTH_TEST);
  const uniforms = ['eye','forward','rightAxis','upAxis','lens','aspect','picked']
    .map(name => gl.getUniformLocation(program, name));
  const [eye, forward, right, up, focal, aspect, picked] = uniforms;
  gl.uniform1f(focal, lens);
  return {
    draw(p: Pilot, selected: number) {
      const ratio = Math.min(1.75, window.devicePixelRatio || 1, 2000 / Math.max(canvas.clientWidth, canvas.clientHeight));
      const w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio);
      if (!w || !h) return;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        gl.viewport(0,0,w,h);
      }
      const axes = basis(p);
      gl.uniform3f(eye, p.x, p.y, p.z);
      gl.uniform3fv(forward, axes.forward);
      gl.uniform3fv(right, axes.right);
      gl.uniform3fv(up, axes.up);
      gl.uniform1f(aspect,w/h);
      gl.uniform1f(picked, selected);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, vertices.length / 9);
    },
    dispose() {
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
