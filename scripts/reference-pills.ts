// Checks the hand-written reference circuits against the silly (all-zero) Bit.
// Run: npm run ref   (a wiring test only — these pills are not put on the shelf)

import { HELDOUT_SEED0, evaluate, getGame, seedRange, zeros } from '../src/core/index';
import { circuits } from './circuits';

let failed = 0;
for (const [id, make] of Object.entries(circuits)) {
  const game = getGame(id);
  const seeds = seedRange(HELDOUT_SEED0, 64);
  const silly = evaluate(game, game.defaultObjective, zeros(), seeds);
  const smart = evaluate(game, game.defaultObjective, make(), seeds);
  const ok = smart.meanScore > silly.meanScore + Math.max(1, Math.abs(silly.meanScore) * 0.5);
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id.padEnd(10)} silly ${silly.meanScore.toFixed(2).padStart(8)}  reference ${smart.meanScore.toFixed(2).padStart(8)}  events ${JSON.stringify(smart.eventTotals)}`);
}
process.exit(failed ? 1 : 0);
