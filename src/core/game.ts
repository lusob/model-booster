// Common game interface. Every game draws itself only through the shared 10x10x6
// observation, so one Bit body can play any of them.

export interface StepResult {
  events: string[];
  done: boolean;
}

export interface GameInstance {
  t: number;
  step(action: number): StepResult;
  observe(out: Float32Array): void;
}

export interface Objective {
  /** Points per event name, e.g. { "caught:red": 1, "caught:green": -1 }. Unlisted events score 0. */
  points: Record<string, number>;
  /** Overrides of the game's config (which colors spawn, how many items...). */
  config?: Record<string, unknown>;
}

export interface GameDef<C extends Record<string, unknown> = Record<string, unknown>> {
  id: string;
  name: string;
  color: string;
  blurb: string;
  /** Precise rules, written for Opus. */
  rules: string;
  events: Record<string, string>;
  configDoc: Record<string, string>;
  defaultConfig: C;
  defaultObjective: Objective;
  maxSteps: number;
  create(seed: number, config: C): GameInstance;
  /** Validates and fills a partial config; throws on bad values. */
  parseConfig(raw: Record<string, unknown> | undefined): C;
}

export function scoreEvents(events: string[], objective: Objective): number {
  let s = 0;
  for (const e of events) s += objective.points[e] ?? 0;
  return s;
}
