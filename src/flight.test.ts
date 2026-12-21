import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flightCity, route, move, look, pickBlock } from './flight.ts';
import { skyline } from './skyline-data.ts';

const towers = Array.from({ length: 192 }, (_, i) => ({
  project: i, name: String(i), date: '', minutes: 192 - i, prompts: 1, parts: [],
  tools: undefined, tokens: undefined, files: undefined,
}));
const city = flightCity(skyline(towers, 'minutes').towers);

test('the entire guided route fits the street on dense and sparse maps', () => {
  for (const n of [1, 4, 192]) {
    const map = flightCity(skyline(towers.slice(0, n), 'minutes', 'log').towers);
    for (let i = 0; i <= 100; i++) {
      const p = route(map, i / 100);
      assert.ok(Math.abs(p.z) < map.limit);
      assert.ok(map.blocks.every(b => Math.abs(b.x - p.x) > b.half + .045));
    }
  }
});

test('manual flight respects walls, rooftop landings, ground and city boundaries', () => {
  const p = { ...route(city, .5), yaw: 0 };
  const wall = move(city, p, 0, 3, 0);
  assert.ok(wall.x < -city.blocks[0].half && wall.x > p.x);
  const roof = move(city, { ...p, y: 6 }, 0, .5, 0);
  assert.ok(Math.abs(roof.x) < 1e-8);
  assert.ok(move(city, roof, 0, 0, -8).y > city.blocks[0].height);
  assert.equal(move(city, p, 0, 0, -5).y, .09);
  assert.equal(move(city, p, 100, 0, 0).z, -city.limit);
  assert.equal(look(p, 0, 30).pitch, 1.5);
});

test('looking and steering use the same heading and only the nearest visible tower is picked', () => {
  const start = { ...route(city, .5), pitch: 0 };
  const right = look(start, Math.PI / 2, 0);
  assert.ok(move(city, right, .05, 0, 0).x > start.x);
  assert.equal(pickBlock(city, start, 0, 0), undefined);
  assert.equal(pickBlock(city, right, 0, 0), 0);
  assert.equal(pickBlock(city, { ...right, y: 9 }, 0, 0), undefined);
});

test('flight uses the same story threshold as orbit and parks remain selectable', () => {
  const values = [1000,10,9].map((minutes,i) => ({...towers[i], minutes}));
  const map = flightCity(skyline(values, 'minutes').towers);
  assert.deepEqual(map.blocks.map(b => b.levels), [100,1,0]);
  const park = map.blocks[2];
  const above = { x:park.x, z:park.z, y:1, pitch:-Math.PI/2, yaw:0 };
  assert.equal(pickBlock(map,above,0,0),2);
});
