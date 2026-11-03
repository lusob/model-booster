// Bottle the weights an interrupted brew left behind: grade them on held-out levels and save the pill.
//   npm run bottle -- brews/<brew-id> <starter-id>
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { HELDOUT_SEED0, evaluate, getGame, seedRange, zeros } from '../src/core/index';
import { loadWeights } from '../src/core/node';
import { MODEL } from '../server/brief';
import { ROOT, savePill } from '../server/pills';

const [dir, starterId] = process.argv.slice(2);
if (!dir || !starterId) {
  console.log('usage: npm run bottle -- brews/<brew-id> <starter-id>');
  process.exit(1);
}
const ws = resolve(dir);
const starter = JSON.parse(readFileSync(join(ROOT, 'recipes/starter.json'), 'utf8')).find((s: any) => s.id === starterId);
if (!starter) throw new Error(`unknown starter "${starterId}"`);
const game = getGame(starter.game);
const objective = JSON.parse(readFileSync(join(ws, 'objective.json'), 'utf8'));
const weights = loadWeights(join(ws, 'weights.json'));
const seeds = seedRange(HELDOUT_SEED0, 128);
const smart = evaluate(game, objective, weights, seeds);
const silly = evaluate(game, objective, zeros(), seeds);
const circuit = join(ws, 'CIRCUIT.md');
const notes = existsSync(circuit)
  ? readFileSync(circuit, 'utf8').slice(0, 4000)
  : 'This brew was interrupted before Opus wrote its explanation; these are the last weights it built.';
const pill = savePill(
  { name: starter.name, game: game.id, recipe: starter.recipe, objective, author: 'opus', notes, heldout: { score: smart.meanScore, baseline: silly.meanScore, episodes: seeds.length } },
  weights,
);
console.log(`bottled ${pill.id}: held-out ${smart.meanScore.toFixed(2)} vs silly ${silly.meanScore.toFixed(2)}`);
