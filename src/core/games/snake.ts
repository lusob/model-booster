import type { GameDef, GameInstance } from '../game';
import { CH, set } from '../obs';
import { mulberry32, randInt } from '../rng';

export interface SnakeConfig extends Record<string, unknown> {
  poison: number;
  startLength: number;
}

const DXY: [number, number][] = [[0, 0], [0, -1], [0, 1], [-1, 0], [1, 0]];

export const snakeGame: GameDef<SnakeConfig> = {
  id: 'snake',
  name: 'Snake',
  color: '#2ad4a7',
  blurb: 'Eat apples, grow longer, never bite yourself.',
  rules: `Bit is a snake on an open 10x10 field (no inner walls; leaving the grid is deadly).
The snake's HEAD is on the agent channel; every BODY segment (including the tail) is on the wall channel. The trail channel marks the segment right behind the head (the neck), so (head - neck) is the current heading.
The snake always moves one cell per step. up/down/left/right turn it to that direction; noop keeps going straight. Turning straight back into the neck is ignored (it keeps going straight).
If the new head cell is outside the grid or on a body segment -> "died" and the episode ends. (The tail cell is safe to enter, because the tail moves away on the same step, unless the snake is growing.)
Green apples (green channel, exactly one at a time): eating one fires "ate:green", the snake grows by 1, and a new apple appears on a random free cell.
With config.poison > 0, that many red berries (red channel) lie on free cells: eating one fires "ate:red", the snake shrinks by 1 (never below 2) and the berry respawns elsewhere.
The snake starts with config.startLength segments, horizontal, in a random row. An episode lasts at most 300 steps.`,
  events: {
    'ate:green': 'the snake ate an apple and grew',
    'ate:red': 'the snake ate a poison berry and shrank (only with poison > 0)',
    died: 'the snake hit the border or its own body (episode ends)',
    turn: 'the snake changed direction',
    tick: 'emitted every step the snake is alive',
  },
  configDoc: {
    poison: 'integer 0..4; red poison berries on the field (default 0)',
    startLength: 'integer 2..6; initial length (default 3)',
  },
  defaultConfig: { poison: 0, startLength: 3 },
  defaultObjective: { points: { 'ate:green': 1, died: -5 } },
  maxSteps: 300,
  parseConfig(raw) {
    const c = { ...this.defaultConfig, ...(raw ?? {}) } as SnakeConfig;
    if (!Number.isInteger(c.poison) || c.poison < 0 || c.poison > 4) throw new Error('snake.poison must be an integer 0..4');
    if (!Number.isInteger(c.startLength) || c.startLength < 2 || c.startLength > 6) throw new Error('snake.startLength must be an integer 2..6');
    return c;
  },
  create(seed, config): GameInstance {
    const r = mulberry32(seed);
    const y0 = randInt(r, 10);
    const goRight = r() < 0.5;
    // body[0] = head
    const body: [number, number][] = [];
    for (let i = 0; i < config.startLength; i++) body.push(goRight ? [config.startLength - 1 - i, y0] : [10 - config.startLength + i, y0]);
    let dir = goRight ? 4 : 3;
    const key = (x: number, y: number) => y * 10 + x;
    let apple = -1;
    const poison = new Set<number>();
    const occupied = (k: number) => body.some(([x, y]) => key(x, y) === k) || k === apple || poison.has(k);
    const free = () => {
      for (let tries = 0; tries < 300; tries++) {
        const k = randInt(r, 100);
        if (!occupied(k)) return k;
      }
      return -1;
    };
    apple = free();
    for (let i = 0; i < config.poison; i++) poison.add(free());

    const g: GameInstance = {
      t: 0,
      step(action) {
        const events = ['tick'];
        if (action >= 1 && action <= 4 && action !== dir) {
          const [hx, hy] = body[0], [nx, ny] = body[1];
          const back = hx + DXY[action][0] === nx && hy + DXY[action][1] === ny;
          if (!back) {
            dir = action;
            events.push('turn');
          }
        }
        const [hx, hy] = body[0];
        const x = hx + DXY[dir][0], y = hy + DXY[dir][1];
        g.t++;
        const k = key(x, y);
        const grow = k === apple;
        const hitsBody = body.some(([bx, by], i) => bx === x && by === y && (grow || i < body.length - 1));
        if (x < 0 || y < 0 || x > 9 || y > 9 || hitsBody) {
          events.push('died');
          return { events, done: true };
        }
        body.unshift([x, y]);
        if (grow) {
          events.push('ate:green');
          apple = free();
        } else body.pop();
        if (poison.has(k)) {
          events.push('ate:red');
          poison.delete(k);
          if (body.length > 2) body.pop();
          poison.add(free());
        }
        return { events, done: g.t >= snakeGame.maxSteps };
      },
      observe(o) {
        o.fill(0);
        body.forEach(([x, y], i) => set(o, i === 0 ? CH.agent : CH.wall, x, y));
        set(o, CH.trail, body[1][0], body[1][1]);
        if (apple >= 0) set(o, CH.green, apple % 10, Math.floor(apple / 10));
        for (const p of poison) if (p >= 0) set(o, CH.red, p % 10, Math.floor(p / 10));
      },
    };
    return g;
  },
};
