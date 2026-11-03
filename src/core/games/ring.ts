import type { GameDef, GameInstance } from '../game';
import { CH, set } from '../obs';
import { mulberry32, randInt } from '../rng';

export interface RingConfig extends Record<string, unknown> {
  speed: number;
  windup: number;
}

const DXY: [number, number][] = [[0, 0], [0, -1], [0, 1], [-1, 0], [1, 0]];

export const ringGame: GameDef<RingConfig> = {
  id: 'ring',
  name: 'Ring',
  color: '#c6f24e',
  blurb: 'A boxing bout. Slip the telegraphed punch, then counter.',
  rules: `A boxing ring: the border cells (row 0, row 9, column 0, column 9) are ropes (wall channel). Fighters move inside the 8x8 area 1..8.
Bit (agent channel) moves one cell per step in 4 directions; moving into a rope does nothing. Moving INTO the opponent's cell is a punch (Bit stays put).
The opponent (red channel) follows this script:
- GUARD: every config.speed steps it steps one cell toward Bit (larger axis gap first). If it is orthogonally adjacent to Bit at the end of a step, it starts a WIND-UP.
- WIND-UP: it marks the cell Bit is standing on with a glove (blue channel) and waits config.windup steps. Then it punches that glove cell: if Bit is still on it -> "hit:bit" and it returns to GUARD; otherwise "whiff" and it becomes OPEN.
- OPEN: after a whiff it is off balance for 3 steps: it does not move, and its cell is ALSO marked on the green channel. Then it returns to GUARD.
Bit's punches: a punch while the opponent is OPEN lands: "hit:opponent", and the opponent is knocked back one cell (if there is room) and returns to GUARD.
A punch while it is in GUARD or WIND-UP is "blocked". So the winning rhythm is: step off the glove, then counter while it is open.
Order inside a step: Bit moves / punches; then the opponent acts.
After 5 "hit:opponent" -> "ko" and a fresh opponent appears in a random far corner. After Bit takes 5 hits -> "knocked:out" and the episode ends.
The trail channel marks the opponent's previous cell. An episode lasts at most 300 steps.`,
  events: {
    'hit:opponent': 'Bit landed a punch while the opponent was open',
    blocked: 'Bit punched while the opponent was guarding or winding up',
    'hit:bit': 'the opponent landed a punch on Bit',
    whiff: 'the opponent punched an empty glove cell (Bit dodged; the opponent is now open)',
    ko: 'Bit knocked the opponent out (a new one appears)',
    'knocked:out': 'Bit took 5 hits (episode ends)',
    move: 'Bit moved',
    tick: 'emitted every step',
  },
  configDoc: {
    speed: 'integer 1..3; steps between opponent moves while guarding (default 2)',
    windup: 'integer 1..3; steps between marking the glove cell and punching (default 2)',
  },
  defaultConfig: { speed: 2, windup: 2 },
  defaultObjective: { points: { 'hit:opponent': 2, 'hit:bit': -2, ko: 10, 'knocked:out': -10 } },
  maxSteps: 300,
  parseConfig(raw) {
    const c = { ...this.defaultConfig, ...(raw ?? {}) } as RingConfig;
    if (!Number.isInteger(c.speed) || c.speed < 1 || c.speed > 3) throw new Error('ring.speed must be an integer 1..3');
    if (!Number.isInteger(c.windup) || c.windup < 1 || c.windup > 3) throw new Error('ring.windup must be an integer 1..3');
    return c;
  },
  create(seed, config): GameInstance {
    const r = mulberry32(seed);
    const inside = (x: number, y: number) => x >= 1 && x <= 8 && y >= 1 && y <= 8;
    let bx = 1 + randInt(r, 8), by = 1 + randInt(r, 8);
    let ox = 0, oy = 0, pox = -1, poy = -1;
    const corner = () => {
      const c = [[1, 1], [8, 1], [1, 8], [8, 8]].sort((a, b) => Math.abs(b[0] - bx) + Math.abs(b[1] - by) - (Math.abs(a[0] - bx) + Math.abs(a[1] - by)));
      [ox, oy] = c[randInt(r, 2)];
      pox = poy = -1;
    };
    corner();
    let state: 'guard' | 'windup' | 'open' = 'guard';
    let glove: [number, number] = [0, 0];
    let timer = 0, landed = 0, taken = 0;
    const adjacent = () => Math.abs(ox - bx) + Math.abs(oy - by) === 1;

    const g: GameInstance = {
      t: 0,
      step(action) {
        const events = ['tick'];
        g.t++;
        pox = ox;
        poy = oy;
        if (action >= 1 && action <= 4) {
          const nx = bx + DXY[action][0], ny = by + DXY[action][1];
          if (nx === ox && ny === oy) {
            if (state === 'open') {
              events.push('hit:opponent');
              landed++;
              state = 'guard';
              timer = 0;
              const kx = ox + DXY[action][0], ky = oy + DXY[action][1];
              if (inside(kx, ky)) { ox = kx; oy = ky; }
              if (landed >= 5) {
                events.push('ko');
                landed = 0;
                corner();
              }
            } else events.push('blocked');
          } else if (inside(nx, ny)) {
            bx = nx;
            by = ny;
            events.push('move');
          }
        }
        if (!events.includes('hit:opponent')) {
          if (state === 'windup') {
            if (--timer <= 0) {
              if (bx === glove[0] && by === glove[1]) {
                events.push('hit:bit');
                taken++;
                state = 'guard';
                timer = 0;
              } else {
                events.push('whiff');
                state = 'open';
                timer = 3;
              }
            }
          } else if (state === 'open') {
            if (--timer <= 0) state = 'guard';
          } else {
            timer++;
            if (!adjacent() && timer >= config.speed) {
              timer = 0;
              const dx = bx - ox, dy = by - oy;
              const stepX = Math.abs(dx) >= Math.abs(dy) && dx !== 0;
              const nx = ox + (stepX ? Math.sign(dx) : 0), ny = oy + (stepX ? 0 : Math.sign(dy));
              if (!(nx === bx && ny === by)) { ox = nx; oy = ny; }
            }
            if (adjacent()) {
              state = 'windup';
              glove = [bx, by];
              timer = config.windup;
            }
          }
        }
        if (taken >= 5) {
          events.push('knocked:out');
          return { events, done: true };
        }
        return { events, done: g.t >= ringGame.maxSteps };
      },
      observe(o) {
        o.fill(0);
        for (let i = 0; i < 10; i++) {
          set(o, CH.wall, i, 0); set(o, CH.wall, i, 9); set(o, CH.wall, 0, i); set(o, CH.wall, 9, i);
        }
        if (pox >= 0 && (pox !== ox || poy !== oy)) set(o, CH.trail, pox, poy);
        set(o, CH.red, ox, oy);
        if (state === 'windup') set(o, CH.blue, glove[0], glove[1]);
        if (state === 'open') set(o, CH.green, ox, oy);
        set(o, CH.agent, bx, by);
      },
    };
    return g;
  },
};
