// Brew pills from the terminal (same pipeline as the lab UI).
//   npm run brew -- catch-all dodge        (starter recipe ids)
//   npm run brew -- --game catch "Catch only blue balls"
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { startBrew, type BrewRequest } from '../server/brew';
import { ROOT } from '../server/pills';

const args = process.argv.slice(2);
const starters: (BrewRequest & { id: string })[] = JSON.parse(readFileSync(join(ROOT, 'recipes/starter.json'), 'utf8'));
const reqs: BrewRequest[] = [];
if (args[0] === '--game') reqs.push({ game: args[1], recipe: args.slice(2).join(' ') });
else for (const id of args) {
  const s = starters.find((s) => s.id === id);
  if (!s) throw new Error(`unknown starter "${id}" (known: ${starters.map((s) => s.id).join(', ')})`);
  reqs.push(s);
}
if (!reqs.length) {
  console.log('usage: npm run brew -- <starter-id...> | --game <game> <recipe text>');
  process.exit(1);
}

await Promise.all(
  reqs.map(
    (r) =>
      new Promise<void>((resolve) => {
        const b = startBrew(r);
        const tag = `[${b.id}]`;
        b.bus.on('event', (e) => {
          if (e.type === 'try') console.log(tag, `try ${e.try}/${e.budget}: mean ${e.mean.toFixed(2)}${e.silly != null ? ` (silly ${e.silly.toFixed(2)})` : ''}`);
          else if (e.type === 'done') {
            console.log(tag, `DONE pill ${e.pill.id}: held-out ${e.pill.heldout.score.toFixed(2)} vs silly ${e.pill.heldout.baseline.toFixed(2)}`);
            resolve();
          } else if (e.type === 'error') {
            console.log(tag, 'ERROR', e.text);
            resolve();
          } else console.log(tag, e.type, 'text' in e ? e.text.replace(/\s+/g, ' ').slice(0, 160) : '');
        });
      }),
  ),
);
