import type { GameDef, GameInstance } from '../game';
import { CH, set } from '../obs';
import { mulberry32, randInt } from '../rng';

export interface FlutterConfig extends Record<string, unknown> {
  gap: number;
  coins: boolean;
}

interface Column { x: number; gapTop: number; scored: boolean; coin: boolean }

export const flutterGame: GameDef<FlutterConfig> = {
  id: 'flutter',
  name: 'Flutter',
  color: '#ffa53d',
  blurb: 'Flap through the gaps in the scrolling walls. Gravity never sleeps.',
  rules: `Bit is a little flyer that always stays in column x=2 (agent channel). Each step:
- up = FLAP: Bit rises one row ("flap"). Any other action: gravity pulls Bit down one row.
- Bit cannot go above row 0 (it just stays at row 0). Falling below row 9 -> "crashed" (episode ends).
Walls (wall channel) are full-height columns with a vertical gap of config.gap open rows (gapTop..gapTop+gap-1). Every step all walls scroll one column to the left; walls leave at x<0.
A new wall enters at x=9 every 4 steps (so walls are 4 columns apart). Consecutive gaps differ by at most 2 rows; gapTop is random in [1, 9-gap].
If Bit's cell (after its own move AND after the walls scroll) is a wall cell -> "crashed" (episode ends).
When a wall scrolls past Bit (its column becomes x=1) -> "passed".
With config.coins = true, some gaps contain a green coin (green channel) in the middle of the gap; flying through it -> "coin:green".
The trail channel marks Bit's previous cell (so you can see whether it is rising or falling). An episode lasts at most 300 steps.`,
  events: {
    passed: 'Bit flew through a gap',
    crashed: 'Bit hit a wall or fell off the bottom (episode ends)',
    'coin:green': 'Bit collected a coin in a gap (only with coins=true)',
    flap: 'Bit flapped',
    tick: 'emitted every step Bit is alive',
  },
  configDoc: {
    gap: 'integer 2..5; open rows per wall (default 3)',
    coins: 'boolean; put coins in some gaps (default false)',
  },
  defaultConfig: { gap: 3, coins: false },
  defaultObjective: { points: { passed: 1, crashed: -5 } },
  maxSteps: 300,
  parseConfig(raw) {
    const c = { ...this.defaultConfig, ...(raw ?? {}) } as FlutterConfig;
    if (!Number.isInteger(c.gap) || c.gap < 2 || c.gap > 5) throw new Error('flutter.gap must be an integer 2..5');
    if (typeof c.coins !== 'boolean') throw new Error('flutter.coins must be boolean');
    return c;
  },
  create(seed, config): GameInstance {
    const r = mulberry32(seed);
    const X = 2;
    let y = 3 + randInt(r, 4), py = -1;
    let lastTop = 1 + randInt(r, 9 - config.gap);
    const cols: Column[] = [];
    const spawn = (x: number) => {
      const lo = Math.max(1, lastTop - 2), hi = Math.min(9 - config.gap, lastTop + 2);
      lastTop = lo + randInt(r, hi - lo + 1);
      cols.push({ x, gapTop: lastTop, scored: false, coin: config.coins && r() < 0.5 });
    };
    spawn(7);
    const wallAt = (x: number, yy: number) => cols.some((c) => c.x === x && (yy < c.gapTop || yy >= c.gapTop + config.gap));

    const g: GameInstance = {
      t: 0,
      step(action) {
        const events = ['tick'];
        g.t++;
        py = y;
        if (action === 1) {
          y = Math.max(0, y - 1);
          events.push('flap');
        } else y += 1;
        if (y > 9 || wallAt(X, y)) {
          events.push('crashed');
          return { events, done: true };
        }
        for (const c of cols) c.x -= 1;
        if (g.t % 4 === 0) spawn(9);
        for (let i = cols.length - 1; i >= 0; i--) if (cols[i].x < 0) cols.splice(i, 1);
        if (wallAt(X, y)) {
          events.push('crashed');
          return { events, done: true };
        }
        for (const c of cols) {
          if (c.x === X && c.coin && y === c.gapTop + Math.floor(config.gap / 2)) {
            c.coin = false;
            events.push('coin:green');
          }
          if (c.x === X - 1 && !c.scored) {
            c.scored = true;
            events.push('passed');
          }
        }
        return { events, done: g.t >= flutterGame.maxSteps };
      },
      observe(o) {
        o.fill(0);
        for (const c of cols) {
          for (let yy = 0; yy < 10; yy++) if (yy < c.gapTop || yy >= c.gapTop + config.gap) set(o, CH.wall, c.x, yy);
          if (c.coin) set(o, CH.green, c.x, c.gapTop + Math.floor(config.gap / 2));
        }
        if (py >= 0 && py <= 9) set(o, CH.trail, X, py);
        set(o, CH.agent, X, Math.min(9, y));
      },
    };
    return g;
  },
};
