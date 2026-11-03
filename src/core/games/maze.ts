import type { GameDef, GameInstance } from '../game';
import { CH, set } from '../obs';
import { mulberry32, randInt } from '../rng';

export interface MazeConfig extends Record<string, unknown> {
  coins: number;
  loops: number;
}

const DIRS: [number, number][] = [[0, 0], [0, -1], [0, 1], [-1, 0], [1, 0]];

export const mazeGame: GameDef<MazeConfig> = {
  id: 'maze',
  name: 'Maze',
  color: '#3e9bff',
  blurb: 'A fresh maze every time. Find the blue exit.',
  rules: `The maze is a 5x5 grid of rooms. Rooms sit on even coordinates (x,y in {0,2,4,6,8}).
Odd coordinates between two rooms are either open floor or a wall (wall channel). Cells with both coordinates odd, and the whole row y=9 and column x=9, are always walls.
The maze is a random perfect maze (exactly one path between any two rooms) unless config.loops > 0, which knocks out that many extra walls.
Bit (agent channel) always stands in a room. up/down/left/right try to move to the neighbouring room 2 cells away: if the cell in between is open, Bit jumps 2 cells; if it is a wall, Bit stays put and "bump:wall" fires. noop does nothing.
The exit (blue channel) is a random room at least 4 rooms away (in path length) from Bit's start. Entering it fires "reached:goal" and ends the episode.
With config.coins > 0, that many green coins sit in other random rooms; entering a coin room collects it ("coin:green").
The trail channel marks the room Bit occupied before its last successful move (empty at the start); together with the agent channel this gives Bit's heading.
An episode lasts at most 120 steps.`,
  events: {
    'reached:goal': 'Bit entered the blue exit room (episode ends)',
    'bump:wall': 'Bit tried to move through a wall',
    'coin:green': 'Bit collected a green coin',
    move: 'Bit moved to another room',
    tick: 'emitted every step',
  },
  configDoc: {
    coins: 'integer 0..6; green coins placed in rooms (default 0)',
    loops: 'integer 0..8; extra walls removed to create loops (default 0)',
  },
  defaultConfig: { coins: 0, loops: 0 },
  defaultObjective: { points: { 'reached:goal': 100, tick: -1 } },
  maxSteps: 120,
  parseConfig(raw) {
    const c = { ...this.defaultConfig, ...(raw ?? {}) } as MazeConfig;
    if (!Number.isInteger(c.coins) || c.coins < 0 || c.coins > 6) throw new Error('maze.coins must be an integer 0..6');
    if (!Number.isInteger(c.loops) || c.loops < 0 || c.loops > 8) throw new Error('maze.loops must be an integer 0..8');
    return c;
  },
  create(seed, config): GameInstance {
    const r = mulberry32(seed);
    // wall grid 10x10: true = wall
    const wall: boolean[] = new Array(100).fill(true);
    const W = (x: number, y: number) => x < 0 || y < 0 || x > 9 || y > 9 || wall[y * 10 + x];
    const open = (x: number, y: number) => (wall[y * 10 + x] = false);
    // DFS carve on 5x5 rooms
    const seen = new Set<number>();
    const stack: [number, number][] = [[randInt(r, 5), randInt(r, 5)]];
    seen.add(stack[0][1] * 5 + stack[0][0]);
    open(stack[0][0] * 2, stack[0][1] * 2);
    while (stack.length) {
      const [cx, cy] = stack[stack.length - 1];
      const nbrs = [[1, 0], [-1, 0], [0, 1], [0, -1]]
        .map(([dx, dy]) => [cx + dx, cy + dy, dx, dy])
        .filter(([nx, ny]) => nx >= 0 && ny >= 0 && nx < 5 && ny < 5 && !seen.has(ny * 5 + nx));
      if (!nbrs.length) {
        stack.pop();
        continue;
      }
      const [nx, ny, dx, dy] = nbrs[randInt(r, nbrs.length)];
      open(cx * 2 + dx, cy * 2 + dy);
      open(nx * 2, ny * 2);
      seen.add(ny * 5 + nx);
      stack.push([nx, ny]);
    }
    for (let i = 0; i < config.loops; i++) {
      for (let tries = 0; tries < 30; tries++) {
        const x = randInt(r, 9), y = randInt(r, 9);
        if ((x + y) % 2 === 1 && W(x, y)) {
          open(x, y);
          break;
        }
      }
    }
    // BFS distances in rooms
    const bfs = (sx: number, sy: number) => {
      const d = new Map<number, number>([[sy * 10 + sx, 0]]);
      const q = [[sx, sy]];
      while (q.length) {
        const [x, y] = q.shift()!;
        for (const [dx, dy] of DIRS.slice(1)) {
          if (W(x + dx, y + dy)) continue;
          const nx = x + 2 * dx, ny = y + 2 * dy;
          if (nx > 8 || ny > 8 || nx < 0 || ny < 0 || d.has(ny * 10 + nx)) continue;
          d.set(ny * 10 + nx, d.get(y * 10 + x)! + 1);
          q.push([nx, ny]);
        }
      }
      return d;
    };
    let ax = randInt(r, 5) * 2, ay = randInt(r, 5) * 2;
    const dist = bfs(ax, ay);
    const far = [...dist.entries()].filter(([, d]) => d >= 4).map(([k]) => k);
    const goalKey = far.length ? far[randInt(r, far.length)] : [...dist.keys()].pop()!;
    const gx = goalKey % 10, gy = Math.floor(goalKey / 10);
    const coins = new Set<number>();
    const rooms = [...dist.keys()].filter((k) => k !== goalKey && k !== ay * 10 + ax);
    while (coins.size < Math.min(config.coins, rooms.length)) coins.add(rooms[randInt(r, rooms.length)]);
    let px = -1, py = -1;

    const g: GameInstance = {
      t: 0,
      step(action) {
        const events = ['tick'];
        if (action >= 1 && action <= 4) {
          const [dx, dy] = DIRS[action];
          if (W(ax + dx, ay + dy) || ax + 2 * dx > 8 || ay + 2 * dy > 8) events.push('bump:wall');
          else {
            px = ax;
            py = ay;
            ax += 2 * dx;
            ay += 2 * dy;
            events.push('move');
            const k = ay * 10 + ax;
            if (coins.delete(k)) events.push('coin:green');
          }
        }
        g.t++;
        if (ax === gx && ay === gy) {
          events.push('reached:goal');
          return { events, done: true };
        }
        return { events, done: g.t >= mazeGame.maxSteps };
      },
      observe(o) {
        o.fill(0);
        for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) if (W(x, y)) set(o, CH.wall, x, y);
        set(o, CH.blue, gx, gy);
        for (const k of coins) set(o, CH.green, k % 10, Math.floor(k / 10));
        set(o, CH.agent, ax, ay);
        if (px >= 0) set(o, CH.trail, px, py);
      },
    };
    return g;
  },
};
