import { drawLabel } from './cassette-art';
import { formatMinutes } from './display';

const host = document.querySelector<HTMLElement>('#cassette')!;
const face = host.querySelector('canvas')!;
const pen = face.getContext('2d');

let deck: ReturnType<typeof import('./cassette-scene').createDeck> | undefined;
let started = false;
let position = .5;

async function loadDeck() {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true });
  if (!context) return;
  const { createDeck } = await import('./cassette-scene');
  deck = createDeck(host, face, context);
  deck.seek(position, true);
}

export function updateCassette(minutes: number, preset: string) {
  host.hidden = !minutes || !pen?.roundRect;
  if (host.hidden || !pen) return;
  if (!started) {
    started = true;
    void loadDeck().catch(error => console.warn('Using the flat cassette preview.', error));
  }
  pen.clearRect(0, 0, face.width, face.height);
  drawLabel(pen, formatMinutes(minutes), preset === 'all' ? 'ALL TIME' : preset.toUpperCase());
  deck?.refresh();
  seekCassette(.5, true);
}

export function seekCassette(fraction: number, initial: boolean) {
  position = fraction;
  deck?.seek(fraction, initial);
}
