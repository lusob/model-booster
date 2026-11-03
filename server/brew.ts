// A brew = one Opus session (claude -p) that writes a pill's weights in its own workspace.
//   1. (custom recipes) Opus turns the recipe text into an objective (event points + config)
//   2. workspace is prepared: BRIEF.md, lib.mjs, build.mjs, try.mjs, objective.json, game source
//   3. claude -p runs with only Read/Write/Edit + `node build.mjs` / `node try.mjs` allowed
//   4. the lab grades weights.json on held-out seeds and bottles the pill

import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';
import { HELDOUT_SEED0, evaluate, seedRange } from '../src/core/evaluate';
import type { Objective } from '../src/core/game';
import { getGame } from '../src/core/games/index';
import { zeros } from '../src/core/model';
import { loadWeights } from '../src/core/node';
import { BREW_PROMPT, MODEL, briefMarkdown, objectivePrompt } from './brief';
import { ROOT, savePill, type PillMeta } from './pills';

const BREW_DIR = join(ROOT, 'brews');
const RUNTIME = join(BREW_DIR, '_runtime');
const BUDGET = Number(process.env.BREW_TRIES ?? 20);
const TIMEOUT_MIN = Number(process.env.BREW_TIMEOUT_MIN ?? 40);
const MAX_USD = process.env.BREW_MAX_USD ?? '15';

export type BrewEvent =
  | { type: 'phase'; phase: string; text: string }
  | { type: 'say'; text: string }
  | { type: 'tool'; text: string }
  | { type: 'try'; try: number; budget: number; mean: number; silly?: number }
  | { type: 'done'; pill: PillMeta }
  | { type: 'error'; text: string };

export interface BrewRequest {
  game: string;
  recipe: string;
  name?: string;
  objective?: Objective;
}

export interface Brew {
  id: string;
  req: BrewRequest;
  name: string;
  status: 'brewing' | 'done' | 'failed';
  startedAt: number;
  history: BrewEvent[];
  bus: EventEmitter;
  child?: ChildProcess;
  pillId?: string;
}

export const brews = new Map<string, Brew>();

/**
 * Env for nested `claude` runs. When the lab is started from inside a Claude Code session
 * (desktop app, IDE), its auth/session variables would hijack the child's own login, so drop them.
 * ANTHROPIC_API_KEY and CLAUDE_CODE_OAUTH_TOKEN are kept: they're how you give the brewer explicit credentials.
 */
function claudeEnv(): NodeJS.ProcessEnv {
  const keep = new Set(['ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CONFIG_DIR']);
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) {
    if ((k === 'CLAUDECODE' || k.startsWith('CLAUDE_') || k.startsWith('ANTHROPIC_')) && !keep.has(k)) continue;
    env[k] = v;
  }
  return env;
}

let runtimeReady: Promise<void> | null = null;
function ensureRuntime() {
  runtimeReady ??= (async () => {
    mkdirSync(RUNTIME, { recursive: true });
    const common = { bundle: true, format: 'esm' as const, platform: 'node' as const, target: 'node20', logLevel: 'error' as const };
    await build({ ...common, entryPoints: [join(ROOT, 'src/core/lab-lib.ts')], outfile: join(RUNTIME, 'lib.mjs') });
    await build({ ...common, entryPoints: [join(ROOT, 'src/core/lab-runner.ts')], outfile: join(RUNTIME, 'runner.mjs') });
  })();
  return runtimeReady;
}

function emit(b: Brew, e: BrewEvent) {
  b.history.push(e);
  b.bus.emit('event', e);
  try {
    appendFileSync(join(BREW_DIR, b.id, '..', `${b.id}.log.jsonl`), JSON.stringify(e) + '\n');
  } catch {}
}

/** Runs claude -p and returns the final text result (used for the short objective step). */
function claudeOnce(prompt: string, cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn('claude', ['-p', prompt, '--model', MODEL, '--output-format', 'json', '--tools', '', '--no-session-persistence'], { cwd, env: claudeEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => {
      try {
        const j = JSON.parse(out);
        if (j.is_error) return reject(new Error(j.result || 'claude error'));
        resolve(String(j.result ?? ''));
      } catch {
        reject(new Error(`claude exited ${code}: ${(err || out).slice(0, 400)}`));
      }
    });
  });
}

