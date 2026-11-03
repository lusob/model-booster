import type { GameDef, GameInstance } from '../game';
import { CH, set } from '../obs';
import { mulberry32, randInt } from '../rng';

export interface SwarmConfig extends Record<string, unknown> {
  alienSpeed: number;
  bombRate: number;
}

interface Shot { x: number; y: number; px: number; py: number }

export const swarmGame: GameDef<SwarmConfig> = {
  id: 'swarm',
  name: 'Swarm',
  color: '#ff4fd8',
  blurb: 'A swarm descends. Shoot them down, dodge their bombs.',
  rules: `Bit is a cannon on the bottom row (y=9), agent channel. left/right move it one column (clamped). up = FIRE. down/noop do nothing.
Aliens (red channel) start as a block of 3 rows x 6 columns at rows 0..2, columns x0..x0+5 (x0 random in 0..4).
Every config.alienSpeed steps the whole block moves one column sideways; when it would leave the grid it instead moves down one row and reverses direction.
FIRE launches a laser (blue channel) at (cannonX, 8) if no laser of Bit's is already in flight ("fire"). The laser moves up one row per step and disappears above row 0.
A laser that meets an alien (before or after moving) destroys both: "hit:alien". When all aliens are gone: "wave:cleared" and a new block appears at the top.
Each step, with probability config.bombRate, a random alien that has no other alien below it drops a bomb (green channel) from the cell below it. Bombs fall one row per step; a bomb that lands on Bit's cell (row 9) -> "died" and the episode ends.
If any alien reaches row 8 -> "invaded" and the episode ends.
Order inside a step: cannon moves / fires, laser moves, aliens move, bombs fall, collisions are checked.
The trail channel marks where every laser, bomb and alien was on the previous step (so motion directions are visible). An episode lasts at most 400 steps.`,
  events: {
    'hit:alien': 'a laser destroyed an alien',
    'wave:cleared': 'every alien in the wave was destroyed (a new wave appears)',
    died: 'a bomb hit Bit (episode ends)',
    invaded: 'the aliens reached row 8 (episode ends)',
    fire: 'Bit fired a laser',
    move: 'the cannon moved',
    tick: 'emitted every step',
  },
  configDoc: {
    alienSpeed: 'integer 1..6; steps between alien moves, lower = faster (default 3)',
    bombRate: 'number 0..0.5; chance per step that an alien drops a bomb (default 0.12)',
  },
  defaultConfig: { alienSpeed: 3, bombRate: 0.12 },
  defaultObjective: { points: { 'hit:alien': 1, 'wave:cleared': 5, died: -10, invaded: -10 } },
  maxSteps: 400,
  parseConfig(raw) {
    const c = { ...this.defaultConfig, ...(raw ?? {}) } as SwarmConfig;
    if (!Number.isInteger(c.alienSpeed) || c.alienSpeed < 1 || c.alienSpeed > 6) throw new Error('swarm.alienSpeed must be an integer 1..6');
    if (typeof c.bombRate !== 'number' || c.bombRate < 0 || c.bombRate > 0.5) throw new Error('swarm.bombRate must be 0..0.5');
    return c;
  },
  create(seed, config): GameInstance {
    const r = mulberry32(seed);
    let cx = randInt(r, 10);
    let aliens = new Set<number>();
    let prevAliens = new Set<number>();
    let adir = 1;
    const wave = () => {
      const x0 = randInt(r, 5);
      aliens = new Set();
      for (let y = 0; y < 3; y++) for (let x = x0; x < x0 + 6; x++) aliens.add(y * 10 + x);
      adir = r() < 0.5 ? -1 : 1;
      prevAliens = new Set(aliens);
    };
    wave();
    let laser: Shot | null = null;
    let bombs: Shot[] = [];

    const g: GameInstance = {
      t: 0,
      step(action) {
        const events = ['tick'];
        g.t++;
        const nx = action === 3 ? cx - 1 : action === 4 ? cx + 1 : cx;
        if (nx >= 0 && nx <= 9 && nx !== cx) {
          cx = nx;
          events.push('move');
        }
        if (action === 1 && !laser) {
          laser = { x: cx, y: 8, px: cx, py: 9 };
          events.push('fire');
        }
        const hitCheck = () => {
          if (laser && aliens.delete(laser.y * 10 + laser.x)) {
            events.push('hit:alien');
            laser = null;
          }
        };
        hitCheck();
        if (laser && laser.py !== 9) {
          laser.px = laser.x;
          laser.py = laser.y;
          laser.y -= 1;
          if (laser.y < 0) laser = null;
        } else if (laser) {
          laser.py = 8.5; // just fired: show it at row 8 this step, start moving next step
        }
        hitCheck();
        // aliens
        prevAliens = new Set(aliens);
        if (g.t % config.alienSpeed === 0 && aliens.size) {
          const xs = [...aliens].map((k) => k % 10);
          const edge = adir > 0 ? Math.max(...xs) === 9 : Math.min(...xs) === 0;
          aliens = new Set([...aliens].map((k) => (edge ? k + 10 : k + adir)));
          if (edge) adir = -adir;
        }
        hitCheck();
        // bombs
        for (const b of bombs) {
          b.px = b.x;
          b.py = b.y;
          b.y += 1;
        }
        let dead = bombs.some((b) => b.y === 9 && b.x === cx);
        bombs = bombs.filter((b) => b.y <= 9 && !(b.y === 9 && b.x === cx));
        if (aliens.size && r() < config.bombRate) {
          const bottoms = [...aliens].filter((k) => !aliens.has(k + 10));
          const k = bottoms[randInt(r, bottoms.length)];
          if (k + 10 < 100) bombs.push({ x: k % 10, y: Math.floor(k / 10) + 1, px: -1, py: -1 });
        }
        if (dead) {
          events.push('died');
          return { events, done: true };
        }
        if ([...aliens].some((k) => k >= 80)) {
          events.push('invaded');
          return { events, done: true };
        }
        if (!aliens.size) {
          events.push('wave:cleared');
          wave();
        }
        return { events, done: g.t >= swarmGame.maxSteps };
      },
      observe(o) {
        o.fill(0);
        set(o, CH.agent, cx, 9);
        for (const k of prevAliens) if (!aliens.has(k)) set(o, CH.trail, k % 10, Math.floor(k / 10));
        for (const k of aliens) set(o, CH.red, k % 10, Math.floor(k / 10));
        if (laser) {
          set(o, CH.blue, laser.x, laser.y);
          if (laser.py >= 0 && laser.py <= 8) set(o, CH.trail, laser.px, laser.py);
        }
        for (const b of bombs) {
          set(o, CH.green, b.x, b.y);
          if (b.py >= 0) set(o, CH.trail, b.px, b.py);
        }
      },
    };
    return g;
  },
};
