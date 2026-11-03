import type { GameDef, GameInstance } from '../game';
import { CH, set } from '../obs';
import { mulberry32, randInt } from '../rng';

export interface PongConfig extends Record<string, unknown> {
  paddle: number;
}

export const pongGame: GameDef<PongConfig> = {
  id: 'pong',
  name: 'Bounce',
  color: '#8e4ec6',
  blurb: 'A ball ricochets around the box. Keep it in play.',
  rules: `Bit is a horizontal paddle on the bottom row (y=9) of width config.paddle (odd: 1, 3 or 5), drawn on the agent channel. Bit's position is the paddle's centre column c, clamped so the whole paddle fits: c in [h, 9-h] with h = (paddle-1)/2.
Only left/right move the paddle one column per step; up/down/noop do nothing.
One ball (blue channel) moves diagonally with velocity vx = ±1, vy = ±1, one cell per step in each axis.
Ball update each step (after the paddle moves): nx = x + vx; if nx < 0 then nx = 1, vx = +1; if nx > 9 then nx = 8, vx = -1 ("bounce:wall").
ny = y + vy; if ny < 0 then ny = 1, vy = +1 ("bounce:wall").
If ny == 9 (the ball would enter the paddle row): if |nx - c| <= h it bounces ("hit:paddle"): ny = 7, vy = -1. Otherwise "missed:ball" and a new ball spawns at the top row (y=0) at a random column with vy=+1 and random vx.
So the ball is never drawn on row 9; it is "caught" when it would step from row 8 into row 9 at a paddle column.
The trail channel marks where the ball was on the previous step (gives its velocity).
An episode lasts 300 steps.`,
  events: {
    'hit:paddle': 'the ball bounced off the paddle',
    'missed:ball': 'the ball got past the paddle (a new ball spawns at the top)',
    'bounce:wall': 'the ball bounced off a side wall or the ceiling',
    move: 'the paddle moved',
    tick: 'emitted every step',
  },
  configDoc: { paddle: 'paddle width: 1, 3 or 5 (default 3)' },
  defaultConfig: { paddle: 3 },
  defaultObjective: { points: { 'hit:paddle': 1, 'missed:ball': -3 } },
  maxSteps: 300,
  parseConfig(raw) {
    const c = { ...this.defaultConfig, ...(raw ?? {}) } as PongConfig;
    if (![1, 3, 5].includes(c.paddle)) throw new Error('pong.paddle must be 1, 3 or 5');
    return c;
  },
  create(seed, config): GameInstance {
    const r = mulberry32(seed);
    const h = (config.paddle - 1) / 2;
    let c = h + randInt(r, 10 - 2 * h);
    let x = 0, y = 0, vx = 1, vy = 1, px = -1, py = -1;
    const spawn = () => {
      x = randInt(r, 10);
      y = 0;
      vx = r() < 0.5 ? -1 : 1;
      vy = 1;
      px = -1;
      py = -1;
    };
    spawn();
    const g: GameInstance = {
      t: 0,
      step(action) {
        const events = ['tick'];
        const nc = action === 3 ? c - 1 : action === 4 ? c + 1 : c;
        if (nc >= h && nc <= 9 - h && nc !== c) {
          c = nc;
          events.push('move');
        }
        let nx = x + vx, ny = y + vy;
        if (nx < 0) { nx = 1; vx = 1; events.push('bounce:wall'); }
        if (nx > 9) { nx = 8; vx = -1; events.push('bounce:wall'); }
        if (ny < 0) { ny = 1; vy = 1; events.push('bounce:wall'); }
        px = x;
        py = y;
        if (ny === 9) {
          if (Math.abs(nx - c) <= h) {
            events.push('hit:paddle');
            ny = 7;
            vy = -1;
          } else {
            events.push('missed:ball');
            spawn();
            g.t++;
            return { events, done: g.t >= pongGame.maxSteps };
          }
        }
        x = nx;
        y = ny;
        g.t++;
        return { events, done: g.t >= pongGame.maxSteps };
      },
      observe(o) {
        o.fill(0);
        for (let i = c - h; i <= c + h; i++) set(o, CH.agent, i, 9);
        set(o, CH.blue, x, y);
        if (px >= 0) set(o, CH.trail, px, py);
      },
    };
    return g;
  },
};
