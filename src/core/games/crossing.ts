import type { GameDef, GameInstance } from '../game';
import { CH, set } from '../obs';
import { mulberry32, randInt } from '../rng';

export interface CrossingConfig extends Record<string, unknown> {
  traffic: number;
  coins: boolean;
}

const DXY: [number, number][] = [[0, 0], [0, -1], [0, 1], [-1, 0], [1, 0]];

export const crossingGame: GameDef<CrossingConfig> = {
  id: 'crossing',
  name: 'Crossing',
  color: '#ffd23f',
  blurb: 'Eight lanes of traffic. Hop across to the blue finish line.',
  rules: `Row 9 is the start sidewalk, row 0 is the finish line (every cell of row 0 is on the blue channel). Row 5 is a safe median strip (never any cars).
Rows 1-4 and 6-8 are road lanes (7 lanes). Each lane has a direction (left or right, random per episode, neighbouring lanes alternate). Every car moves exactly one column per step.
Cars (red channel) are 1 cell each; lanes wrap around (a car leaving the right edge re-enters on the left). Each lane starts with round(10 * config.traffic) cars at random distinct columns, never more than 6, and never two cars adjacent.
Bit (agent channel) starts on row 9 at a random column and moves one cell per step in 4 directions (clamped to the grid; moving into the border does nothing). noop stays.
Order inside a step: Bit moves; if a car is on Bit's cell -> "squashed". Then cars move; a car moving onto Bit's cell -> "squashed".
"squashed" sends Bit back to the start row (same column) — the episode continues.
Reaching row 0 fires "crossed" and Bit is teleported back to row 9 (random column) to go again.
With config.coins = true, one green coin sits in a random road cell; picking it up fires "coin:green" and it moves elsewhere.
The trail channel marks where each car was on the previous step, so each car's direction is visible.
An episode lasts 200 steps.`,
  events: {
    crossed: 'Bit reached the finish line (row 0)',
    squashed: 'a car hit Bit (Bit goes back to the start row)',
    'coin:green': 'Bit picked up the coin (only with coins=true)',
    advance: 'Bit moved up one row',
    move: 'Bit moved',
    tick: 'emitted every step',
  },
  configDoc: {
    traffic: 'number 0.1..0.5; car density per lane (default 0.2)',
    coins: 'boolean; place a green coin on the road (default false)',
  },
  defaultConfig: { traffic: 0.2, coins: false },
  defaultObjective: { points: { crossed: 10, squashed: -5 } },
  maxSteps: 200,
  parseConfig(raw) {
    const c = { ...this.defaultConfig, ...(raw ?? {}) } as CrossingConfig;
    if (typeof c.traffic !== 'number' || c.traffic < 0.1 || c.traffic > 0.5) throw new Error('crossing.traffic must be 0.1..0.5');
    if (typeof c.coins !== 'boolean') throw new Error('crossing.coins must be boolean');
    return c;
  },
  create(seed, config): GameInstance {
    const r = mulberry32(seed);
    const firstDir = r() < 0.5 ? -1 : 1;
    const lanes = [1, 2, 3, 4, 6, 7, 8].map((y, i) => {
      const dir = i % 2 === 0 ? firstDir : -firstDir;
      const speed = 1;
      const n = Math.min(6, Math.round(10 * config.traffic));
      const cars: number[] = [];
      for (let tries = 0; cars.length < n && tries < 200; tries++) {
        const x = randInt(r, 10);
        if (cars.some((c) => Math.min(Math.abs(c - x), 10 - Math.abs(c - x)) <= 1)) continue;
        cars.push(x);
      }
      return { y, dir, speed, cars, prev: [...cars] };
    });
    let ax = randInt(r, 10), ay = 9;
    const carAt = (x: number, y: number) => lanes.some((l) => l.y === y && l.cars.includes(x));
    let coin = -1;
    const placeCoin = () => {
      for (let tries = 0; tries < 100; tries++) {
        const x = randInt(r, 10), y = 1 + randInt(r, 8);
        if (!carAt(x, y) && !(x === ax && y === ay)) { coin = y * 10 + x; return; }
      }
    };
    if (config.coins) placeCoin();

    const g: GameInstance = {
      t: 0,
      step(action) {
        const events = ['tick'];
        g.t++;
        let squashed = false;
        if (action >= 1 && action <= 4) {
          const nx = Math.max(0, Math.min(9, ax + DXY[action][0])), ny = Math.max(0, Math.min(9, ay + DXY[action][1]));
          if (nx !== ax || ny !== ay) {
            if (ny < ay) events.push('advance');
            ax = nx;
            ay = ny;
            events.push('move');
          }
        }
        if (carAt(ax, ay)) squashed = true;
        for (const lane of lanes) {
          lane.prev = [...lane.cars];
          if (g.t % lane.speed === 0) lane.cars = lane.cars.map((x) => (x + lane.dir + 10) % 10);
        }
        if (!squashed && carAt(ax, ay)) squashed = true;
        if (squashed) {
          events.push('squashed');
          ay = 9;
        } else if (ay === 0) {
          events.push('crossed');
          ay = 9;
          ax = randInt(r, 10);
        }
        if (coin >= 0 && coin === ay * 10 + ax) {
          events.push('coin:green');
          placeCoin();
        }
        return { events, done: g.t >= crossingGame.maxSteps };
      },
      observe(o) {
        o.fill(0);
        for (let x = 0; x < 10; x++) set(o, CH.blue, x, 0);
        for (const lane of lanes) {
          for (const x of lane.cars) set(o, CH.red, x, lane.y);
          for (const x of lane.prev) set(o, CH.trail, x, lane.y);
        }
        if (coin >= 0) set(o, CH.green, coin % 10, Math.floor(coin / 10));
        set(o, CH.agent, ax, ay);
      },
    };
    return g;
  },
};
