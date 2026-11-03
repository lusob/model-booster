// try.mjs — the forward-pass budget. Runs your weights.json on PRACTICE seeds.
//   node try.mjs                 -> 64 practice episodes, score + event counts + worst-episode replay
//   node try.mjs trace <seed>    -> full step-by-step replay of one practice episode
// Every call spends 1 try from the budget. Held-out grading uses different seeds.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import * as lab from '__RUNNER__';

const BUDGET = __BUDGET__;
const BUDGET_FILE = '__BUDGET_FILE__';
const used = existsSync(BUDGET_FILE) ? Number(readFileSync(BUDGET_FILE, 'utf8')) || 0 : 0;
if (used >= BUDGET) {
  console.log(`NO TRIES LEFT (${used}/${BUDGET} used). Finish with your best weights.json and CIRCUIT.md.`);
  process.exit(1);
}

const objective = JSON.parse(readFileSync('objective.json', 'utf8'));
const game = lab.getGame('__GAME__');
let weights;
try {
  weights = lab.loadWeights('weights.json');
} catch (e) {
  console.log(`weights.json is invalid: ${e.message}\n(no try was spent)`);
  process.exit(1);
}
writeFileSync(BUDGET_FILE, String(used + 1));
const tryNo = used + 1;

const frameDump = (frames) =>
  frames
    .map((f) => `t=${f.t} action=${lab.ACTIONS[f.action]}${f.events.length ? '  events: ' + f.events.join(', ') : ''}\n${f.ascii}`)
    .join('\n');

const args = process.argv.slice(2);
if (args[0] === 'trace') {
  const seed = Number(args[1] ?? lab.PRACTICE_SEED0);
  if (seed < lab.PRACTICE_SEED0 || seed >= lab.PRACTICE_SEED0 + 1000) {
    console.log(`seed must be a practice seed in [${lab.PRACTICE_SEED0}, ${lab.PRACTICE_SEED0 + 999}]`);
    process.exit(1);
  }
  const frames = [];
  const ep = lab.runEpisode(game, objective, lab.weightsPolicy(weights), seed, frames);
  console.log(`TRY ${tryNo}/${BUDGET}  trace of seed ${seed}: score ${ep.score}  steps ${ep.steps}  events ${JSON.stringify(ep.events)}`);
  console.log(lab.ASCII_LEGEND + '  (each frame is what Bit saw before acting)\n');
  console.log(frameDump(frames.slice(0, 150)));
  console.log(`@@SCORE ${JSON.stringify({ try: tryNo, budget: BUDGET, mean: ep.score, trace: seed })}`);
  process.exit(0);
}

const N = 64;
const seeds = lab.seedRange(lab.PRACTICE_SEED0, N);
const res = lab.evaluate(game, objective, weights, seeds);
const silly = lab.evaluate(game, objective, lab.zeros(), seeds);
const worst = res.episodes.reduce((a, b) => (b.score < a.score ? b : a));
const frames = [];
lab.runEpisode(game, objective, lab.weightsPolicy(weights), worst.seed, frames);

// score line first as well as last, so `| head` / `| tail` both keep it
const scoreLine = `@@SCORE ${JSON.stringify({ try: tryNo, budget: BUDGET, mean: res.meanScore, silly: silly.meanScore })}`;
console.log(scoreLine);
console.log(`TRY ${tryNo}/${BUDGET}  ${N} practice episodes (seeds ${seeds[0]}..${seeds[N - 1]})`);
console.log(`SCORE mean ${res.meanScore.toFixed(3)}  min ${res.minScore}  max ${res.maxScore}   (silly all-zero Bit: ${silly.meanScore.toFixed(3)})`);
console.log(`event totals: ${JSON.stringify(res.eventTotals)}`);
console.log(`\nworst episode: seed ${worst.seed}, score ${worst.score}, events ${JSON.stringify(worst.events)}`);
console.log(`its last 12 steps (${lab.ASCII_LEGEND}):`);
console.log(frameDump(frames.slice(-12)));
console.log(scoreLine);
