// Lab server: brews pills with Opus (claude -p) and streams progress to the browser.
//   GET  /api/health          -> { ok, model }
//   GET  /api/recipes         -> starter recipes
//   GET  /api/pills           -> pill metadata (weights are served statically from /pills/<id>.json)
//   GET  /api/brews           -> brews since the server started
//   POST /api/brews           -> { game, recipe, starterId? } starts a brew
//   GET  /api/brews/:id/events  (SSE) -> replay + live BrewEvents

import { existsSync, readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { getGame } from '../src/core/games/index';
import { MODEL } from './brief';
import { brewSummary, brews, startBrew, type BrewEvent, type BrewRequest } from './brew';
import { PILL_DIR, ROOT, listPills, writeIndex } from './pills';

const PORT = Number(process.env.LAB_PORT ?? 8787);

interface Starter extends BrewRequest { id: string; emoji?: string }
const starters = (): Starter[] => JSON.parse(readFileSync(join(ROOT, 'recipes/starter.json'), 'utf8'));

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<any> {
  let s = '';
  for await (const chunk of req) s += chunk;
  return s ? JSON.parse(s) : {};
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const path = url.pathname;
  try {
    if (req.method === 'GET' && path === '/api/health') return json(res, 200, { ok: true, model: MODEL });
    if (req.method === 'GET' && path === '/api/recipes') return json(res, 200, starters());
    if (req.method === 'GET' && path === '/api/pills') return json(res, 200, listPills());
    // full pill (with weights). Served here because Vite only knows public/ files that existed when it started.
    const pm = path.match(/^\/api\/pills\/([\w-]+)$/);
    if (req.method === 'GET' && pm) {
      const file = join(PILL_DIR, `${pm[1]}.json`);
      if (!existsSync(file)) return json(res, 404, { error: 'no such pill' });
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(readFileSync(file));
    }
    if (req.method === 'GET' && path === '/api/brews') return json(res, 200, [...brews.values()].map(brewSummary));

    if (req.method === 'POST' && path === '/api/brews') {
      const body = await readBody(req);
      const starter = body.starterId ? starters().find((s) => s.id === body.starterId) : undefined;
      const r: BrewRequest = starter ?? { game: String(body.game ?? ''), recipe: String(body.recipe ?? '').trim() };
      getGame(r.game);
      if (!r.recipe || r.recipe.length > 600) return json(res, 400, { error: 'recipe must be 1..600 characters' });
      const active = [...brews.values()].filter((b) => b.status === 'brewing').length;
      if (active >= 3) return json(res, 429, { error: 'The lab already has 3 pills brewing — wait for one to finish.' });
      const b = startBrew(r);
      return json(res, 200, brewSummary(b));
    }

    const m = path.match(/^\/api\/brews\/([\w-]+)\/events$/);
    if (req.method === 'GET' && m) {
      const b = brews.get(m[1]);
      if (!b) return json(res, 404, { error: 'no such brew' });
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      const send = (e: BrewEvent) => res.write(`data: ${JSON.stringify(e)}\n\n`);
      res.write(`event: hello\ndata: ${JSON.stringify(brewSummary(b))}\n\n`);
      b.history.forEach(send);
      b.bus.on('event', send);
      const ping = setInterval(() => res.write(': ping\n\n'), 15000);
      req.on('close', () => {
        b.bus.off('event', send);
        clearInterval(ping);
      });
      return;
    }
    json(res, 404, { error: 'not found' });
  } catch (e: any) {
    json(res, 400, { error: String(e?.message ?? e) });
  }
});

writeIndex();
server.listen(PORT, () => console.log(`🧪 lab server on http://localhost:${PORT}  (brewing with ${MODEL})`));
