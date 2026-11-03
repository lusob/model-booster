import type { GameDef, GameInstance } from '../game';
import { CH, set } from '../obs';
import { mulberry32, randInt } from '../rng';

type Color = 'red' | 'green' | 'blue';
export interface CollectorConfig extends Record<string, unknown> {
  greens: number;
  reds: number;
  blues: number;
}

const DXY: [number, number][] = [[0, 0], [0, -1], [0, 1], [-1, 0], [1, 0]];

export const collectorGame: GameDef<CollectorConfig> = {
  id: 'collector',
  name: 'Collector',
  color: '#30a46c',
  blurb: 'An open field of snacks. Green is tasty, red is poison.',
  rules: `An open 10x10 field with no walls. Bit (agent channel) is one cell and moves one cell per step in any of the 4 directions; moving into the border fires "bump:wall" and Bit stays put. noop stays.
config.greens / reds / blues items (on the green / red / blue channels) lie on random free cells. Items never move.
When Bit steps onto an item it is picked up ("picked:<color>") and a new item of the same color appears on a random free cell at least 3 cells (Manhattan) away from Bit.
The trail channel marks Bit's cell before its last successful move (empty at the start).
An episode lasts 150 steps.`,
  events: {
    'picked:green': 'Bit stepped on a green item',
    'picked:red': 'Bit stepped on a red item',
    'picked:blue': 'Bit stepped on a blue item',
    'bump:wall': 'Bit tried to leave the field',
    move: 'Bit moved',
    tick: 'emitted every step',
  },
  configDoc: {
    greens: 'integer 0..8 (default 3)',
    reds: 'integer 0..8 (default 3)',
    blues: 'integer 0..8 (default 0)',
  },
  defaultConfig: { greens: 3, reds: 3, blues: 0 },
  defaultObjective: { points: { 'picked:green': 1, 'picked:red': -1, 'picked:blue': 0 } },
  maxSteps: 150,
  parseConfig(raw) {
    const c = { ...this.defaultConfig, ...(raw ?? {}) } as CollectorConfig;
    for (const k of ['greens', 'reds', 'blues'] as const)
      if (!Number.isInteger(c[k]) || c[k] < 0 || c[k] > 8) throw new Error(`collector.${k} must be an integer 0..8`);
    if (c.greens + c.reds + c.blues === 0) throw new Error('collector needs at least one item');
    return c;
  },
  create(seed, config): GameInstance {
    const r = mulberry32(seed);
    let ax = randInt(r, 10), ay = randInt(r, 10), px = -1, py = -1;
    const items = new Map<number, Color>();
    const place = (color: Color, minDist: number) => {
      for (let tries = 0; tries < 200; tries++) {
        const x = randInt(r, 10), y = randInt(r, 10);
        const k = y * 10 + x;
        if (items.has(k) || Math.abs(x - ax) + Math.abs(y - ay) < minDist) continue;
        items.set(k, color);
        return;
      }
    };
    for (const [color, n] of [['green', config.greens], ['red', config.reds], ['blue', config.blues]] as [Color, number][])
      for (let i = 0; i < n; i++) place(color, 2);

    const g: GameInstance = {
      t: 0,
      step(action) {
        const events = ['tick'];
        if (action >= 1 && action <= 4) {
          const nx = ax + DXY[action][0], ny = ay + DXY[action][1];
          if (nx < 0 || ny < 0 || nx > 9 || ny > 9) events.push('bump:wall');
          else {
            px = ax;
            py = ay;
            ax = nx;
            ay = ny;
            events.push('move');
            const k = ay * 10 + ax;
            const c = items.get(k);
            if (c) {
              items.delete(k);
              events.push(`picked:${c}`);
              place(c, 3);
            }
          }
        }
        g.t++;
        return { events, done: g.t >= collectorGame.maxSteps };
      },
      observe(o) {
        o.fill(0);
        for (const [k, c] of items) set(o, CH[c], k % 10, Math.floor(k / 10));
        set(o, CH.agent, ax, ay);
        if (px >= 0) set(o, CH.trail, px, py);
      },
    };
    return g;
  },
};
