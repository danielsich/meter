/**
 * Builders for every artefact on the bench. Units are roughly decimetres.
 * The bench top is y = 0, the wall is at z = -4.3, the viewer is at +z.
 */
import * as THREE from 'three';
import { RACK_SIZE, type Bench, type StationId } from '../bench-data';
import { formatNumber, formatTokens } from '../display';
import * as P from './paint';

export interface Pick {
  station: StationId;
  item?: number;
  label: string;
}

export const WALL_Z = -4.3;

function tex(c: HTMLCanvasElement, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const std = (color: THREE.ColorRepresentation, rough = 0.7, metal = 0, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });

export const MAT = {
  steel: () => std('#454d52', 0.42, 0.85),
  darkSteel: () => std('#23292c', 0.5, 0.8),
  brass: () => std('#b9925a', 0.32, 1),
  rubber: () => std('#4a2620', 0.85),
  lacquer: () => std('#17191b', 0.28, 0),
  birch: () => std('#c9a676', 0.62),
  kraft: () => std('#b68d5c', 0.88),
  paper: () => std('#efe6cc', 0.92),
};

function shadowy<T extends THREE.Object3D>(o: T, cast = true, receive = true) {
  o.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) {
      c.castShadow = cast;
      c.receiveShadow = receive;
    }
  });
  return o;
}

function tag(o: THREE.Object3D, pick: Pick) {
  o.userData.pick = pick;
  return o;
}

/** Standing tent card for a report the export does not include. */
function tentCard(title: string, flag: string, station: StationId) {
  const g = new THREE.Group();
  const map = tex(P.tent(title, flag));
  const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.9 });
  const back = MAT.paper();
  const geo = new THREE.PlaneGeometry(1.4, 0.7);
  const a = new THREE.Mesh(geo, mat);
  a.position.set(0, 0.33, 0.17);
  a.rotation.x = -0.5;
  const b = new THREE.Mesh(geo, back);
  b.position.set(0, 0.33, -0.17);
  b.rotation.x = 0.5;
  b.rotation.y = Math.PI;
  g.add(a, b);
  shadowy(g);
  tag(g, { station, label: `${title}: not in this export` });
  return g;
}

export interface CardHandle {
  group: THREE.Group;
  home: { position: THREE.Vector3; rotation: THREE.Euler; scale: number };
}

function timeCard(bench: Bench, i: number): THREE.Group {
  const card = bench.cards[i];
  const g = new THREE.Group();
  const front = tex(P.cardFront(card, i + 1));
  const back = tex(P.cardBack(card));
  const maskFront = tex(P.cardMask(card), false);
  const maskBack = tex(P.cardMask(card, true), false);
  const geo = new THREE.PlaneGeometry(1, 2);
  const common = { roughness: 0.88, alphaTest: 0.5, shadowSide: THREE.DoubleSide } as const;
  // Emissive is off on the rack; the scene raises it when the card is lifted
  // into the dimmed reading pose so the print stays legible.
  const frontMat = new THREE.MeshStandardMaterial({ map: front, alphaMap: maskFront, emissive: '#fff4dc', emissiveMap: front, emissiveIntensity: 0, ...common });
  const backMat = new THREE.MeshStandardMaterial({ map: back, alphaMap: maskBack, emissive: '#fff4dc', emissiveMap: back, emissiveIntensity: 0, ...common });
  g.userData.faces = [frontMat, backMat];
  const a = new THREE.Mesh(geo, frontMat);
  const b = new THREE.Mesh(geo, backMat);
  a.position.z = 0.003;
  b.position.z = -0.003;
  b.rotation.y = Math.PI;
  g.add(a, b);
  shadowy(g);
  tag(g, { station: 'cards', item: i, label: `Time card · ${card.name} (${card.assistant})` });
  return g;
}

