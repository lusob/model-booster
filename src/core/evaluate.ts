import type { GameDef, Objective } from './game';
import { scoreEvents } from './game';
import { chooseAction, forward, newActivations, type Weights } from './model';
import { ACTIONS, CH, CHANNEL_NAMES, OBS_SIZE, idx } from './obs';
import { mulberry32 } from './rng';

export interface EpisodeResult {
  seed: number;
  score: number;
  steps: number;
  events: Record<string, number>;
}

export interface EvalResult {
  meanScore: number;
  minScore: number;
  maxScore: number;
  episodes: EpisodeResult[];
  eventTotals: Record<string, number>;
}

export type Policy = (obs: Float32Array, rand: () => number) => number;

export function weightsPolicy(w: Weights): Policy {
  const act = newActivations();
  return (obs, rand) => chooseAction(forward(w, obs, act).logits, rand);
}

export interface TraceFrame {
  t: number;
  action: number;
  events: string[];
  ascii: string;
}

export function runEpisode(game: GameDef<any>, objective: Objective, policy: Policy, seed: number, trace?: TraceFrame[]): EpisodeResult {
  const config = game.parseConfig(objective.config);
  const inst = game.create(seed, config);
  const obs = new Float32Array(OBS_SIZE);
  const rand = mulberry32(seed ^ 0x9e3779b9);
  const events: Record<string, number> = {};
  let score = 0;
  for (;;) {
    inst.observe(obs);
    const a = policy(obs, rand);
    const before = trace ? asciiFrame(obs) : '';
    const res = inst.step(a);
    for (const e of res.events) events[e] = (events[e] ?? 0) + 1;
    score += scoreEvents(res.events, objective);
    if (trace) {
      trace.push({ t: inst.t - 1, action: a, events: res.events.filter((e) => e !== 'tick'), ascii: before });
      if (trace.length > 400) trace.shift();
    }
    if (res.done) break;
  }
  return { seed, score, steps: inst.t, events };
}

export function evaluate(game: GameDef<any>, objective: Objective, policy: Policy | Weights, seeds: number[]): EvalResult {
  const pol = typeof policy === 'function' ? policy : weightsPolicy(policy);
  const episodes = seeds.map((s) => runEpisode(game, objective, pol, s));
  const eventTotals: Record<string, number> = {};
  for (const ep of episodes) for (const [k, v] of Object.entries(ep.events)) eventTotals[k] = (eventTotals[k] ?? 0) + v;
  const scores = episodes.map((e) => e.score);
  return {
    meanScore: scores.reduce((a, b) => a + b, 0) / scores.length,
    minScore: Math.min(...scores),
    maxScore: Math.max(...scores),
    episodes,
    eventTotals,
  };
}

export function seedRange(start: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => start + i);
}

/** Practice seeds are shown to Opus; held-out seeds are only used by the lab to grade pills. */
export const PRACTICE_SEED0 = 1000;
export const HELDOUT_SEED0 = 900_000;

const GLYPH: [number, string][] = [
  [CH.agent, '@'],
  [CH.wall, '#'],
  [CH.red, 'r'],
  [CH.green, 'g'],
  [CH.blue, 'b'],
  [CH.trail, '.'],
];

/** ASCII picture of an observation: @ agent, # wall, r/g/b objects, . trail. */
export function asciiFrame(obs: Float32Array): string {
  const rows: string[] = [];
  for (let y = 0; y < 10; y++) {
    let row = '';
    for (let x = 0; x < 10; x++) {
      let ch = ' ';
      for (const [c, g] of GLYPH) if (obs[idx(c, x, y)] > 0) { ch = g; break; }
      row += ch;
    }
    rows.push('|' + row + '|');
  }
  return rows.join('\n');
}

export const ASCII_LEGEND = `@=${CHANNEL_NAMES[0]} #=wall r=red g=green b=blue .=trail; actions: ${ACTIONS.map((a, i) => `${i}=${a}`).join(' ')}`;
