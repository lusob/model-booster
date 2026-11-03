import type { GameDef, GameInstance } from '../game';
import { CH, set } from '../obs';
import { mulberry32, randInt } from '../rng';

export interface DodgeConfig extends Record<string, unknown> {
  rockRate: number;
  coins: boolean;
}

interface Thing { x: number; y: number; px: number; py: number; kind: 'rock' | 'coin' }

export const dodgeGame: GameDef<DodgeConfig> = {
  id: 'dodge',
  name: 'Dodge',
  color: '#e5484d',
  blurb: 'Red rocks rain down. Stay alive as long as you can.',
  rules: `Bit is a 1-cell runner on the bottom row (y=9), shown on the agent channel.
Only left/right move it one cell (clamped to the grid); up/down/noop do nothing.
Red rocks (red channel) spawn on the top row and fall one row per step. Each step a rock spawns with probability rockRate * (1 + t/300) at a random column (never on top of another top-row object).
If config.coins is true, green coins (green channel) also spawn with probability 0.15 per step and fall the same way.
Order inside a step: Bit moves first. If Bit's new cell holds a rock -> "died". Then every object falls one row; a rock falling onto Bit's cell -> "died"; a coin falling onto Bit's cell -> "coin:green" (coin disappears).
Objects leaving the bottom are removed; each rock that leaves without hitting Bit emits "dodged".
"died" ends the episode. Otherwise an episode lasts 300 steps.
The trail channel marks where each falling object was on the previous step.`,
  events: {
    died: 'a rock hit Bit (episode ends)',
    dodged: 'a rock left the screen without hitting Bit',
    'coin:green': 'Bit caught a falling green coin (only when coins=true)',
    move: 'Bit actually moved this step',
    tick: 'emitted every step Bit is alive',
  },
  configDoc: {
    rockRate: 'number 0.05..0.9; base rock spawn probability per step (default 0.45)',
    coins: 'boolean; also drop green coins (default false)',
  },
  defaultConfig: { rockRate: 0.45, coins: false },
  defaultObjective: { points: { tick: 1, died: -50 } },
  maxSteps: 300,
  parseConfig(raw) {
    const c = { ...this.defaultConfig, ...(raw ?? {}) } as DodgeConfig;
    if (typeof c.rockRate !== 'number' || c.rockRate < 0.05 || c.rockRate > 0.9) throw new Error('dodge.rockRate must be 0.05..0.9');
    if (typeof c.coins !== 'boolean') throw new Error('dodge.coins must be boolean');
    return c;
  },
  create(seed, config): GameInstance {
    const r = mulberry32(seed);
    let agent = randInt(r, 10);
    const things: Thing[] = [];
    const spawn = (kind: Thing['kind']) => {
      for (let tries = 0; tries < 10; tries++) {
        const x = randInt(r, 10);
        if (!things.some((t) => t.y === 0 && t.x === x)) {
          things.push({ x, y: 0, px: x, py: -1, kind });
          return;
        }
      }
    };
    const g: GameInstance = {
      t: 0,
      step(action) {
        const events = ['tick'];
        const nx = action === 3 ? agent - 1 : action === 4 ? agent + 1 : agent;
        if (nx >= 0 && nx <= 9 && nx !== agent) {
          agent = nx;
          events.push('move');
        }
        let dead = things.some((t) => t.kind === 'rock' && t.y === 9 && t.x === agent);
        for (const t of things) {
          t.px = t.x;
          t.py = t.y;
          t.y += 1;
        }
        for (let i = things.length - 1; i >= 0; i--) {
          const t = things[i];
          if (t.y === 9 && t.x === agent) {
            if (t.kind === 'rock') dead = true;
            else {
              events.push('coin:green');
              things.splice(i, 1);
            }
          } else if (t.y > 9) {
            if (t.kind === 'rock') events.push('dodged');
            things.splice(i, 1);
          }
        }
        g.t++;
        if (dead) {
          events.push('died');
          return { events, done: true };
        }
        if (r() < config.rockRate * (1 + g.t / 300)) spawn('rock');
        if (config.coins && r() < 0.15) spawn('coin');
        return { events, done: g.t >= dodgeGame.maxSteps };
      },
      observe(o) {
        o.fill(0);
        set(o, CH.agent, agent, 9);
        for (const t of things) {
          set(o, t.kind === 'rock' ? CH.red : CH.green, t.x, t.y);
          if (t.py >= 0) set(o, CH.trail, t.px, t.py);
        }
      },
    };
    return g;
  },
};
