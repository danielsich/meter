import {
  BoxGeometry, CanvasTexture, DirectionalLight, Group, HemisphereLight, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry,
  RingGeometry, Scene, SRGBColorSpace, TorusGeometry, WebGLRenderer,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export function createDeck(host: HTMLElement, face: HTMLCanvasElement, context: WebGL2RenderingContext) {
  const renderer = new WebGLRenderer({ canvas: context.canvas as HTMLCanvasElement, context, alpha: true, antialias: true });
  const scene = new Scene();
  const camera = new PerspectiveCamera(25, 1.55, 1000, 4000);
  camera.position.z = 2490;
  const deck = new Group();
  scene.add(deck);
  const key = new DirectionalLight(0xfffaff, 2.3);
  key.position.set(-2, 4, 3);
  const rim = new DirectionalLight(0x739aff, 3);
  rim.position.set(1, -2, -1);
  scene.add(key, rim, new HemisphereLight(0xeef4ff, 0x929fca, 1.6));

  // Model units match the printed plate so the hubs stay aligned at any tilt.
  const metal = new MeshStandardMaterial({ color: 0xb9c7e0, metalness: .36, roughness: .32 });
  const polymer = new MeshStandardMaterial({ color: 0x222944, roughness: .55 });
  const nylon = new MeshStandardMaterial({ color: 0xf2f5ff });
  const shell = new RoundedBoxGeometry(1224, 774, 61, 4, 26);
  for (const z of [-35, 35]) {
    const half = new Mesh(shell, metal);
    half.position.z = z;
    deck.add(half);
  }
  deck.add(new Mesh(new RoundedBoxGeometry(1216, 766, 24, 2, 12), polymer));
  const map = new CanvasTexture(face);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const plate = new Mesh(new PlaneGeometry(1200, 750), new MeshBasicMaterial({ map, alphaTest: .5 }));
  plate.position.z = 66;
  deck.add(plate);

  const hub = new Group();
  hub.add(new Mesh(new TorusGeometry(91, 6, 12, 72), metal));
  hub.add(new Mesh(new RingGeometry(56, 81, 64), nylon));
  const cog = new BoxGeometry(22, 18, 12);
  for (let i = 0; i < 6; i++) {
    const angle = i * Math.PI / 3;
    const tooth = new Mesh(cog, nylon);
    tooth.rotation.z = angle;
    tooth.position.set(51 * Math.cos(angle), 51 * Math.sin(angle), 0);
    hub.add(tooth);
  }
  const reels = [-265, 265].map(x => {
    const reel = hub.clone();
    reel.position.set(x, 7, 73);
    deck.add(reel);
    return reel;
  });

  const indicator = new Mesh(new BoxGeometry(10, 98, 4), new MeshBasicMaterial({ color: 0x2545d4 }));
  indicator.position.set(0, 7, 69);
  deck.add(indicator);

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let x = 0, y = 0, position = .5;
  let targetX = 0, targetY = 0, targetPosition = .5;
  let frame = 0;

  // Draw only until the deck settles, including after a resize or filter change.
  function draw() {
    frame = 0;
    if (host.hidden || context.isContextLost()) return;
    const ease = motion.matches ? 1 : .16;
    x += (targetX - x) * ease;
    y += (targetY - y) * ease;
    position += (targetPosition - position) * ease;
    deck.rotation.set(-.32 - y * .38, -.28 + x * .55, .15);
    reels[0].rotation.z = -position * 15;
    reels[1].rotation.z = -position * 15 + .35;
    indicator.position.x = 200 * (position - .5);
    renderer.render(scene, camera);
    face.hidden = true;
    if (Math.abs(targetX - x) + Math.abs(targetY - y) + Math.abs(targetPosition - position) > .001) schedule();
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(draw);
  }
  function resize() {
    if (!host.clientWidth) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(host.clientWidth, host.clientHeight, false);
    schedule();
  }
  function reset() {
    targetX = targetY = 0;
    schedule();
  }
  host.onpointermove = event => {
    if (motion.matches || event.pointerType === 'touch') return;
    const rect = host.getBoundingClientRect();
    targetX = (event.clientX - rect.left) / rect.width - .5;
    targetY = (event.clientY - rect.top) / rect.height - .5;
    schedule();
  };
  host.onpointerleave = reset;
  motion.addEventListener('change', reset);
  renderer.domElement.addEventListener('webglcontextlost', () => { face.hidden = false; });
  renderer.domElement.addEventListener('webglcontextrestored', resize);
  host.append(renderer.domElement);
  new ResizeObserver(resize).observe(host);
  resize();

  return {
    refresh() {
      map.needsUpdate = true;
      schedule();
    },
    seek(value: number, immediate: boolean) {
      targetPosition = value;
      if (immediate) position = value;
      schedule();
    },
  };
}
