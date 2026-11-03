import type { GameDef, GameInstance } from '../game';
import { CH, set } from '../obs';
import { mulberry32, pick, randInt } from '../rng';

type Color = 'red' | 'green' | 'blue';
const COLORS: Color[] = ['red', 'green', 'blue'];
export interface CatchConfig extends Record<string, unknown> {
  colors: Color[];
  balls: number;
}

interface Ball { x: number; y: number; color: Color; px: number; py: number }

export const catchGame: GameDef<CatchConfig> = {
  id: 'catch',
  name: 'Catch',
  color: '#ff8a3d',
  blurb: 'Balls fall from the sky. Slide the paddle under them.',
  rules: `Bit is a 1-cell paddle on the bottom row (y=9), shown on the agent channel.
Only left/right move it (one cell per step, clamped to the grid); up/down/noop do nothing.
Balls spawn on the top row (y=0) at a random column, with a random color from config.colors, and fall exactly one row per step.
When a ball reaches row 9 it is resolved immediately: if it is in the paddle's column it is "caught", otherwise "missed"; either way it disappears.
With balls=1 a new ball spawns right after the previous one is resolved. With balls=2 a second ball spawns once the lowest ball reaches row 5.
Order inside a step: paddle moves first, then every ball falls one row and is resolved.
The trail channel marks where each ball was on the previous step (directly above it).
An episode lasts 200 steps.`,
  events: {
    'caught:red': 'a red ball landed on the paddle',
    'caught:green': 'a green ball landed on the paddle',
    'caught:blue': 'a blue ball landed on the paddle',
    'missed:red': 'a red ball reached the bottom row away from the paddle',
    'missed:green': 'a green ball reached the bottom row away from the paddle',
    'missed:blue': 'a blue ball reached the bottom row away from the paddle',
    move: 'the paddle actually moved this step',
    tick: 'emitted every step',
  },
  configDoc: {
    colors: 'array, subset of ["red","green","blue"]; colors that spawn (default ["red","green"])',
    balls: '1 or 2; max balls falling at once (default 1)',
  },
  defaultConfig: { colors: ['red', 'green'], balls: 1 },
  defaultObjective: {
    points: { 'caught:red': 1, 'caught:green': 1, 'caught:blue': 1, 'missed:red': -1, 'missed:green': -1, 'missed:blue': -1 },
  },
  maxSteps: 200,
  parseConfig(raw) {
    const c = { ...this.defaultConfig, ...(raw ?? {}) } as CatchConfig;
    if (!Array.isArray(c.colors) || c.colors.length === 0 || c.colors.some((x) => !COLORS.includes(x)))
      throw new Error('catch.colors must be a non-empty subset of red/green/blue');
    if (c.balls !== 1 && c.balls !== 2) throw new Error('catch.balls must be 1 or 2');
    return c;
  },
  create(seed, config): GameInstance {
    const r = mulberry32(seed);
    let agent = randInt(r, 10);
    const balls: Ball[] = [];
    const spawn = () => {
      const x = randInt(r, 10);
      balls.push({ x, y: 0, px: x, py: -1, color: pick(r, config.colors) });
    };
    spawn();
    const g: GameInstance = {
      t: 0,
      step(action) {
        const events = ['tick'];
        const nx = action === 3 ? agent - 1 : action === 4 ? agent + 1 : agent;
        if (nx >= 0 && nx <= 9 && nx !== agent) {
          agent = nx;
          events.push('move');
        }
        for (const b of balls) {
          b.px = b.x;
          b.py = b.y;
          b.y += 1;
        }
        for (let i = balls.length - 1; i >= 0; i--) {
          const b = balls[i];
          if (b.y >= 9) {
            events.push(`${b.x === agent ? 'caught' : 'missed'}:${b.color}`);
            balls.splice(i, 1);
          }
        }
        const lowest = balls.reduce((m, b) => Math.max(m, b.y), -1);
        if (balls.length === 0 || (config.balls === 2 && balls.length < 2 && lowest >= 5)) spawn();
        g.t++;
        return { events, done: g.t >= catchGame.maxSteps };
      },
      observe(o) {
        o.fill(0);
        set(o, CH.agent, agent, 9);
        for (const b of balls) {
          set(o, CH[b.color], b.x, b.y);
          if (b.py >= 0) set(o, CH.trail, b.px, b.py);
        }
      },
    };
    return g;
  },
};
