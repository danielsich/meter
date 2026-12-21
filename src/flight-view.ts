import { flightCity, look, move, pickBlock, route, type City, type Pilot } from './flight';
import { renderer } from './flight-renderer';
import type { Buildings } from './skyline-data';
import './flight.css';

function mapView(canvas: HTMLCanvasElement, city: City, p: Pilot, selected: number) {
  const ctx = canvas.getContext('2d')!;
  const scale = 116 / city.limit;
  ctx.clearRect(0,0,256,256);
  ctx.save();
  ctx.translate(128,128);
  for (const b of city.blocks) {
    const size = scale * b.half;
    ctx.fillStyle = !b.levels ? '#61dc9f' : b.share >= .5 ? '#73d6ff' : '#ffb456';
    ctx.globalAlpha = .4 + .6*b.height/4.2;
    ctx.fillRect(b.x*scale-size, b.z*scale-size, size*2, size*2);
    if (b.index === selected) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.globalAlpha = 1;
      ctx.strokeRect(b.x*scale-size-2, b.z*scale-size-2, size*2+4, size*2+4);
    }
  }
  ctx.globalAlpha = 1;
  ctx.translate(p.x*scale,p.z*scale);
  ctx.rotate(p.yaw);
  ctx.fillStyle = '#ffffff33';
  ctx.beginPath();
  ctx.moveTo(0,0);
  ctx.arc(0,0,65,-2.36,-.78);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = '#080f19';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0,-14);
  ctx.lineTo(9,8);
  ctx.lineTo(0,5);
  ctx.lineTo(-9,8);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

