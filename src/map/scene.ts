/**
 * The survey block: a geologist's block diagram of the export, in Three.js.
 * Loaded lazily by main.ts. Everything the scene shows is also in the
 * readout and the field book, so this module only draws.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { cellSummary, columnShares, heightfield, smooth, strata, type Metric, type Survey } from '../survey.ts';
import { layerColors, palette, type LayerKey } from './palette.ts';

export interface Cell {
  day: number;
  row: number;
}

export interface SceneOptions {
  onPick(cell: Cell | null, session: { row: number; index: number } | null): void;
  onHover(cell: Cell | null): void;
  /** Camera azimuth in radians, for the compass. */
  onView?(azimuth: number): void;
}

export interface SceneInput {
  survey: Survey;
  metric: Metric;
  /** Local hour of the busiest prompts, to place the sun. Null: north-west. */
  sunHour: number | null;
  formatValue(v: number): string;
}

const WIDTH = 18;
const HEIGHT = 3.4;
const BASE = -1.5;
const PAD = 0.9;

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const vertex = /* glsl */ `
  attribute float aFrom;
  attribute float aTo;
  uniform float uMix;
  uniform float uRise;
  uniform float uHeight;
  varying vec3 vWorld;
  varying float vH;
  void main() {
    float h = mix(aFrom, aTo, uMix);
    vH = h;
    vec3 p = position;
    p.y = h * uHeight * uRise;
    vec4 world = modelMatrix * vec4(p, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragment = /* glsl */ `
  uniform vec3 uSun;
  uniform vec3 uLow;
  uniform vec3 uHigh;
  uniform vec3 uContour;
  uniform vec3 uWater;
  uniform vec3 uFault;
  uniform vec3 uSurvey;
  uniform vec3 uFog;
  uniform float uLevels;
  uniform float uContourAlpha;
  uniform float uDx;
  uniform float uDz;
  uniform float uDays;
  uniform float uRows;
  uniform vec2 uCursor;
  uniform vec2 uHover;
  uniform float uShowRivers;
  uniform float uShowFaults;
  uniform float uShowContours;
  uniform float uShowTrails;
  uniform sampler2D uData;
  uniform vec3 uTint[16];
  varying vec3 vWorld;
  varying float vH;

  float aaLine(float v, float width) {
    float d = abs(fract(v - 0.5) - 0.5);
    float w = fwidth(v) * width;
    return 1.0 - smoothstep(w * 0.5, w, d);
  }

  vec4 cellData(float day, float row) {
    vec2 uv = vec2((day + 0.5) / uDays, (row + 0.5) / uRows);
    return texture2D(uData, uv);
  }

  float outline(vec2 cell, float day, float row) {
    if (cell.x < 0.0) return 0.0;
    vec2 d = abs(vec2(day - (cell.x + 0.5), row - cell.y));
    vec2 fw = vec2(fwidth(day), fwidth(row)) * 1.6;
    float inside = step(d.x, 0.5) * step(d.y, 0.5);
    float edge = max(step(0.5 - fw.x, d.x), step(0.5 - fw.y, d.y));
    return inside * edge;
  }

  void main() {
    float day = vWorld.x / uDx + uDays * 0.5;
    float row = vWorld.z / uDz + (uRows - 1.0) * 0.5;
    vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
    float light = 0.58 + 0.55 * max(dot(n, uSun), 0.0);

    float r = clamp(floor(row + 0.5), 0.0, uRows - 1.0);
    vec3 tint = uTint[int(r)];
    float crest = smoothstep(0.0, 0.35, vH);
    vec3 color = mix(uLow, uHigh, smoothstep(0.0, 0.9, vH));
    color = mix(color, tint, 0.12 * crest);
    color *= light;

    // Trail: each project's line, dashed in its assistant's colour.
    float fwr = fwidth(row);
    float trail = (1.0 - smoothstep(fwr * 0.5, fwr * 1.3, abs(row - r))) * step(0.45, fract(day * 1.5)) * step(0.0, day) * step(day, uDays);
    color = mix(color, tint * 0.8, uShowTrails * trail * 0.85);

    // Rivers: file edits flow along the valley on the near side of each ridge.
    float ri = clamp(floor(row), 0.0, uRows - 1.0);
    vec2 uvr = vec2(clamp(day, 0.0, uDays) / uDays, (ri + 0.5) / uRows);
    float edits = texture2D(uData, uvr).r;
    float bed = ri + 0.5 + 0.05 * sin(day * 1.3 + ri * 2.3);
    float width = edits * 0.1;
    float wet = (1.0 - smoothstep(width - fwidth(row) , width, abs(row - bed))) * step(0.004, edits);
    float bank = (1.0 - smoothstep(0.0, fwidth(row) * 1.2, abs(abs(row - bed) - width))) * step(0.004, edits);
    color = mix(color, uWater, uShowRivers * max(wet * 0.92, bank * 0.5));

    // Contours: every line is one interval of the metric; every fifth is an index contour.
    float c = aaLine(vH * uLevels, 1.0);
    float index = aaLine(vH * uLevels / 5.0, 2.2);
    float contourA = uShowContours * uContourAlpha * step(0.0001, vH);
    color = mix(color, uContour, contourA * max(c * 0.55, index * 0.9));

    // Fault lines: a dark notch across the crest on days with context
    // compactions. Longer notches mean more compactions that day (up to 4).
    vec4 cd = cellData(floor(day), r);
    float onDay = 1.0 - smoothstep(0.0, fwidth(day) * 1.2, abs(fract(day) - 0.5) - 0.015);
    float reach = 0.06 + 0.16 * cd.g;
    float fault = uShowFaults * step(0.01, cd.g) * onDay * step(abs(row - r), reach) * step(0.0, day) * step(day, uDays) * smoothstep(0.03, 0.1, vH);
    color = mix(color, uFault, fault * 0.9);

    color = mix(color, uSurvey, outline(uHover, day, row) * 0.45);
    color = mix(color, uSurvey, outline(uCursor, day, row));

    float dist = length(vWorld - cameraPosition);
    color = mix(color, uFog, smoothstep(26.0, 60.0, dist) * 0.55);
    gl_FragColor = vec4(color, 1.0);
  }
