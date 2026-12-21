/**
 * The lamp-lit workbench. Lazy-loaded: main.ts imports this module only when
 * WebGL is available and the visitor has not chosen the text-only view.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Bench, StationId } from '../bench-data';
import { buildBench, disposeTree, MAT, WALL_Z, type Built, type Pick } from './objects';
import { wallTexture, woodGrain } from './paint';

export interface SceneHandlers {
  pick(station: StationId, item?: number): void;
  hover(text: string | null, x: number, y: number): void;
  flipped?(back: boolean): void;
}

export interface BenchScene {
  setBench(bench: Bench): void;
  focus(station: StationId, item?: number): void;
  setDay(index: number | null): void;
  flip(): void;
  resetView(): void;
  dispose(): void;
}

type View = { pos: [number, number, number]; target: [number, number, number] };

const VIEWS: Record<StationId, View> = {
  overview: { pos: [0, 8.8, 15.6], target: [0, 1.35, -0.7] },
  cards: { pos: [0.6, 6.9, 8.2], target: [-0.3, 1.0, 0.9] },
  calendar: { pos: [0, 8.2, 6.6], target: [0, 0, 1.4] },
  tools: { pos: [-3.4, 5.0, 3.4], target: [-5.2, 0.6, -1.6] },
  skills: { pos: [-4.6, 3.8, 1.6], target: [-6.15, 3.3, -4.2] },
  tokens: { pos: [4.5, 7.6, 3.4], target: [4.8, 0.1, -0.1] },
  files: { pos: [-4.9, 3.4, 4.6], target: [-6.5, 0.6, 0.8] },
  context: { pos: [4.6, 3.6, 6.2], target: [6.5, 0.9, 1.5] },
  latency: { pos: [4.6, 4.8, 5.6], target: [4.6, 0.2, 2.6] },
  agents: { pos: [-3.8, 4.2, 6.6], target: [-5.1, 0.2, 2.7] },
};

const LAMP_AIM: Partial<Record<StationId, [number, number, number]>> = {
  overview: [0, 0, 1.0],
  calendar: [0, 0, 1.4],
  tools: [-5.2, 0, -1.9],
  skills: [-6.15, 3.2, WALL_Z],
  tokens: [4.9, 0, 0.2],
  files: [-6.5, 0, 0.8],
  context: [6.5, 0.6, 1.6],
  latency: [4.6, 0, 2.6],
  agents: [-5.1, 0, 2.7],
};

/** Where a lifted card floats: between the lamp and the blotter. */
const READING = { position: new THREE.Vector3(-0.2, 2.05, 0.4), rotation: new THREE.Euler(-1.08, 0, 0), scale: 1.5 };
// Euler XYZ: tilt first, then turn about the card's own vertical axis.
const BACK_ROT = new THREE.Euler(-1.08, Math.PI, 0);