export interface Built {
  group: THREE.Group;
  pickables: THREE.Object3D[];
  cards: CardHandle[];
  stamps: THREE.Group[];
  tags: THREE.Group[];
  rolls: { group: THREE.Group; tape: THREE.Mesh }[];
  envelopes: THREE.Group[];
  notes: THREE.Group[];
  pin: THREE.Group | null;
  /** Blank sheet laid over the blotter while a card is lifted. */
  sheet: THREE.Mesh;
  dayPosition: (index: number) => THREE.Vector3 | null;
  hands: { mean?: THREE.Object3D; p90?: THREE.Object3D; first?: THREE.Object3D; gaugeA?: THREE.Object3D; gaugeB?: THREE.Object3D };
  rackSize: { cols: number; rows: number };
}


const PER_ROW = 6;
const CARD_SCALE = 1.25;

export function buildBench(bench: Bench): Built {
  const group = new THREE.Group();
  const pickables: THREE.Object3D[] = [];
  const built: Built = {
    group,
    pickables,
    cards: [],
    stamps: [],
    tags: [],
    rolls: [],
    envelopes: [],
    notes: [],
    pin: null,
    sheet: new THREE.Mesh(),
    dayPosition: () => null,
    hands: {},
    rackSize: { cols: 0, rows: 0 },
  };
  const add = (o: THREE.Object3D, pickable = true) => {
    group.add(o);
    if (pickable) pickables.push(o);
    return o;
  };
  const missing = (id: StationId, at: THREE.Vector3, rotY = 0) => {
    const s = bench.stations.find((x) => x.id === id)!;
    if (s.available) return false;
    const flag = /--([a-z]+)/.exec(s.missing ?? '')?.[0] ?? '--all';
    const t = tentCard(s.object, id === 'calendar' ? '--detail daily' : flag, id);
    t.position.copy(at);
    t.rotation.y = rotY;
    add(t);
    return true;
  };

  // ── Time-card rack on the wall ──────────────────────────────────────
  const shown = bench.cards.slice(0, RACK_SIZE);
  const cols = Math.max(1, Math.min(PER_ROW, shown.length));
  const rows = shown.length > PER_ROW ? 2 : 1;
  built.rackSize = { cols, rows };
  const pitch = 1.16 * CARD_SCALE;
  const rackW = cols * pitch + 0.5;
  const rack = new THREE.Group();
  const steel = MAT.darkSteel();
  for (let r = 0; r < rows; r++) {
    const y = r === 0 ? 1.0 : 3.9;
    // Pocket front plate covers the lower part of each card.
    const plate = new THREE.Mesh(new THREE.BoxGeometry(rackW, 0.85, 0.05), steel);
    plate.position.set(0, y + 0.42, WALL_Z + 0.36);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(rackW, 0.05, 0.36), steel);
    lip.position.set(0, y, WALL_Z + 0.18);
    rack.add(plate, lip);
    for (let c = 0; c <= cols; c++) {
      const div = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.85, 0.36), steel);
      div.position.set(-rackW / 2 + 0.25 + c * pitch - 0.0, y + 0.42, WALL_Z + 0.18);
      rack.add(div);
    }
    // Numbered strip under each pocket.
    for (let c = 0; c < cols && r * PER_ROW + c < shown.length; c++) {
      const n = new THREE.Mesh(
        new THREE.PlaneGeometry(0.42, 0.16),
        new THREE.MeshStandardMaterial({ map: tex(P.label(String(r * PER_ROW + c + 1).padStart(2, '0'), null, { w: 128, h: 48, size: 34, bg: '#d9cfae' })), roughness: 0.7 }),
      );
      n.position.set(-rackW / 2 + 0.25 + (c + 0.5) * pitch, y + 0.2, WALL_Z + 0.39);
      rack.add(n);
    }
  }
  shadowy(rack);
  group.add(rack);
  shown.forEach((_, i) => {
    const r = Math.floor(i / PER_ROW);
    const c = i % PER_ROW;
    const y = r === 0 ? 1.0 : 3.9;
    const card = timeCard(bench, i);
    card.scale.setScalar(CARD_SCALE);
    card.position.set(-rackW / 2 + 0.25 + (c + 0.5) * pitch, y + 1.02 * CARD_SCALE, WALL_Z + 0.2);
    card.rotation.set(-0.04, 0, 0);
    add(card);
    built.cards.push({ group: card, home: { position: card.position.clone(), rotation: card.rotation.clone(), scale: CARD_SCALE } });
  });
  if (!shown.length) missing('cards', new THREE.Vector3(0, 0, -2.6));

  // ── Blotter calendar ───────────────────────────────────────────────
  const blotterG = new THREE.Group();
  blotterG.position.set(0, 0, 1.45);
  const leather = new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.06, 3.5), std('#1f3a31', 0.55));
  leather.position.y = 0.03;
  blotterG.add(leather);
  if (bench.calendar.length) {
    const { canvas, layout } = P.blotter(bench.calendar);
    const insert = new THREE.Mesh(new THREE.PlaneGeometry(6.6, 3.03), new THREE.MeshStandardMaterial({ map: tex(canvas), roughness: 0.95 }));
    insert.rotation.x = -Math.PI / 2;
    insert.position.y = 0.062;
    blotterG.add(insert);
    built.dayPosition = (index: number) => {
      if (index < 0 || index >= bench.calendar.length) return null;
      const { x, y } = layout.pos(index);
      const s = layout.cell - layout.gap;
      const u = (x + s / 2) / layout.w;
      const v = (y + s / 2) / layout.h;
      return new THREE.Vector3((u - 0.5) * 6.6, 0.062, 1.45 + (v - 0.5) * 3.03);
    };
    tag(insert, { station: 'calendar', label: 'Desk blotter · time logged per UTC day' });
    pickables.push(insert);
    const pin = new THREE.Group();
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.09, 20, 14), MAT.brass());
    head.position.y = 0.32;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.16, 16), MAT.brass());
    neck.position.y = 0.2;
    const needle = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.002, 0.14, 8), MAT.steel());
    needle.position.y = 0.07;
    pin.add(head, neck, needle);
    shadowy(pin);
    pin.visible = false;
    group.add(pin);
    built.pin = pin;
  } else {
    const t = tentCard('Desk blotter', '--detail daily', 'calendar');
    t.position.set(0, 0.06, 1.4);
    blotterG.add(t);
    pickables.push(t);
  }
  const sheet = new THREE.Mesh(
    new THREE.PlaneGeometry(6.7, 3.1),
    new THREE.MeshStandardMaterial({ color: '#ebe1c6', roughness: 0.96, transparent: true, opacity: 0 }),
  );
  sheet.rotation.x = -Math.PI / 2;
  sheet.position.y = 0.07;
  sheet.visible = false;
  blotterG.add(sheet);
  built.sheet = sheet;
  shadowy(blotterG, false, true);
  group.add(blotterG);

  // ── Rubber stamps (tools) ──────────────────────────────────────────
  const stampsAt = new THREE.Vector3(-5.2, 0, -1.9);
  if (!missing('tools', stampsAt) && bench.tools) {
    const tray = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.22, 2.2), MAT.birch());
    tray.position.copy(stampsAt).setY(0.11);
    group.add(shadowy(tray));
    const rows = bench.tools.rows.slice(0, 12);
    const max = Math.max(1, ...rows.map((r) => r.calls));
    rows.forEach((row, i) => {
      const s = new THREE.Group();
      const c = i % 4;
      const r = Math.floor(i / 4);
      s.position.set(stampsAt.x - 1.2 + c * 0.8, 0.22, stampsAt.z - 0.7 + r * 0.7);
      const rubber = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.05, 0.34), MAT.rubber());
      rubber.position.y = 0.025;
      const mountLabel = tex(P.label(row.tool, formatNumber(row.calls), { w: 320, h: 107, size: 44 }));
      const side = MAT.birch();
      const mount = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.2, 0.38), [
        side,
        side,
        side,
        side,
        new THREE.MeshStandardMaterial({ map: mountLabel, roughness: 0.8 }),
        side,
      ]);
      mount.position.y = 0.15;
      const h = 0.22 + 0.85 * Math.sqrt(row.calls / max);
      const walnut = std('#5a321b', 0.38);
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.13, h, 24), walnut);
      neck.position.y = 0.25 + h / 2;
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.19, 28, 18), walnut);
      knob.scale.y = 0.78;
      knob.position.y = 0.25 + h + 0.1;
      s.add(rubber, mount, neck, knob);
      // Red ink on the rubber when Claude flagged errors for this tool.
      if (row.errors) {
        const ink = new THREE.Mesh(new THREE.BoxGeometry(0.57, 0.012, 0.35), std(P.INK.red, 0.4));
        ink.position.y = 0.003;
        s.add(ink);
      }
      shadowy(s);
      tag(s, { station: 'tools', item: i, label: `Stamp · ${row.tool}: ${formatNumber(row.calls)} calls` });
      s.userData.home = s.position.clone();
      add(s);
      built.stamps.push(s);
    });
  }

  // ── Brass skill tags on the wall ───────────────────────────────────
  const tagsAt = new THREE.Vector3(-6.15, 4.5, WALL_Z + 0.06);
  if (!missing('skills', new THREE.Vector3(-6.6, 0, -0.2), 0.2) && bench.skills) {
    const shownTags = bench.skills.rows.slice(0, 9);
    for (let r = 0; r < Math.ceil(shownTags.length / 3); r++) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.12, 0.08), MAT.birch());
      rail.position.copy(tagsAt).setY(tagsAt.y + 0.18 - r * 1.2);
      group.add(shadowy(rail));
    }
    shownTags.forEach((row, i) => {
      const pivot = new THREE.Group();
      const c = i % 3;
      const r = Math.floor(i / 3);
      pivot.position.set(tagsAt.x - 0.68 + c * 0.68, tagsAt.y + 0.1 - r * 1.2, tagsAt.z + 0.08);
      const hook = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 8, 16), MAT.steel());
      const plate = new THREE.Mesh(
        new THREE.BoxGeometry(0.5, 0.75, 0.015),
        [MAT.brass(), MAT.brass(), MAT.brass(), MAT.brass(), new THREE.MeshStandardMaterial({ map: tex(P.brassTag(row.skill, row.uses)), metalness: 0.75, roughness: 0.35 }), MAT.brass()],
      );
      plate.position.y = -0.48;
      pivot.add(hook, plate);
      shadowy(pivot);
      tag(pivot, { station: 'skills', item: i, label: `Brass tag · ${row.skill}: ${formatNumber(row.uses)} uses` });
      add(pivot);
      built.tags.push(pivot);
    });
  }

  // ── Adding-machine rolls (tokens) ──────────────────────────────────
  const rollsAt = new THREE.Vector3(3.9, 0, -1.5);
  if (!missing('tokens', rollsAt.clone().setX(5.4)) && bench.tokens) {
    const rolls = bench.rolls.slice(0, 6);
    let x = rollsAt.x;
    if (!rolls.length) {
      // Token totals without a model split: one plain roll.
      rolls.push({ model: 'all models', assistant: null, share: 1, ...bench.tokens });
    }
    rolls.forEach((roll, i) => {
      const radius = 0.2 + 0.42 * Math.sqrt(roll.share);
      const g = new THREE.Group();
      x += radius;
      g.position.set(x, 0, rollsAt.z + (i % 2) * 0.25);
      x += radius + 0.16;
      const side = new THREE.MeshStandardMaterial({ map: tex(P.rollSide(roll)), roughness: 0.9 });
      const end = new THREE.MeshStandardMaterial({ map: tex(P.rollEnd(roll)), roughness: 0.9 });
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.9, 48), [side, end, end]);
      cyl.position.y = 0.45;
      g.add(cyl);
      const tapeLen = 2.9;
      const tapeGeo = new THREE.PlaneGeometry(0.72, tapeLen);
      tapeGeo.translate(0, -tapeLen / 2, 0);
      const tapeMesh = new THREE.Mesh(tapeGeo, new THREE.MeshStandardMaterial({ map: tex(P.tape(roll)), roughness: 0.9, side: THREE.DoubleSide }));
      tapeMesh.rotation.x = -Math.PI / 2;
      tapeMesh.position.set(0, 0.012, radius - 0.02);
      tapeMesh.scale.y = 0.001;
      tapeMesh.visible = false;
      g.add(tapeMesh);
      shadowy(g);
      tag(g, { station: 'tokens', item: i, label: `Roll · ${roll.model}: ${formatTokens(roll.total)} tokens` });
      add(g);
      built.rolls.push({ group: g, tape: tapeMesh });
    });
  }

  // ── Stopwatch (latency) ────────────────────────────────────────────
  const watchAt = new THREE.Vector3(4.6, 0, 2.6);
  const lat = bench.reports.latency;
  if (!missing('latency', watchAt) && lat) {
    const g = new THREE.Group();
    g.position.copy(watchAt);
    const values = [lat.turn.mean, lat.turn.p90 ?? lat.turn.max, lat.first.mean].filter((v): v is number => v != null);
    const max = P.niceMax(Math.max(10, ...values));
    const unit = max > 300 ? 'minutes' : 'seconds';
    const face = P.dial({ title: 'TURN', unit, max: unit === 'minutes' ? max / 60 : max, ticks: P.dialTicks(unit === 'minutes' ? max / 60 : max), sub: lat.turn.p90 != null ? 'mean · p90 · first reply' : 'mean · max · first reply' });
    const caseM = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.92, 0.24, 64), MAT.steel());
    caseM.position.y = 0.12;
    const dialM = new THREE.Mesh(new THREE.CircleGeometry(0.8, 64), new THREE.MeshStandardMaterial({ map: tex(face), roughness: 0.4 }));
    dialM.rotation.x = -Math.PI / 2;
    dialM.position.y = 0.242;
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.22, 20), MAT.steel());
    crown.rotation.x = Math.PI / 2;
    crown.position.set(0, 0.12, -1.0);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.035, 10, 32), MAT.steel());
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, 0.12, -1.25);
    g.add(caseM, dialM, crown, ring);
    const hand = (value: number | undefined, len: number, width: number, color: string, y: number) => {
      if (value == null) return undefined;
      const pivot = new THREE.Group();
      const m = new THREE.Mesh(new THREE.BoxGeometry(width, 0.012, len), std(color, 0.4, 0.3));
      m.position.z = -len / 2 + 0.06;
      pivot.add(m);
      pivot.position.y = y;
      // Canvas angle 0 points to +x (east); rotate around y accordingly.
      pivot.rotation.y = -P.dialAngle(value, max) - Math.PI / 2;
      g.add(pivot);
      return pivot;
    };
    built.hands.mean = hand(lat.turn.mean, 0.7, 0.04, P.INK.graphite, 0.256);
    built.hands.p90 = hand(lat.turn.p90 ?? lat.turn.max, 0.74, 0.018, P.INK.red, 0.264);
    built.hands.first = hand(lat.first.mean, 0.45, 0.05, P.INK.claude, 0.272);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 16), MAT.brass());
    cap.position.y = 0.28;
    g.add(cap);
    shadowy(g);
    tag(g, { station: 'latency', label: 'Stopwatch · turn and first-response times' });
    add(g);
  }

  // ── Pressure gauge + compaction basket (context) ──────────────────
  const gaugeAt = new THREE.Vector3(6.5, 0, 0.6);
  const ctx = bench.reports.context;
  if (!missing('context', gaugeAt, -0.5) && ctx) {
    const g = new THREE.Group();
    g.position.copy(gaugeAt);
    g.rotation.y = -0.45;
    const pct = ctx.peakUse != null;
    const max = pct ? 100 : P.niceMax(ctx.peak ?? ctx.mean ?? 1);
    const face = P.dial({ title: 'CONTEXT', unit: pct ? '% of window' : 'tokens', max, ticks: P.dialTicks(max), sub: pct ? 'peak · mean' : 'peak · mean size' });
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.9, 16), MAT.brass());
    stem.position.y = 0.45;
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.5, 0.1, 32), MAT.darkSteel());
    foot.position.y = 0.05;
    const head = new THREE.Group();
    head.position.y = 1.55;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 0.28, 64), MAT.brass());
    body.rotation.x = Math.PI / 2;
    const faceM = new THREE.Mesh(new THREE.CircleGeometry(0.64, 64), new THREE.MeshStandardMaterial({ map: tex(face), roughness: 0.35 }));
    faceM.position.z = 0.142;
    const glass = new THREE.Mesh(
      new THREE.CircleGeometry(0.66, 64),
      new THREE.MeshPhysicalMaterial({ transparent: true, opacity: 0.12, roughness: 0.05, metalness: 0, clearcoat: 1 }),
    );
    glass.position.z = 0.2;
    head.add(body, faceM, glass);
    const needle = (value: number | undefined, color: string, len: number, w: number, z: number) => {
      if (value == null) return undefined;
      const pivot = new THREE.Group();
      const m = new THREE.Mesh(new THREE.BoxGeometry(len, w, 0.01), std(color, 0.4));
      m.position.x = len / 2 - 0.06;
      pivot.add(m);
      pivot.position.z = z;
      pivot.rotation.z = -P.dialAngle(value, max);
      head.add(pivot);
      return pivot;
    };
    const peakV = pct ? (ctx.peakUse ?? 0) * 100 : ctx.peak;
    const meanV = pct ? (ctx.meanUse != null ? ctx.meanUse * 100 : undefined) : ctx.mean;
    built.hands.gaugeA = needle(peakV, P.INK.red, 0.56, 0.022, 0.16);
    built.hands.gaugeB = needle(meanV, P.INK.graphite, 0.5, 0.04, 0.17);
    g.add(stem, foot, head);
    shadowy(g);
    tag(g, { station: 'context', label: 'Pressure gauge · context size' });
    add(g);

    // Wire basket of crumpled paper: one ball per compaction (up to 40).
    const basket = new THREE.Group();
    basket.position.set(6.6, 0, 2.75);
    const wire = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.48, 0.9, 18, 4, true),
      new THREE.MeshStandardMaterial({ color: '#2a3033', metalness: 0.8, roughness: 0.4, wireframe: true }),
    );
    wire.position.y = 0.45;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(0.48, 24), MAT.darkSteel());
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.01;
    basket.add(wire, floor);
    const balls = Math.min(40, ctx.compactions);
    const rand = P.rng(ctx.compactions + 3);
    const ballGeo = new THREE.IcosahedronGeometry(0.13, 1);
    const pos = ballGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(pos, i).multiplyScalar(0.78 + rand() * 0.4);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    ballGeo.computeVertexNormals();
    const paperM = std('#ece4cf', 0.95, 0, { flatShading: true });
    for (let i = 0; i < balls; i++) {
      const b = new THREE.Mesh(ballGeo, paperM);
      const layer = Math.floor(i / 9);
      const a = rand() * Math.PI * 2;
      const rr = Math.sqrt(rand()) * 0.34;
      b.position.set(Math.cos(a) * rr, 0.13 + layer * 0.17 + rand() * 0.04, Math.sin(a) * rr);
      b.rotation.set(rand() * 6, rand() * 6, rand() * 6);
      basket.add(b);
    }
    shadowy(basket);
    tag(basket, { station: 'context', label: `Basket · ${formatNumber(ctx.compactions)} compactions` });
    add(basket);
  }

  // ── Paper spike (file edits) ───────────────────────────────────────
  const spikeAt = new THREE.Vector3(-6.5, 0, 0.8);
  const files = bench.reports.files;
  if (!missing('files', spikeAt) && files) {
    const g = new THREE.Group();
    g.position.copy(spikeAt);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.12, 40), MAT.darkSteel());
    base.position.y = 0.06;
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.003, 1.5, 10), MAT.steel());
    rod.position.y = 0.85;
    g.add(base, rod);
    const groups = bench.extensions.length
      ? bench.extensions.slice(0, 8).map((e) => ({ title: e.ext, sub: `${formatNumber(e.edits)} edits` }))
      : [{ title: `${formatNumber(files.edits)} edits`, sub: `+${formatNumber(files.added)} −${formatNumber(files.deleted)}` }];
    const rand = P.rng(files.edits + 1);
    // Oldest at the bottom: the most edited extension sits on top.
    [...groups].reverse().forEach((n, i) => {
      const note = new THREE.Group();
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(0.85, 0.62),
        new THREE.MeshStandardMaterial({ map: tex(P.label(n.title, n.sub, { w: 320, h: 240, size: 64, bg: i % 2 ? '#f1ead6' : '#e8dfc4' })), roughness: 0.92, side: THREE.DoubleSide }),
      );
      m.rotation.x = -Math.PI / 2 + 0.06;
      m.position.set(0.05 - rand() * 0.1, 0, 0.05 - rand() * 0.1);
      note.add(m);
      note.position.y = 0.14 + i * 0.075;
      note.rotation.y = (rand() - 0.5) * 0.9;
      g.add(note);
      built.notes.push(note);
    });
    shadowy(g);
    tag(g, { station: 'files', label: `Paper spike · ${formatNumber(files.edits)} file edits` });
    add(g);
  }

  // ── Dispatch envelopes (subagents) ─────────────────────────────────
  const envAt = new THREE.Vector3(-5.1, 0, 2.75);
  const agents = bench.reports.agents;
  if (!missing('agents', envAt) && agents) {
    const types = agents.types.length ? agents.types.slice(0, 4) : [{ type: 'subagents', spawns: agents.spawns, errors: agents.errors, runs: agents.runs, tokens: agents.tokens }];
    const rand = P.rng(agents.spawns + 11);
    types.forEach((t, i) => {
      const stack = new THREE.Group();
      stack.position.set(envAt.x - 0.6 + (i % 2) * 1.25, 0, envAt.z - 0.45 + Math.floor(i / 2) * 0.95);
      stack.rotation.y = (rand() - 0.5) * 0.25;
      const n = Math.max(1, Math.min(10, Math.round(Math.sqrt(t.spawns))));
      const body = MAT.kraft();
      for (let k = 0; k < n; k++) {
        const top = k === n - 1;
        const mats: THREE.Material[] = [body, body, top ? new THREE.MeshStandardMaterial({ map: tex(P.label(t.type, `${formatNumber(t.spawns)} spawns`, { w: 384, h: 256, size: 56, bg: '#c49c6a' })), roughness: 0.9 }) : body, body, body, body];
        const e = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.03, 0.74), mats);
        e.position.set((rand() - 0.5) * 0.06, 0.016 + k * 0.032, (rand() - 0.5) * 0.06);
        e.rotation.y = (rand() - 0.5) * 0.08;
        stack.add(e);
      }
      // String-and-button closure on the top envelope.
      const button = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 16), std('#7a2f26', 0.6));
      button.position.set(0.38, 0.03 + n * 0.032, -0.22);
      stack.add(button);
      shadowy(stack);
      tag(stack, { station: 'agents', item: i, label: `Envelopes · ${t.type}: ${formatNumber(t.spawns)} spawns` });
      stack.userData.home = stack.position.clone();
      add(stack);
      built.envelopes.push(stack);
    });
  }

  return built;
}

export function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry?.dispose();
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
      mat.dispose();
    }
  });
}