function parseObjective(text: string, gameId: string): { objective: Objective; name: string; explain: string } {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('Opus did not return JSON for the objective');
  const j = JSON.parse(m[0]);
  const game = getGame(gameId);
  const points: Record<string, number> = {};
  for (const [k, v] of Object.entries(j.points ?? {})) {
    if (!(k in game.events)) throw new Error(`objective uses unknown event "${k}"`);
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`points for "${k}" must be a number`);
    points[k] = v;
  }
  if (!Object.values(points).some((v) => v !== 0)) throw new Error('objective scores nothing');
  const config = game.parseConfig(j.config ?? {});
  return { objective: { points, config }, name: String(j.name ?? 'Custom pill').slice(0, 40), explain: String(j.explain ?? '') };
}

function describeTool(name: string, input: any): string {
  if (name === 'Bash') return `$ ${String(input.command ?? '').slice(0, 120)}`;
  if (name === 'Write' || name === 'Edit') return `${name === 'Write' ? 'writing' : 'editing'} ${String(input.file_path ?? '').split('/').pop()}`;
  if (name === 'Read') return `reading ${String(input.file_path ?? '').split('/').pop()}`;
  return name;
}

export function startBrew(req: BrewRequest): Brew {
  const game = getGame(req.game);
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}-${game.id}`;
  const b: Brew = { id, req, name: req.name ?? 'Custom pill', status: 'brewing', startedAt: Date.now(), history: [], bus: new EventEmitter() };
  b.bus.setMaxListeners(50);
  brews.set(id, b);
  runBrew(b).catch((e) => {
    b.status = 'failed';
    b.child?.kill('SIGTERM');
    emit(b, { type: 'error', text: String(e?.message ?? e) });
  });
  return b;
}

async function runBrew(b: Brew) {
  const game = getGame(b.req.game);
  const ws = join(BREW_DIR, b.id);
  mkdirSync(ws, { recursive: true });
  await ensureRuntime();

  let objective = b.req.objective;
  if (!objective) {
    emit(b, { type: 'phase', phase: 'objective', text: 'Opus is reading your recipe and deciding how to score it…' });
    const res = parseObjective(await claudeOnce(objectivePrompt(game, b.req.recipe), ws), game.id);
    objective = res.objective;
    b.name = b.req.name ?? res.name;
    emit(b, { type: 'say', text: `Scoring plan: ${JSON.stringify(objective.points)}${Object.keys(objective.config ?? {}).length ? ' with config ' + JSON.stringify(objective.config) : ''}. ${res.explain}` });
  }
  objective = { points: objective.points, config: game.parseConfig(objective.config) };

  // workspace
  const budgetFile = join(BREW_DIR, `${b.id}.budget`);
  const gameSrc = readFileSync(join(ROOT, 'src/core/games', `${game.id}.ts`), 'utf8');
  writeFileSync(join(ws, 'BRIEF.md'), briefMarkdown(game, b.req.recipe, objective, BUDGET, gameSrc));
  writeFileSync(join(ws, 'objective.json'), JSON.stringify(objective, null, 2));
  writeFileSync(join(ws, 'game-source.ts'), gameSrc);
  copyFileSync(join(RUNTIME, 'lib.mjs'), join(ws, 'lib.mjs'));
  copyFileSync(join(ROOT, 'server/templates/build.mjs'), join(ws, 'build.mjs'));
  writeFileSync(
    join(ws, 'try.mjs'),
    readFileSync(join(ROOT, 'server/templates/try.mjs'), 'utf8')
      .replace('__RUNNER__', join(RUNTIME, 'runner.mjs'))
      .replace('__BUDGET__', String(BUDGET))
      .replace('__BUDGET_FILE__', budgetFile)
      .replace("'__GAME__'", JSON.stringify(game.id)),
  );
  writeFileSync(budgetFile, '0');

  emit(b, { type: 'phase', phase: 'brewing', text: `Opus is designing a circuit for “${b.name}” (${BUDGET} test tries allowed)…` });
  const tries: number[] = [];
  await new Promise<void>((resolve, reject) => {
    const args = [
      '-p', BREW_PROMPT,
      '--model', MODEL,
      '--output-format', 'stream-json', '--verbose',
      '--tools', 'Read,Write,Edit,Bash,Glob,Grep',
      '--allowedTools', 'Bash(node build.mjs*)', 'Bash(node try.mjs*)', ...['ls', 'cat', 'grep', 'head', 'tail', 'wc', 'sed -n'].map((c) => `Bash(${c}:*)`),
      '--permission-mode', 'acceptEdits',
      '--no-session-persistence',
      '--max-budget-usd', MAX_USD,
    ];
    const child = spawn('claude', args, { cwd: ws, env: claudeEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
    b.child = child;
    const timer = setTimeout(() => {
      emit(b, { type: 'say', text: `Time is up (${TIMEOUT_MIN} min) — bottling the best weights so far.` });
      child.kill('SIGTERM');
    }, TIMEOUT_MIN * 60_000);
    let buf = '';
    let stderr = '';
    const pendingTools = new Map<string, string>();
    const seenTries = new Set<number>();
    child.stdout.on('data', (d) => {
      buf += d;
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        let msg: any;
        try { msg = JSON.parse(line); } catch { continue; }
        if (msg.type === 'assistant') {
          for (const c of msg.message?.content ?? []) {
            if (c.type === 'text' && c.text.trim()) emit(b, { type: 'say', text: c.text.trim().slice(0, 600) });
            if (c.type === 'tool_use') {
              pendingTools.set(c.id, c.name);
              emit(b, { type: 'tool', text: describeTool(c.name, c.input ?? {}) });
            }
          }
        } else if (msg.type === 'user') {
          for (const c of msg.message?.content ?? []) {
            if (c.type !== 'tool_result') continue;
            const text = Array.isArray(c.content) ? c.content.map((x: any) => x.text ?? '').join('') : String(c.content ?? '');
            const m = text.match(/@@SCORE (\{.*\})/);
            if (m) {
              const s = JSON.parse(m[1]);
              if (seenTries.has(s.try)) continue;
              seenTries.add(s.try);
              if (s.trace == null) tries.push(s.mean);
              emit(b, { type: 'try', try: s.try, budget: s.budget, mean: s.mean, silly: s.silly });
            }
          }
        } else if (msg.type === 'result' && msg.is_error) {
          emit(b, { type: 'say', text: `Opus stopped: ${msg.subtype ?? ''} ${String(msg.result ?? '').slice(0, 200)}` });
        }
      }
    });
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !existsSync(join(ws, 'weights.json'))) reject(new Error(`claude exited with code ${code}. ${stderr.slice(0, 300)}`));
      else resolve();
    });
  });

  // grade on held-out seeds
  emit(b, { type: 'phase', phase: 'grading', text: 'Grading the pill on held-out levels Opus never saw…' });
  if (!existsSync(join(ws, 'weights.json'))) throw new Error('Opus finished without writing weights.json');
  const weights = loadWeights(join(ws, 'weights.json'));
  const seeds = seedRange(HELDOUT_SEED0, 128);
  const smart = evaluate(game, objective, weights, seeds);
  const silly = evaluate(game, objective, zeros(), seeds);
  const notes = existsSync(join(ws, 'CIRCUIT.md')) ? readFileSync(join(ws, 'CIRCUIT.md'), 'utf8').slice(0, 4000) : '';
  const pill = savePill(
    {
      name: b.name,
      game: game.id,
      recipe: b.req.recipe,
      objective,
      author: 'opus',
      notes,
      heldout: { score: smart.meanScore, baseline: silly.meanScore, episodes: seeds.length },
      brew: { id: b.id, tries, model: MODEL, seconds: Math.round((Date.now() - b.startedAt) / 1000) },
    },
    weights,
  );
  b.status = 'done';
  b.pillId = pill.id;
  emit(b, { type: 'done', pill });
}

export function brewSummary(b: Brew) {
  return { id: b.id, name: b.name, game: b.req.game, recipe: b.req.recipe, status: b.status, startedAt: b.startedAt, pillId: b.pillId };
}