interface Tween {
  key?: string;
  start: number;
  duration: number;
  step: (t: number) => void;
  done?: () => void;
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export function createBenchScene(host: HTMLElement, canvas: HTMLCanvasElement, handlers: SceneHandlers): BenchScene {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#141c1e');
  scene.fog = new THREE.Fog('#141c1e', 18, 34);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = env;
  scene.environmentIntensity = 0.22;

  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 80);
  camera.position.set(...VIEWS.overview.pos);
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(...VIEWS.overview.target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minDistance = 2.4;
  controls.maxDistance = 20;
  controls.minPolarAngle = 0.25;
  controls.maxPolarAngle = 1.38;
  controls.minAzimuthAngle = -0.95;
  controls.maxAzimuthAngle = 0.95;
  controls.rotateSpeed = 0.55;
  controls.zoomSpeed = 0.7;

  // ── Room ──────────────────────────────────────────────────────────
  const room = new THREE.Group();
  scene.add(room);
  const wood = new THREE.CanvasTexture(woodGrain());
  wood.colorSpace = THREE.SRGBColorSpace;
  wood.anisotropy = 8;
  const top = new THREE.MeshStandardMaterial({ map: wood, roughness: 0.58, color: '#e8d8bf' });
  const edge = new THREE.MeshStandardMaterial({ color: '#7d5f3d', roughness: 0.7 });
  const benchMesh = new THREE.Mesh(new THREE.BoxGeometry(15.8, 0.55, 8.9), [edge, edge, top, edge, edge, edge]);
  benchMesh.position.set(0, -0.275, -0.05);
  benchMesh.receiveShadow = true;
  room.add(benchMesh);
  const wallTex = new THREE.CanvasTexture(wallTexture());
  wallTex.colorSpace = THREE.SRGBColorSpace;
  wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping;
  wallTex.repeat.set(5, 3);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(40, 18), new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.95 }));
  wall.position.set(0, 6, WALL_Z);
  wall.receiveShadow = true;
  room.add(wall);
  const skirting = new THREE.Mesh(new THREE.BoxGeometry(15.8, 0.3, 0.12), new THREE.MeshStandardMaterial({ color: '#7d5f3d', roughness: 0.6 }));
  skirting.position.set(0, 0.15, WALL_Z + 0.06);
  skirting.receiveShadow = true;
  room.add(skirting);

  // Architect's lamp clamped at the back right.
  const lamp = new THREE.Group();
  const lampBase = new THREE.Vector3(3.7, 0, -3.75);
  const elbow = new THREE.Vector3(4.1, 4.9, -3.6);
  const headPos = new THREE.Vector3(1.7, 6.1, -2.0);
  const black = MAT.lacquer();
  const arm = (a: THREE.Vector3, b: THREE.Vector3, r: number) => {
    const len = a.distanceTo(b);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 12), black);
    m.position.copy(a).lerp(b, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    m.castShadow = true;
    return m;
  };
  const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.45, 0.5), black);
  clamp.position.copy(lampBase).setY(0.22);
  const joint = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), MAT.steel());
  joint.position.copy(elbow);
  lamp.add(clamp, arm(lampBase, elbow, 0.05), arm(elbow, headPos, 0.045), joint);
  const head = new THREE.Group();
  head.position.copy(headPos);
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.62, 0.75, 32, 1, true), new THREE.MeshStandardMaterial({ color: '#2b3a36', roughness: 0.45, metalness: 0.6, side: THREE.DoubleSide }));
  shade.rotation.x = Math.PI / 2;
  shade.position.z = 0.25;
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.2, 20, 14), new THREE.MeshStandardMaterial({ color: '#fff3d6', emissive: '#ffd28a', emissiveIntensity: 3 }));
  bulb.position.z = 0.25;
  head.add(shade, bulb);
  lamp.add(head);
  room.add(lamp);

  const spot = new THREE.SpotLight('#ffd9a0', 260, 26, 0.62, 0.55, 1.6);
  spot.position.copy(headPos).add(new THREE.Vector3(0, -0.15, 0.2));
  spot.castShadow = true;
  spot.shadow.mapSize.set(2048, 2048);
  spot.shadow.bias = -0.0004;
  spot.shadow.normalBias = 0.02;
  spot.shadow.camera.near = 1;
  spot.shadow.camera.far = 22;
  spot.shadow.radius = 2;
  scene.add(spot, spot.target);
  const aim = new THREE.Vector3(...LAMP_AIM.overview!);
  spot.target.position.copy(aim);

  const hemi = new THREE.HemisphereLight('#9fb4c4', '#2b2016', 0.55);
  scene.add(hemi);
  const fill = new THREE.DirectionalLight('#c8d6ff', 0.55);
  fill.position.set(-6, 9, 12);
  scene.add(fill);

  // ── State ─────────────────────────────────────────────────────────
  let built: Built | null = null;
  let bench: Bench | null = null;
  let station: StationId = 'overview';
  let lifted: number | null = null;
  let flipped = false;
  let active: { kind: 'stamp' | 'roll' | 'env' | 'tag'; index: number } | null = null;
  const tweens: Tween[] = [];
  let dirty = true;
  let disposed = false;

  /** A newer tween on the same key replaces the older one (its `done` never runs). */
  function animate(duration: number, step: (t: number) => void, done?: () => void, key?: string) {
    if (key) {
      const i = tweens.findIndex((t) => t.key === key);
      if (i >= 0) tweens.splice(i, 1);
    }
    if (reduced.matches || duration <= 0) {
      step(1);
      done?.();
      dirty = true;
      return;
    }
    tweens.push({ key, start: performance.now(), duration, step, done });
    dirty = true;
  }

  function moveTo(obj: THREE.Object3D, pos: THREE.Vector3, rot: THREE.Euler | null, duration = 700, scale?: number) {
    const p0 = obj.position.clone();
    const q0 = obj.quaternion.clone();
    const q1 = rot ? new THREE.Quaternion().setFromEuler(rot) : q0.clone();
    const s0 = obj.scale.x;
    const s1 = scale ?? s0;
    animate(
      duration,
      (t) => {
        const k = ease(t);
        obj.position.lerpVectors(p0, pos, k);
        obj.quaternion.slerpQuaternions(q0, q1, k);
        obj.scale.setScalar(s0 + (s1 - s0) * k);
      },
      undefined,
      'move:' + obj.uuid,
    );
  }

  function viewFor(id: StationId): View {
    const v = VIEWS[id];
    // Narrow screens need the camera further back to keep the subject framed.
    const aspect = camera.aspect || 1.6;
    const factor = aspect < 1.25 ? Math.min(2.1, 1.25 / aspect + 0.1) : 1;
    if (factor === 1) return v;
    const t = new THREE.Vector3(...v.target);
    const p = new THREE.Vector3(...v.pos).sub(t).multiplyScalar(factor).add(t);
    return { pos: [p.x, p.y, p.z], target: v.target };
  }

  function flyTo(id: StationId) {
    const v = viewFor(id);
    const p0 = camera.position.clone();
    const t0 = controls.target.clone();
    const p1 = new THREE.Vector3(...v.pos);
    const t1 = new THREE.Vector3(...v.target);
    animate(
      1100,
      (t) => {
        const k = ease(t);
        camera.position.lerpVectors(p0, p1, k);
        controls.target.lerpVectors(t0, t1, k);
      },
      undefined,
      'camera',
    );
  }

  function aimLamp(target: THREE.Vector3) {
    const a0 = aim.clone();
    animate(
      900,
      (t) => {
        aim.lerpVectors(a0, target, ease(t));
        spot.target.position.copy(aim);
        head.lookAt(aim);
      },
      undefined,
      'lamp',
    );
  }

  function putBack() {
    if (!built) return;
    if (lifted !== null && built.cards[lifted]) {
      const c = built.cards[lifted];
      moveTo(c.group, c.home.position, c.home.rotation, 650, c.home.scale);
      glow(c.group, false);
    }
    lifted = null;
    flipped = false;
    if (active) {
      const { kind, index } = active;
      if (kind === 'stamp' && built.stamps[index]) moveTo(built.stamps[index], built.stamps[index].userData.home, new THREE.Euler(0, 0, 0), 450);
      if (kind === 'env' && built.envelopes[index]) moveTo(built.envelopes[index], built.envelopes[index].userData.home, null, 450);
      if (kind === 'roll' && built.rolls[index]) {
        const tape = built.rolls[index].tape;
        const y0 = tape.scale.y;
        animate(450, (t) => (tape.scale.y = Math.max(0.001, y0 * (1 - ease(t)))), () => (tape.visible = false), 'tape:' + tape.uuid);
      }
      if (kind === 'tag' && built.tags[index]) {
        const tag = built.tags[index];
        const r0 = tag.rotation.y;
        animate(400, (t) => (tag.rotation.y = r0 * (1 - ease(t))), undefined, 'tag:' + tag.uuid);
      }
    }
    active = null;
  }

  function dimRoom(on: boolean) {
    const h0 = hemi.intensity;
    const f0 = fill.intensity;
    const a0 = spot.angle;
    const i0 = spot.intensity;
    const e0 = scene.environmentIntensity;
    const sheet = built?.sheet;
    const s0 = sheet ? (sheet.material as THREE.MeshStandardMaterial).opacity : 0;
    if (sheet && on) sheet.visible = true;
    animate(
      800,
      (t) => {
        const k = ease(t);
        hemi.intensity = h0 + ((on ? 0.05 : 0.55) - h0) * k;
        fill.intensity = f0 + ((on ? 0.06 : 0.55) - f0) * k;
        spot.angle = a0 + ((on ? 0.46 : 0.62) - a0) * k;
        spot.intensity = i0 + ((on ? 380 : 260) - i0) * k;
        scene.environmentIntensity = e0 + ((on ? 0.06 : 0.22) - e0) * k;
        if (sheet) {
          (sheet.material as THREE.MeshStandardMaterial).opacity = s0 + ((on ? 1 : 0) - s0) * k;
          sheet.position.y = 0.07 + (on ? 0.5 * (1 - k) : 0);
        }
      },
      () => {
        if (sheet && !on) sheet.visible = false;
      },
      'dim',
    );
  }

  function glow(card: THREE.Group, on: boolean) {
    const faces = card.userData.faces as THREE.MeshStandardMaterial[];
    const v0 = faces[0].emissiveIntensity;
    animate(700, (t) => faces.forEach((f) => (f.emissiveIntensity = v0 + ((on ? 0.42 : 0) - v0) * ease(t))), undefined, 'glow:' + card.uuid);
  }

  function focus(id: StationId, item?: number) {
    if (!built || !bench) return;
    const same = id === station;
    putBack();
    station = id;
    if (id === 'cards') {
      const index = item ?? 0;
      const card = built.cards[index];
      if (card) {
        lifted = index;
        moveTo(card.group, READING.position, READING.rotation, 900, READING.scale);
        glow(card.group, true);
        aimLamp(READING.position.clone().add(new THREE.Vector3(-0.2, -1.2, 0.7)));
        dimRoom(true);
        if (!same) flyTo('cards');
        return;
      }
      // Projects past the rack: look at the rack itself.
      aimLamp(new THREE.Vector3(0, 2.2, WALL_Z));
      dimRoom(false);
      flyTo('overview');
      return;
    }
    dimRoom(false);
    aimLamp(new THREE.Vector3(...(LAMP_AIM[id] ?? LAMP_AIM.overview!)));
    const i = item ?? 0;
    if (id === 'tools' && built.stamps[i]) {
      const s = built.stamps[i];
      active = { kind: 'stamp', index: i };
      // Lift and tip the stamp to show its rubber face.
      moveTo(s, s.userData.home.clone().add(new THREE.Vector3(0, 0.75, 1.0)), new THREE.Euler(-0.6, 0, 0), 650);
    }
    if (id === 'tokens' && built.rolls[i]) {
      active = { kind: 'roll', index: i };
      const tape = built.rolls[i].tape;
      tape.visible = true;
      const y0 = tape.scale.y;
      animate(1000, (t) => (tape.scale.y = Math.max(0.001, y0 + (1 - y0) * ease(t))), undefined, 'tape:' + tape.uuid);
    }
    if (id === 'agents' && built.envelopes[i]) {
      const e = built.envelopes[i];
      active = { kind: 'env', index: i };
      moveTo(e, e.userData.home.clone().add(new THREE.Vector3(0, 0.25, 0.15)), null, 500);
    }
    if (id === 'skills' && built.tags[i]) {
      active = { kind: 'tag', index: i };
      const tag = built.tags[i];
      animate(700, (t) => (tag.rotation.y = Math.sin(t * Math.PI) * 0.6 + 0.35 * ease(t)), undefined, 'tag:' + tag.uuid);
    }
    flyTo(id);
  }

  function flip() {
    if (!built || lifted === null) return;
    const card = built.cards[lifted];
    flipped = !flipped;
    moveTo(card.group, READING.position, flipped ? BACK_ROT : READING.rotation, 700);
    handlers.flipped?.(flipped);
  }

  function setBench(next: Bench) {
    // Drop tweens that point at objects about to be disposed.
    for (let i = tweens.length - 1; i >= 0; i--) if (!['camera', 'lamp', 'dim'].includes(tweens[i].key ?? '')) tweens.splice(i, 1);
    if (built) {
      scene.remove(built.group);
      disposeTree(built.group);
    }
    bench = next;
    built = buildBench(next);
    scene.add(built.group);
    lifted = null;
    active = null;
    flipped = false;
    dirty = true;
  }

  function setDay(index: number | null) {
    if (!built?.pin) return;
    const p = index === null ? null : built.dayPosition(index);
    built.pin.visible = !!p;
    if (p) {
      const from = built.pin.position.clone();
      const start = built.pin.visible && from.lengthSq() ? from : p.clone().setY(1);
      animate(260, (t) => built!.pin!.position.lerpVectors(start, p, ease(t)), undefined, 'pin');
    }
    dirty = true;
  }

  function resetView() {
    putBack();
    station = 'overview';
    dimRoom(false);
    aimLamp(new THREE.Vector3(...LAMP_AIM.overview!));
    flyTo('overview');
  }

  // ── Picking ───────────────────────────────────────────────────────
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let hovered: THREE.Object3D | null = null;
  function pickAt(x: number, y: number): THREE.Object3D | null {
    if (!built) return null;
    const rect = canvas.getBoundingClientRect();
    ndc.set(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObjects(built.pickables, true);
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object;
      while (o && !o.userData.pick) o = o.parent;
      if (o) return o;
    }
    return null;
  }

  let down: { x: number; y: number; drag: boolean; startY: number } | null = null;
  function onPointerDown(e: PointerEvent) {
    down = { x: e.clientX, y: e.clientY, drag: false, startY: 0 };
    const o = pickAt(e.clientX, e.clientY);
    const pick = o?.userData.pick as Pick | undefined;
    if (pick?.station === 'cards' && pick.item === lifted && built) {
      // Drag the lifted card sideways to turn it over.
      controls.enabled = false;
      down.drag = true;
      down.startY = built.cards[lifted!].group.rotation.y;
      canvas.setPointerCapture(e.pointerId);
    }
  }
  function onPointerMove(e: PointerEvent) {
    if (down?.drag && built && lifted !== null) {
      const card = built.cards[lifted].group;
      const dx = (e.clientX - down.x) / Math.max(200, canvas.clientWidth * 0.35);
      card.rotation.y = down.startY + dx * Math.PI;
      dirty = true;
      return;
    }
    if (e.pointerType !== 'mouse') return;
    const o = pickAt(e.clientX, e.clientY);
    if (o !== hovered) {
      hovered = o;
      canvas.style.cursor = o ? 'pointer' : '';
    }
    const rect = canvas.getBoundingClientRect();
    handlers.hover(o ? (o.userData.pick as Pick).label : null, e.clientX - rect.left, e.clientY - rect.top);
  }
  function onPointerUp(e: PointerEvent) {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    if (down.drag && built && lifted !== null) {
      controls.enabled = true;
      const card = built.cards[lifted].group;
      if (moved < 6) {
        flip();
      } else {
        // Snap to the nearer face.
        const turns = Math.round(card.rotation.y / Math.PI);
        const isBack = Math.abs(turns) % 2 === 1;
        flipped = isBack;
        const rot = new THREE.Euler(READING.rotation.x, turns * Math.PI, 0);
        moveTo(card, READING.position, rot, 350);
        handlers.flipped?.(flipped);
      }
      down = null;
      return;
    }
    down = null;
    if (moved > 6) return;
    const o = pickAt(e.clientX, e.clientY);
    if (o) {
      const p = o.userData.pick as Pick;
      handlers.pick(p.station, p.item);
    }
  }
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointerleave', () => handlers.hover(null, 0, 0));
  controls.addEventListener('change', () => (dirty = true));

  // ── Loop ──────────────────────────────────────────────────────────
  function resize() {
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    dirty = true;
  }
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  resize();
  head.lookAt(aim);

  let visible = true;
  const io = new IntersectionObserver(([entry]) => (visible = entry.isIntersecting));
  io.observe(host);

  renderer.setAnimationLoop((now) => {
    if (disposed || !visible || document.hidden) return;
    for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i];
      const t = Math.min(1, (now - tw.start) / tw.duration);
      tw.step(t);
      if (t >= 1) {
        tweens.splice(i, 1);
        tw.done?.();
      }
      dirty = true;
    }
    if (controls.update()) dirty = true;
    if (!dirty) return;
    dirty = false;
    renderer.render(scene, camera);
  });

  return {
    setBench,
    focus,
    setDay,
    flip,
    resetView,
    dispose() {
      disposed = true;
      renderer.setAnimationLoop(null);
      ro.disconnect();
      io.disconnect();
      controls.dispose();
      if (built) disposeTree(built.group);
      disposeTree(room);
      env.dispose();
      pmrem.dispose();
      renderer.dispose();
    },
  };
}