`;

function canvasTexture(width: number, height: number, draw: (g: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function cloudTexture() {
  return canvasTexture(128, 64, (g) => {
    const puffs = [
      [40, 38, 22],
      [64, 30, 26],
      [88, 38, 20],
      [56, 42, 20],
      [76, 44, 18],
    ];
    for (const [x, y, r] of puffs) {
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, 'rgba(255,255,255,0.95)');
      grad.addColorStop(0.6, 'rgba(255,255,255,0.55)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
  });
}

type Placed = { x: number; z: number; lift: number; scale: number; rot: number };

/** Deterministic jitter so the forest doesn't move between renders. */
function rand(seed: number) {
  const s = Math.sin(seed * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}

export function createScene(host: HTMLElement, options: SceneOptions) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.className = 'map-canvas';
  renderer.domElement.setAttribute('aria-hidden', 'true');
  host.appendChild(renderer.domElement);

  const labels = new CSS2DRenderer();
  labels.domElement.className = 'map-labels';
  labels.domElement.setAttribute('aria-hidden', 'true');
  host.appendChild(labels.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 200);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = !reduceMotion();
  controls.dampingFactor = 0.08;
  controls.minPolarAngle = 0.12;
  controls.maxPolarAngle = 1.38;
  controls.minDistance = 4;
  controls.maxDistance = 60;
  controls.screenSpacePanning = false;

  scene.add(new THREE.HemisphereLight(0xf4f6f1, 0x7d776b, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5);
  scene.add(sun);

  const world = new THREE.Group();
  scene.add(world);

  // The survey pin marks the cell being read: a magenta staff with a head.
  const pin = new THREE.Group();
  const pinMaterial = new THREE.MeshBasicMaterial({ color: palette.survey });
  const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.9, 6), pinMaterial);
  staff.position.y = 0.45;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), pinMaterial);
  head.position.y = 0.92;
  pin.add(staff, head);
  pin.visible = false;
  scene.add(pin);
  let pinCell: Cell | null = null;
  function placePin() {
    pin.visible = !!pinCell && !!survey && pinCell.row < survey.ridges.length && pinCell.day < survey.dates.length;
    if (!pin.visible || !pinCell) return;
    const x = toWorldX(pinCell.day + 0.5);
    const z = toWorldZ(pinCell.row);
    pin.position.set(x, groundY(x, z), z);
  }

  const uniforms = {
    uMix: { value: 1 },
    uRise: { value: 1 },
    uHeight: { value: HEIGHT },
    uSun: { value: new THREE.Vector3(-0.6, 0.7, -0.4).normalize() },
    uLow: { value: new THREE.Color(palette.low) },
    uHigh: { value: new THREE.Color(palette.high) },
    uContour: { value: new THREE.Color(palette.contour) },
    uWater: { value: new THREE.Color(palette.water) },
    uFault: { value: new THREE.Color(palette.fault) },
    uSurvey: { value: new THREE.Color(palette.survey) },
    uFog: { value: new THREE.Color(palette.fog) },
    uLevels: { value: 8 },
    uContourAlpha: { value: 1 },
    uDx: { value: 1 },
    uDz: { value: 1 },
    uDays: { value: 1 },
    uRows: { value: 1 },
    uCursor: { value: new THREE.Vector2(-1, -1) },
    uHover: { value: new THREE.Vector2(-1, -1) },
    uShowRivers: { value: 1 },
    uShowFaults: { value: 1 },
    uShowContours: { value: 1 },
    uShowTrails: { value: 1 },
    uData: { value: null as THREE.DataTexture | null },
    uTint: { value: Array.from({ length: 16 }, () => new THREE.Color(palette.low)) },
  };
  const terrainMaterial = new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms,
  });

  let terrain: THREE.Mesh | null = null;
  let survey: Survey | null = null;
  let input: SceneInput | null = null;
  let dx = 1;
  let dz = 1;
  let grid: { cols: number; rows: number; from: Float32Array; to: Float32Array } | null = null;
  const dynamic: { mesh: THREE.InstancedMesh; items: Placed[]; layer: LayerKey }[] = [];
  const layerGroups = new Map<LayerKey, THREE.Object3D[]>();
  let layers = new Set<LayerKey>();
  let stakes: THREE.InstancedMesh | null = null;
  let stakeIndex: { row: number; index: number }[] = [];
  let groundLabels: { obj: THREE.Object3D; x: number; z: number; above: number }[] = [];
  let dirty = true;
  let anim: { start: number; length: number; kind: 'rise' | 'morph' } | null = null;

  const toWorldX = (day: number) => (day - survey!.dates.length / 2) * dx;
  const toWorldZ = (row: number) => (row - (survey!.ridges.length - 1) / 2) * dz;

  /** Ground height in world units at a world position, following the animation. */
  function groundY(x: number, z: number) {
    if (!grid || !survey) return 0;
    const days = survey.dates.length;
    const rows = survey.ridges.length;
    const gx = ((x / dx + days / 2 + PAD) / (days + 2 * PAD)) * (grid.cols - 1);
    const gz = ((z / dz + (rows - 1) / 2 + PAD) / (rows - 1 + 2 * PAD)) * (grid.rows - 1);
    const i = Math.max(0, Math.min(grid.cols - 2, Math.floor(gx)));
    const j = Math.max(0, Math.min(grid.rows - 2, Math.floor(gz)));
    const fx = Math.min(1, Math.max(0, gx - i));
    const fz = Math.min(1, Math.max(0, gz - j));
    const sample = (a: Float32Array) => {
      const k = j * grid!.cols + i;
      const top = a[k] + (a[k + 1] - a[k]) * fx;
      const bottom = a[k + grid!.cols] + (a[k + grid!.cols + 1] - a[k + grid!.cols]) * fx;
      return top + (bottom - top) * fz;
    };
    const m = uniforms.uMix.value;
    return (sample(grid.from) * (1 - m) + sample(grid.to) * m) * HEIGHT * uniforms.uRise.value;
  }

  function track(layer: LayerKey, object: THREE.Object3D) {
    const list = layerGroups.get(layer) ?? [];
    list.push(object);
    layerGroups.set(layer, list);
    object.visible = layers.has(layer);
    world.add(object);
  }

  function instanced(geometry: THREE.BufferGeometry, color: string, items: Placed[], layer: LayerKey) {
    if (!items.length) return null;
    const material = new THREE.MeshLambertMaterial({ color });
    const mesh = new THREE.InstancedMesh(geometry, material, items.length);
    dynamic.push({ mesh, items, layer });
    track(layer, mesh);
    return mesh;
  }

  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s3 = new THREE.Vector3();
  const p3 = new THREE.Vector3();
  const yAxis = new THREE.Vector3(0, 1, 0);
  function placeInstances() {
    for (const { mesh, items } of dynamic) {
      items.forEach((it, i) => {
        q.setFromAxisAngle(yAxis, it.rot);
        s3.setScalar(it.scale);
        if (mesh === stakes) s3.set(1, it.scale, 1);
        p3.set(it.x, groundY(it.x, it.z) + it.lift * (mesh === stakes ? it.scale : it.scale), it.z);
        m4.compose(p3, q, s3);
        mesh.setMatrixAt(i, m4);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
    for (const f of groundLabels) {
      f.obj.position.y = groundY(f.x, f.z) + f.above;
    }
    placePin();
  }

  function clearWorld() {
    for (const child of [...world.children]) {
      world.remove(child);
      child.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.geometry && mesh.geometry !== terrain?.geometry) mesh.geometry.dispose();
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (mat && mat !== terrainMaterial) (Array.isArray(mat) ? mat : [mat]).forEach((m) => {
          (m as THREE.MeshBasicMaterial).map?.dispose();
          m.dispose();
        });
        if (o instanceof CSS2DObject) o.element.remove();
      });
    }
    terrain?.geometry.dispose();
    terrain = null;
    dynamic.length = 0;
    layerGroups.clear();
    stakes = null;
    stakeIndex = [];
    groundLabels = [];
  }

  function labelObject(text: string, className: string, position: THREE.Vector3, center: [number, number] = [0.5, 0.5], layer: LayerKey = 'labels') {
    const el = document.createElement('div');
    el.className = className;
    el.textContent = text;
    const obj = new CSS2DObject(el);
    obj.position.copy(position);
    obj.center.set(center[0], center[1]);
    track(layer, obj);
    return obj;
  }
  function label(...args: Parameters<typeof labelObject>) {
    return labelObject(...args).element;
  }

  function dataTexture(s: Survey) {
    const days = s.dates.length;
    const rows = s.ridges.length;
    const data = new Uint8Array(days * rows * 4);
    let maxEdits = 0;
    // Rivers are smoothed a little so a busy week reads as one stream.
    const edits = s.ridges.map((r) =>
      smooth(Float32Array.from(r.days, (entries) => entries.reduce((n, d) => n + (d.files ? d.files.lines_added + d.files.lines_deleted : 0), 0)), 0.9),
    );
    for (const e of edits) for (const v of e) maxEdits = Math.max(maxEdits, v);
    s.ridges.forEach((r, row) =>
      r.days.forEach((entries, day) => {
        const k = (row * days + day) * 4;
        const compactions = entries.reduce((n, d) => n + (d.context?.compactions ?? 0), 0);
        data[k] = maxEdits ? Math.round(255 * Math.sqrt(edits[row][day] / maxEdits)) : 0;
        data[k + 1] = Math.min(255, compactions * 64);
        data[k + 3] = 255;
      }),
    );
    const texture = new THREE.DataTexture(data, days, rows, THREE.RGBAFormat);
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
  }

  /** The cut face: one column per day, layered by model (or token kind). */
  function strataTexture(s: Survey) {
    const st = strata(s);
    const days = s.dates.length;
    const w = Math.min(2048, Math.max(256, days * 8));
    const h = 256;
    const colors = st.byModel ? palette.strata : palette.strataKinds;
    const texture = canvasTexture(w, h, (g) => {
      g.fillStyle = palette.bedrock;
      g.fillRect(0, 0, w, h);
      const top = 14;
      // Soil line under the surface.
      g.fillStyle = palette.soil;
      g.fillRect(0, 0, w, top);
      let max = 0;
      for (const c of st.columns) max = Math.max(max, c?.total ?? 0);
      // Thickness of each layer per day: the deposit is as deep as the day's
      // tokens (square root, relative to the busiest day), split by share.
      const room = h - top - 8;
      const thick = st.layers.map((_, i) =>
        smooth(
          Float32Array.from(st.columns, (usage) => {
            const shares = columnShares(usage, st.layers, st.byModel);
            return shares.length ? shares[i] * room * Math.sqrt((usage?.total ?? 0) / (max || 1)) : 0;
          }),
          0.6,
        ),
      );
      const xs = Array.from({ length: days }, (_, d) => ((d + 0.5) / days) * w);
      const base = new Float32Array(days);
      for (let d = 0; d < days; d++) for (const t of thick) base[d] += t[d];
      const below = new Float32Array(days); // thickness of layers already drawn
      thick.forEach((t, i) => {
        g.fillStyle = colors[i % colors.length];
        g.beginPath();
        const lower = (d: number) => top + base[d] - below[d];
        const upper = (d: number) => top + base[d] - below[d] - t[d];
        g.moveTo(0, upper(0));
        for (let d = 0; d < days; d++) g.lineTo(xs[d], upper(d));
        g.lineTo(w, upper(days - 1));
        g.lineTo(w, lower(days - 1));
        for (let d = days - 1; d >= 0; d--) g.lineTo(xs[d], lower(d));
        g.lineTo(0, lower(0));
        g.closePath();
        g.fill();
        for (let d = 0; d < days; d++) below[d] += t[d];
      });
      // Bedding lines for texture.
      g.strokeStyle = 'rgba(40,30,20,0.10)';
      g.lineWidth = 1;
      for (let y = top + 9; y < h; y += 9) {
        g.beginPath();
        g.moveTo(0, y + Math.sin(y) * 1.5);
        g.lineTo(w, y - Math.sin(y * 1.3) * 1.5);
        g.stroke();
      }
    });
    return { texture, st };
  }

  function wallTexture() {
    return canvasTexture(256, 128, (g) => {
      g.fillStyle = palette.bedrock;
      g.fillRect(0, 0, 256, 128);
      g.fillStyle = palette.soil;
      g.fillRect(0, 0, 256, 8);
      g.strokeStyle = 'rgba(40,30,20,0.16)';
      for (let x = -128; x < 256; x += 7) {
        g.beginPath();
        g.moveTo(x, 128);
        g.lineTo(x + 128, 0);
        g.stroke();
      }
    });
  }

  function build(next: SceneInput, animate: boolean) {
    const prevGrid = grid;
    const sameShape =
      survey &&
      prevGrid &&
      survey.dates.length === next.survey.dates.length &&
      survey.ridges.length === next.survey.ridges.length &&
      survey.start === next.survey.start &&
      survey.ridges.every((r, i) => r.key === next.survey.ridges[i].key);
    clearWorld();
    survey = next.survey;
    input = next;
    const days = survey.dates.length;
    const rows = Math.max(1, survey.ridges.length);
    const depth = Math.min(16, Math.max(5, rows * 1.9));
    dx = WIDTH / (days + 2 * PAD);
    dz = depth / (rows - 1 + 2 * PAD);
    const cols = Math.round(Math.min(640, Math.max(140, (days + 2 * PAD) * 7)));
    const gridRows = Math.round(Math.min(260, Math.max(70, (rows - 1 + 2 * PAD) * 16)));
    const hf = heightfield(survey, next.metric, cols, gridRows, PAD, [dx * 2.4, dz * 2.4]);
    const norm = hf.max || 1;
    const to = Float32Array.from(hf.heights, (v) => v / norm);
    const from = sameShape && animate && prevGrid ? prevGrid.to : new Float32Array(to.length);
    grid = { cols, rows: gridRows, from: sameShape && animate ? from : to, to };

    const geometry = new THREE.PlaneGeometry(WIDTH, depth, cols - 1, gridRows - 1);
    geometry.rotateX(-Math.PI / 2);
    geometry.setAttribute('aFrom', new THREE.BufferAttribute(grid.from, 1));
    geometry.setAttribute('aTo', new THREE.BufferAttribute(to, 1));
    // Heights are set in the shader, so the bounds must cover the tallest crest.
    geometry.boundingBox = new THREE.Box3(new THREE.Vector3(-WIDTH / 2, 0, -depth / 2), new THREE.Vector3(WIDTH / 2, HEIGHT, depth / 2));
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, HEIGHT / 2, 0), Math.hypot(WIDTH, depth, HEIGHT) / 2);
    terrain = new THREE.Mesh(geometry, terrainMaterial);
    world.add(terrain);

    uniforms.uDx.value = dx;
    uniforms.uDz.value = dz;
    uniforms.uDays.value = days;
    uniforms.uRows.value = rows;
    uniforms.uLevels.value = hf.max / hf.interval;
    uniforms.uData.value?.dispose();
    uniforms.uData.value = dataTexture(survey);
    survey.ridges.forEach((r, i) => {
      if (i < 16) uniforms.uTint.value[i].set(layerColors.provider(r.provider));
    });
    // North is the back of the block (-z), south faces the viewer (+z).
    // Hour 6 lights from the east, 12 from the south, 18 from the west.
    const a = next.sunHour === null ? -Math.PI / 4 : (next.sunHour / 24) * Math.PI * 2;
    const sunDir = new THREE.Vector3(Math.sin(a), 0.8, -Math.cos(a)).normalize();
    uniforms.uSun.value.copy(sunDir);
    sun.position.copy(sunDir).multiplyScalar(20);

    buildBlock(depth);
    buildFeatures();
    buildLabels(depth);
    placeInstances();

    if (animate && !reduceMotion()) {
      if (sameShape) {
        uniforms.uMix.value = 0;
        uniforms.uContourAlpha.value = 0;
        anim = { start: performance.now(), length: 900, kind: 'morph' };
      } else {
        uniforms.uMix.value = 1;
        uniforms.uRise.value = 0.02;
        uniforms.uContourAlpha.value = 0;
        anim = { start: performance.now(), length: 1600, kind: 'rise' };
      }
    } else {
      uniforms.uMix.value = 1;
      uniforms.uRise.value = 1;
      uniforms.uContourAlpha.value = 1;
      anim = null;
      placeInstances();
    }
    dirty = true;
  }

  function buildBlock(depth: number) {
    if (!grid || !survey) return;
    const { cols, rows: gRows } = grid;
    const wall = wallTexture();
    const { texture: front } = strataTexture(survey);
    const sides: { edge: 'front' | 'back' | 'left' | 'right' }[] = [{ edge: 'front' }, { edge: 'back' }, { edge: 'left' }, { edge: 'right' }];
    for (const { edge } of sides) {
      const along = edge === 'front' || edge === 'back' ? cols : gRows;
      const positions: number[] = [];
      const uvs: number[] = [];
      const index: number[] = [];
      const heights = grid.to;
      for (let i = 0; i < along; i++) {
        const t = i / (along - 1);
        let x = 0;
        let z = 0;
        let k = 0;
        if (edge === 'front') {
          x = -WIDTH / 2 + t * WIDTH;
          z = depth / 2;
          k = (gRows - 1) * cols + i;
        } else if (edge === 'back') {
          x = WIDTH / 2 - t * WIDTH;
          z = -depth / 2;
          k = (cols - 1 - i);
        } else if (edge === 'left') {
          x = -WIDTH / 2;
          z = -depth / 2 + t * depth;
          k = i * cols;
        } else {
          x = WIDTH / 2;
          z = depth / 2 - t * depth;
          k = (gRows - 1 - i) * cols + cols - 1;
        }
        const top = heights[k] * HEIGHT;
        positions.push(x, top, z, x, BASE, z);
        uvs.push(t, 1, t, 0);
        if (i < along - 1) {
          const a = i * 2;
          index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setIndex(index);
      g.computeVertexNormals();
      let map = wall;
      if (edge === 'front') {
        // Map the strata texture to the day span only, padding shows bedrock.
        map = front;
        const uv = g.getAttribute('uv') as THREE.BufferAttribute;
        const days = survey.dates.length;
        for (let i = 0; i < uv.count; i++) {
          const t = uv.getX(i);
          const dayPos = t * (days + 2 * PAD) - PAD;
          uv.setX(i, dayPos / days);
        }
        map.wrapS = THREE.ClampToEdgeWrapping;
      } else {
        map = wall.clone();
        map.wrapS = THREE.RepeatWrapping;
        map.repeat.set(edge === 'left' || edge === 'right' ? depth / 3 : WIDTH / 3, 1);
        map.needsUpdate = true;
      }
      const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide }));
      mesh.userData.wall = edge;
      // The wall tops follow the final terrain; hide them during the rise.
      track(edge === 'front' ? 'strata' : 'block', mesh);
    }
    const bottom = new THREE.Mesh(
      new THREE.PlaneGeometry(WIDTH, depth),
      new THREE.MeshBasicMaterial({ color: palette.bedrockDark }),
    );
    bottom.rotation.x = Math.PI / 2;
    bottom.position.y = BASE;
    track('block', bottom);
    // Ground shadow: a soft dark ellipse under the block.
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(WIDTH * 1.5, depth * 1.9),
      new THREE.MeshBasicMaterial({
        map: canvasTexture(128, 128, (g) => {
          const grad = g.createRadialGradient(64, 64, 10, 64, 64, 64);
          grad.addColorStop(0, 'rgba(30,37,33,0.35)');
          grad.addColorStop(1, 'rgba(30,37,33,0)');
          g.fillStyle = grad;
          g.fillRect(0, 0, 128, 128);
        }),
        transparent: true,
        depthWrite: false,
      }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = BASE - 0.02;
    track('block', shadow);
  }

  function buildFeatures() {
    if (!survey) return;
    const s = survey;
    const trees: Placed[] = [];
    const scree: Placed[] = [];
    const houses: Placed[] = [];
    const roofs: Placed[] = [];
    const poles: Placed[] = [];
    const pennants: Placed[] = [];
    let maxCalls = 0;
    let maxErrors = 0;
    const summaries = s.ridges.map((r) => r.days.map((entries) => (entries.length ? cellSummary(entries) : null)));
    for (const row of summaries)
      for (const c of row) {
        maxCalls = Math.max(maxCalls, c?.tools?.calls ?? 0);
        maxErrors = Math.max(maxErrors, c?.tools?.errors ?? 0);
      }
    // A flag stands on each skill's busiest cell, its summit of use.
    const peakUse = new Map<string, { day: number; row: number; best: number; uses: number }>();
    summaries.forEach((row, r) =>
      row.forEach((c, day) => {
        for (const sk of c?.skills?.by_skill ?? []) {
          const seen = peakUse.get(sk.skill) ?? { day, row: r, best: 0, uses: 0 };
          seen.uses += sk.uses;
          if (sk.uses > seen.best) Object.assign(seen, { day, row: r, best: sk.uses });
          peakUse.set(sk.skill, seen);
        }
      }),
    );

    summaries.forEach((row, r) =>
      row.forEach((c, day) => {
        if (!c) return;
        const seed = r * 10007 + day * 31;
        const cx = toWorldX(day + 0.5);
        const cz = toWorldZ(r);
        const jitter = (k: number, spreadX: number, spreadZ: number) => ({
          x: cx + (rand(seed + k) - 0.5) * 2 * spreadX * dx,
          z: cz + (rand(seed + k + 0.5) - 0.5) * 2 * spreadZ * dz,
        });
        const calls = c.tools?.calls ?? 0;
        if (calls && maxCalls) {
          const n = Math.max(1, Math.round(5 * Math.sqrt(calls / maxCalls)));
          for (let k = 0; k < n; k++) {
            // Trees grow on the lower slopes, either side of the crest.
            const side = k % 2 ? 1 : -1;
            const p = jitter(k * 3 + 1, 0.5, 0.06);
            p.z += side * (0.2 + rand(seed + k * 5) * 0.12) * dz;
            trees.push({ ...p, lift: 0.08, scale: 0.8 + rand(seed + k * 7) * 0.5, rot: 0 });
          }
        }
        const errors = c.tools?.errors ?? 0;
        if (errors && maxErrors) {
          const p = jitter(101, 0.3, 0.05);
          p.z += 0.27 * dz;
          scree.push({ ...p, lift: 0.02, scale: 0.8 + 1.6 * Math.sqrt(errors / maxErrors), rot: rand(seed + 3) * 6 });
        }
        const spawns = c.agents?.spawns ?? 0;
        for (let k = 0; k < Math.min(3, spawns); k++) {
          const p = jitter(k * 9 + 201, 0.38, 0.05);
          p.z -= 0.24 * dz;
          const rot = rand(seed + k * 11) * Math.PI;
          houses.push({ ...p, lift: 0.03, scale: 1, rot });
          roofs.push({ ...p, lift: 0.09, scale: 1, rot: rot + Math.PI / 4 });
        }
      }),
    );
    const named = [...peakUse.entries()].sort((a, b) => b[1].uses - a[1].uses);
    const placed: { day: number; row: number }[] = [];
    const room = Math.max(3, s.dates.length / 14);
    named.forEach(([skill, at], i) => {
      const p = { x: toWorldX(at.day + 0.5), z: toWorldZ(at.row) - 0.1 * dz };
      poles.push({ ...p, lift: 0.21, scale: 1, rot: 0 });
      pennants.push({ ...p, lift: 0, scale: 1, rot: 0 });
      // Name the most used skills like places, unless a name already sits close by.
      if (i < 8 && !placed.some((q) => q.row === at.row && Math.abs(q.day - at.day) < room)) {
        placed.push(at);
        const obj = labelObject(skill, 'flag-label', new THREE.Vector3(p.x, 0, p.z), [0, 1], 'flags');
        groundLabels.push({ obj, x: p.x, z: p.z, above: 0.44 });
      }
    });
    instanced(new THREE.ConeGeometry(0.05, 0.16, 5), palette.forest, trees, 'forest');
    instanced(new THREE.DodecahedronGeometry(0.035), palette.scree, scree, 'scree');
    instanced(new THREE.BoxGeometry(0.07, 0.06, 0.09), palette.house, houses, 'settlements');
    instanced(new THREE.ConeGeometry(0.068, 0.06, 4), palette.roof, roofs, 'settlements');
    instanced(new THREE.CylinderGeometry(0.007, 0.007, 0.42, 4), palette.ink, poles, 'flags');
    const pennantShape = new THREE.BufferGeometry();
    pennantShape.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.42, 0, 0.17, 0.37, 0, 0, 0.32, 0], 3));
    pennantShape.computeVertexNormals();
    const pennantMesh = instanced(pennantShape, palette.flag, pennants, 'flags');
    if (pennantMesh) (pennantMesh.material as THREE.MeshLambertMaterial).side = THREE.DoubleSide;

    // Sessions as survey stakes on the far flank, height by session length.
    const stakeItems: Placed[] = [];
    let maxSession = 0;
    for (const r of s.ridges) for (const se of r.sessions) maxSession = Math.max(maxSession, se.minutes);
    if (s.daily)
      s.ridges.forEach((r, row) =>
        r.sessions.forEach((se, index) => {
          const day = se.start / 86400 - s.start;
          if (day < 0 || day > s.dates.length) return;
          const x = toWorldX(day);
          const z = toWorldZ(row) - 0.38 * dz;
          stakeItems.push({ x, z, lift: 0.25, scale: 0.25 + 1.75 * Math.sqrt(se.minutes / (maxSession || 1)), rot: 0 });
          stakeIndex.push({ row, index });
        }),
      );
    stakes = instanced(new THREE.CylinderGeometry(0.012, 0.012, 0.5, 5), palette.stake, stakeItems, 'stakes');

    // Weather: one cloud over each UTC day whose mean turn time is above the
    // sheet's median. Bigger clouds mean slower replies.
    const turns = s.dates.map((_, day) => {
      const entries = s.ridges.flatMap((r) => r.days[day]);
      return entries.length ? cellSummary(entries).latency?.turn.mean : undefined;
    });
    const known = turns.filter((t): t is number => t != null).sort((a, b) => a - b);
    if (known.length) {
      const median = known[Math.floor(known.length / 2)];
      const top = known[known.length - 1];
      const tex = cloudTexture();
      const group = new THREE.Group();
      const depth = dz * (s.ridges.length - 1 + 2 * PAD);
      turns.forEach((t, day) => {
        if (t == null || t <= median || top <= median) return;
        const size = 0.7 + 1.3 * ((t - median) / (top - median));
        const sprite = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.72, depthWrite: false, color: palette.cloud }),
        );
        sprite.scale.set(size * 1.4, size * 0.7, 1);
        sprite.position.set(toWorldX(day + 0.5), HEIGHT + 0.7 + rand(day * 3.1) * 0.6, -depth / 2 + rand(day * 7.7) * depth);
        group.add(sprite);
      });
      track('clouds', group);
    }
  }

  function buildLabels(depth: number) {
    if (!survey || !input) return;
    const s = survey;
    s.ridges.forEach((r, row) => {
      const el = label('', 'ridge-label', new THREE.Vector3(-WIDTH / 2 - 0.15, 0.05, toWorldZ(row)), [1, 0.5]);
      const name = document.createElement('span');
      name.textContent = r.name;
      el.append(name);
      if (r.provider && !r.other) {
        const who = document.createElement('small');
        who.textContent = r.provider === 'claude' ? 'Claude' : r.provider === 'codex' ? 'Codex' : r.provider;
        who.dataset.provider = r.provider;
        el.append(who);
      }
    });
    if (s.daily) {
      const days = s.dates.length;
      const step = days <= 14 ? 1 : days <= 45 ? 7 : days <= 120 ? 14 : days <= 400 ? 30 : 91;
      for (let i = 0; i < days; i++) {
        const d = new Date(s.dates[i] + 'T00:00:00Z');
        const show = step >= 30 ? d.getUTCDate() === 1 && (step === 30 || d.getUTCMonth() % 3 === 0) : (i % step === 0);
        if (!show) continue;
        const text = d.toLocaleDateString('en-GB', {
          day: step >= 30 ? undefined : 'numeric',
          month: 'short',
          year: step >= 30 && d.getUTCMonth() === 0 ? 'numeric' : undefined,
          timeZone: 'UTC',
        });
        label(text, 'date-label', new THREE.Vector3(toWorldX(i + 0.5), BASE - 0.05, depth / 2 + 0.02), [0, 0]);
      }
    }
    // Spot height on the highest cell, like a summit on a map.
    let best = { v: 0, row: -1, day: -1 };
    s.ridges.forEach((r, row) =>
      r.days.forEach((entries, day) => {
        const v = entries.reduce((n, d) => n + (input!.metric === 'minutes' ? d.minutes : input!.metric === 'prompts' ? d.prompts : d.tokens?.total ?? 0), 0);
        if (v > best.v) best = { v, row, day };
      }),
    );
    if (best.row >= 0) {
      const x = toWorldX(best.day + 0.5);
      const z = toWorldZ(best.row);
      const obj = labelObject('▲ ' + input.formatValue(best.v), 'spot-height', new THREE.Vector3(x, 0, z), [0.5, 1]);
      groundLabels.push({ obj, x, z, above: 0.12 });
    }
  }

  // ---- interaction ----
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  function cellAt(clientX: number, clientY: number): { cell: Cell | null; session: { row: number; index: number } | null } {
    if (!terrain || !survey) return { cell: null, session: null };
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    if (stakes && stakes.visible) {
      const hit = raycaster.intersectObject(stakes, false)[0];
      if (hit && hit.instanceId !== undefined) return { cell: null, session: stakeIndex[hit.instanceId] };
    }
    // The vertex shader moves the surface, so march the ray against groundY.
    const ray = raycaster.ray;
    const t0 = Math.max(0, (HEIGHT + 0.5 - ray.origin.y) / (ray.direction.y || -1e-6));
    let prev = ray.origin.clone().addScaledVector(ray.direction, t0);
    for (let t = t0; t < t0 + 120; t += 0.04) {
      const p = ray.origin.clone().addScaledVector(ray.direction, t);
      if (Math.abs(p.x) > WIDTH / 2 + 0.01 || Math.abs(p.z) > (dz * (survey.ridges.length - 1 + 2 * PAD)) / 2 + 0.01) {
        if (p.y < BASE) break;
        prev = p;
        continue;
      }
      if (p.y <= groundY(p.x, p.z)) {
        const mid = prev.add(p).multiplyScalar(0.5);
        const day = Math.floor(mid.x / dx + survey.dates.length / 2);
        const row = Math.round(mid.z / dz + (survey.ridges.length - 1) / 2);
        if (day < 0 || day >= survey.dates.length || row < 0 || row >= survey.ridges.length) return { cell: null, session: null };
        return { cell: { day, row }, session: null };
      }
      prev = p;
    }
    return { cell: null, session: null };
  }

  let down: { x: number; y: number } | null = null;
  renderer.domElement.addEventListener('pointerdown', (e) => {
    down = { x: e.clientX, y: e.clientY };
  });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
    const { cell, session } = cellAt(e.clientX, e.clientY);
    options.onPick(cell, session);
  });
  let hoverFrame = 0;
  renderer.domElement.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || e.buttons) return;
    cancelAnimationFrame(hoverFrame);
    hoverFrame = requestAnimationFrame(() => {
      const { cell } = cellAt(e.clientX, e.clientY);
      uniforms.uHover.value.set(cell ? cell.day : -1, cell ? cell.row : -1);
      renderer.domElement.style.cursor = cell ? 'crosshair' : '';
      options.onHover(cell);
      dirty = true;
    });
  });
  renderer.domElement.addEventListener('pointerleave', () => {
    uniforms.uHover.value.set(-1, -1);
    options.onHover(null);
    dirty = true;
  });
  controls.addEventListener('change', () => {
    dirty = true;
    options.onView?.(controls.getAzimuthalAngle());
  });

  function resize() {
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    labels.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    dirty = true;
  }
  const ro = new ResizeObserver(resize);
  ro.observe(host);

  let visible = true;
  const io = new IntersectionObserver(([entry]) => (visible = entry.isIntersecting));
  io.observe(host);

  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    if (!visible) return;
    if (anim) {
      const t = Math.min(1, (now - anim.start) / anim.length);
      const e = 1 - Math.pow(1 - t, 3);
      if (anim.kind === 'rise') uniforms.uRise.value = 0.02 + 0.98 * e;
      else uniforms.uMix.value = e;
      uniforms.uContourAlpha.value = Math.max(0, (t - 0.55) / 0.45);
      for (const [layer, objs] of layerGroups)
        if (layer === 'strata' || layer === 'block') for (const o of objs) if (o.userData.wall) o.visible = t >= 1 && layers.has(layer);
      placeInstances();
      if (t >= 1) {
        anim = null;
        for (const [layer, objs] of layerGroups) for (const o of objs) o.visible = layers.has(layer);
      }
      dirty = true;
    }
    if (controls.update()) dirty = true;
    if (!dirty) return;
    dirty = false;
    renderer.render(scene, camera);
    labels.render(scene, camera);
  }
  let raf = requestAnimationFrame(frame);

  function frameCamera() {
    if (!survey) return;
    resize();
    const depth = dz * (survey.ridges.length - 1 + 2 * PAD);
    // Fit the block plus its ridge labels across the view at a 40° elevation.
    const vfov = (camera.fov * Math.PI) / 180;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
    const portrait = camera.aspect < 0.9;
    const fitWidth = (WIDTH * (portrait ? 1.42 : 1.3)) / 2 / Math.tan(hfov / 2);
    const fitHeight = (depth * 0.75 + HEIGHT + 1.2) / 2 / Math.tan(vfov / 2);
    const dist = Math.max(fitWidth, fitHeight) + depth * 0.3;
    const elevation = ((portrait ? 52 : 40) * Math.PI) / 180;
    const azimuth = (-8 * Math.PI) / 180;
    controls.target.set(portrait ? -2.1 : -1.6, 0.2, 0.6);
    camera.position.set(
      controls.target.x + dist * Math.cos(elevation) * Math.sin(azimuth),
      controls.target.y + dist * Math.sin(elevation),
      controls.target.z + dist * Math.cos(elevation) * Math.cos(azimuth),
    );
    controls.maxDistance = dist * 2.2;
    controls.update();
    dirty = true;
  }

  return {
    update(next: SceneInput, { animate = true, reframe = false } = {}) {
      const resized =
        !survey || survey.dates.length !== next.survey.dates.length || survey.ridges.length !== next.survey.ridges.length;
      build(next, animate);
      // A sheet of a different size needs a new framing; same size keeps the view.
      if (resized || reframe) frameCamera();
    },
    setLayers(next: Set<LayerKey>) {
      layers = new Set(next);
      for (const [layer, objs] of layerGroups) for (const o of objs) o.visible = layers.has(layer);
      uniforms.uShowRivers.value = layers.has('rivers') ? 1 : 0;
      uniforms.uShowFaults.value = layers.has('faults') ? 1 : 0;
      uniforms.uShowContours.value = layers.has('contours') ? 1 : 0;
      uniforms.uShowTrails.value = layers.has('trails') ? 1 : 0;
      dirty = true;
    },
    setCursor(cell: Cell | null) {
      uniforms.uCursor.value.set(cell ? cell.day : -1, cell ? cell.row : -1);
      pinCell = cell;
      placePin();
      dirty = true;
    },
    /** Keep a keyboard-selected cell in view without moving the camera wildly. */
    focusCell(cell: Cell) {
      if (!survey) return;
      const target = new THREE.Vector3(toWorldX(cell.day + 0.5), 0.3, toWorldZ(cell.row));
      const shift = target.clone().sub(controls.target);
      shift.multiplyScalar(0.25);
      controls.target.add(shift);
      camera.position.add(shift);
      dirty = true;
    },
    orbit(dTheta: number, dPhi: number) {
      controls.rotateLeft(dTheta);
      controls.rotateUp(dPhi);
      dirty = true;
    },
    zoom(factor: number) {
      // OrbitControls' dollyOut moves the camera closer.
      if (factor > 1) controls.dollyOut(factor);
      else controls.dollyIn(1 / factor);
      dirty = true;
    },
    resetView() {
      frameCamera();
    },
    /** Render once and hand back the canvas contents as a PNG blob. */
    snapshot(): Promise<Blob | null> {
      renderer.render(scene, camera);
      return new Promise((resolve) => renderer.domElement.toBlob(resolve, 'image/png'));
    },
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      clearWorld();
      renderer.dispose();
    },
  };
}

export type SurveyScene = ReturnType<typeof createScene>;