export function fly(towers: Buildings, selected: number, reading: (index: number) => string,
                    select: (index: number) => void) {
  const city = flightCity(towers);
  const dialog = document.createElement('dialog');
  dialog.className = 'flight';
  dialog.setAttribute('aria-label','Fly through the skyline');
  dialog.innerHTML = `
    <canvas class="airspace" tabindex="0" aria-label="Flight controls" aria-describedby="pilot-guide"></canvas>
    <div class="flight-title" aria-live="polite">
      <small></small><strong></strong><span></span>
    </div>
    <div class="flight-actions">
      <button class="tour" type="button">▶ Play tour</button>
      <button class="restart" type="button" aria-label="Reset flight" title="Reset flight (Home)">↺</button>
      <button class="land" type="button" title="Back to Skyline (Esc)">Exit <span aria-hidden="true">×</span></button>
    </div>
    <div class="sight" aria-hidden="true"></div>
    <canvas class="radar" width="256" height="256" aria-hidden="true"></canvas>
    <div class="stick" aria-hidden="true"><i></i></div>
    <div class="altitude">
      <button type="button" data-rise="1" title="Rise (E)" aria-label="Rise">↑</button>
      <button type="button" data-rise="-1" title="Descend (Q)" aria-label="Descend">↓</button>
    </div>
    <div id="pilot-guide">
      <span class="desktop-guide"><b>W A S D</b> Move &nbsp; <b>Q / E</b> Down / up &nbsp; <b>Shift</b> Boost &nbsp; <b>Drag or arrows</b> Look &nbsp; <b>Click or F</b> Inspect</span>
      <span class="touch-guide">Stick to move · Drag to look · Tap to inspect</span>
    </div>
    <p role="alert" hidden>Flight needs WebGL 2. Enable hardware acceleration or try another browser. You can still explore Skyline in orbit view.</p>`;
  const view = dialog.querySelector<HTMLCanvasElement>('.airspace')!;
  const radar = dialog.querySelector<HTMLCanvasElement>('.radar')!;
  const tour = dialog.querySelector<HTMLButtonElement>('.tour')!;
  const stick = dialog.querySelector<HTMLElement>('.stick')!;
  const knob = stick.querySelector('i')!;
  const scene = renderer(view, city);
  const held = new Set<string>();
  let pilot = route(city, 0);
  let frame = 0, last = 0;
  let playing = false, progress = 0;
  let stickId: number | undefined, riseId: number | undefined;
  let strafe = 0, thrust = 0, climb = 0;
  let drag: { id: number; x: number; y: number; moved: boolean } | undefined;
  const observer = new ResizeObserver(queue);
  const events = new AbortController();
  const options = { signal: events.signal };

  function updateTitle() {
    const { info, codexShare } = towers[selected];
    const levels = city.blocks[selected].levels;
    const label = levels ? levels === 1 ? '1 story' : levels + ' stories' : 'Park';
    dialog.querySelector('small')!.textContent = 'Rank ' + (selected+1) + ' / ' + towers.length + ' · ' + label +
      (info.date ? ' · ' + info.date + ' UTC' : '');
    dialog.querySelector('strong')!.textContent = info.name;
    const value = dialog.querySelector<HTMLElement>('.flight-title span')!;
    value.textContent = reading(selected);
    value.style.color = codexShare >= .5 ? 'var(--patina)' : 'var(--accent-hi)';
  }
  function inspect(x: number, y: number) {
    const hit = pickBlock(city, pilot, x, y);
    if (hit === undefined) return;
    selected = hit;
    updateTitle();
    select(hit);
    queue();
  }
  function playback(on: boolean) {
    playing = on;
    tour.textContent = on ? 'Ⅱ Pause' : progress > 0 && progress < 1 ? '▶ Resume' : '▶ Play tour';
  }
  function manual() {
    if (playing || progress) {
      progress = 0;
      playback(false);
    }
  }
  function queue() {
    if (!frame && dialog.open && scene) frame = requestAnimationFrame(draw);
  }
  function draw(now: number) {
    frame = 0;
    const dt = last ? Math.min(.08,(now-last)/1000) : 1/60;
    const key = (k: string) => Number(held.has(k));
    const yaw = key('ArrowRight') - key('ArrowLeft'), pitch = key('ArrowUp') - key('ArrowDown');
    const f = key('w') - key('s') + thrust, r = key('d') - key('a') + strafe;
    const rise = key('e') - key('q') + climb;
    const moving = !!(yaw || pitch || f || r || rise);
    if (moving) {
      manual();
      pilot = look(pilot, yaw*dt*1.65, pitch*dt*1.3);
      const step = dt * (held.has('Shift') ? 4.5 : 1.65) / Math.max(1,Math.hypot(f,r,rise));
      pilot = move(city,pilot,f*step,r*step,rise*step);
    } else if (playing) {
      progress = Math.min(1,progress + dt/(city.length*2.35));
      pilot = route(city, progress);
      if (progress === 1) playback(false);
    }
    scene!.draw(pilot, selected);
    mapView(radar, city, pilot, selected);
    last = moving || playing ? now : 0;
    if (last) queue();
  }
  function releaseStick() {
    stickId = undefined;
    strafe = thrust = 0;
    knob.style.transform = '';
  }
  function stop() {
    releaseStick();
    held.clear();
    drag = undefined;
    climb = 0;
    riseId = undefined;
    playback(false);
    last = 0;
  }
  function reset() {
    progress = 0;
    stop();
    pilot = route(city, 0);
    queue();
  }
  function fail() {
    stop();
    dialog.classList.add('unavailable');
    dialog.querySelector('p')!.hidden = false;
  }
  dialog.querySelector<HTMLButtonElement>('.land')!.onclick = () => dialog.close();
  dialog.querySelector<HTMLButtonElement>('.restart')!.onclick = reset;
  tour.onclick = () => {
    if (progress === 1) progress = 0;
    playback(!playing);
    queue();
  };
  const keyName = (e: KeyboardEvent) => e.key.length === 1 ? e.key.toLowerCase() : e.key;
  dialog.onkeydown = e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const key = keyName(e);
    if (key === 'Home') reset();
    else if (key === 'f') inspect(0,0);
    else if (['w','a','s','d','q','e','Shift','ArrowLeft','ArrowRight','ArrowDown','ArrowUp'].includes(key)) {
      held.add(key);
      queue();
    } else return;
    e.preventDefault();
  };
  dialog.onkeyup = e => { held.delete(keyName(e)); };
  view.onpointerdown = e => {
    if (drag || e.button !== 0) return;
    view.setPointerCapture(e.pointerId);
    drag = { id:e.pointerId, x:e.clientX, y:e.clientY, moved:false };
  };
  view.onpointermove = e => {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = drag.x - e.clientX, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx,dy) < 4) return;
    manual();
    const speed = 1.8 / Math.max(320, view.clientHeight);
    pilot = look(pilot,dx*speed,dy*speed);
    drag = { id:e.pointerId, x:e.clientX, y:e.clientY, moved:true };
    queue();
  };
  view.onpointerup = e => {
    if (!drag || drag.id !== e.pointerId) return;
    if (!drag.moved) {
      const box = view.getBoundingClientRect();
      inspect((2*(e.clientX-box.left)-box.width)/box.height, 1-2*(e.clientY-box.top)/box.height);
    }
    drag = undefined;
  };
  view.onlostpointercapture = e => { if (drag?.id === e.pointerId) drag = undefined; };
  view.onwheel = e => {
    if (e.ctrlKey || !e.deltaY) return;
    e.preventDefault();
    manual();
    const delta = e.deltaY * (e.deltaMode ? 16 : 1);
    pilot = move(city,pilot,Math.max(-.55,Math.min(.55,-delta*.003)),0,0);
    queue();
  };
  function steer(e: PointerEvent) {
    if (stickId !== e.pointerId) return;
    const box = stick.getBoundingClientRect();
    const x = e.clientX-box.left-box.width/2, y = e.clientY-box.top-box.height/2;
    const radius = box.width*.32;
    const size = Math.max(radius,Math.hypot(x,y));
    strafe = x/size;
    thrust = -y/size;
    knob.style.transform = 'translate('+strafe*radius+'px,'+(-thrust*radius)+'px)';
    queue();
  }
  stick.onpointerdown = e => {
    if (stickId !== undefined) return;
    stickId = e.pointerId;
    stick.setPointerCapture(stickId);
    steer(e);
  };
  stick.onpointermove = steer;
  stick.onlostpointercapture = releaseStick;
  dialog.querySelectorAll<HTMLButtonElement>('[data-rise]').forEach(button => {
    const dir = Number(button.dataset.rise);
    button.onpointerdown = e => {
      if (riseId !== undefined) return;
      riseId = e.pointerId;
      button.setPointerCapture(riseId);
      climb = dir;
      queue();
    };
    button.onlostpointercapture = e => {
      if (riseId === e.pointerId) {
        riseId = undefined;
        climb = 0;
      }
    };
    button.onclick = e => {
      if (e.detail === 0) {
        manual();
        pilot = move(city,pilot,0,0,dir*.25);
        queue();
      }
    };
  });

  function dispose() {
    events.abort();
    observer.disconnect();
    cancelAnimationFrame(frame);
    scene?.dispose();
    dialog.remove();
  }
  document.body.append(dialog);
  dialog.showModal();
  dialog.onclose = dispose;
  if (scene) {
    updateTitle();
    window.addEventListener('blur',stop,options);
    document.addEventListener('visibilitychange',stop,options);
    view.addEventListener('webglcontextlost',fail,options);
    observer.observe(view);
    queue();
  } else fail();
  return () => { if (dialog.open) dialog.close(); };
}
