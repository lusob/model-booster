// Pill storage: public/pills/<id>.json (with weights) + public/pills/index.json (metadata only).
// Living under public/ means Vite serves pills statically, so the lab also works without the server.

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Objective } from '../src/core/game';
import { encodeWeights, type Weights } from '../src/core/model';

export const ROOT = resolve(import.meta.dirname, '..');
export const PILL_DIR = join(ROOT, 'public', 'pills');

export interface PillMeta {
  id: string;
  name: string;
  game: string;
  recipe: string;
  objective: Objective;
  author: 'opus' | 'human';
  notes: string;
  heldout: { score: number; baseline: number; episodes: number };
  brew?: { id: string; tries: number[]; model: string; seconds: number };
  createdAt?: string;
}

function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'pill';
}

export function savePill(meta: Omit<PillMeta, 'id' | 'createdAt'> & { id?: string }, weights: Weights): PillMeta {
  mkdirSync(PILL_DIR, { recursive: true });
  let id = meta.id ?? slug(meta.name);
  if (!meta.id) for (let n = 2; existsSync(join(PILL_DIR, `${id}.json`)); n++) id = `${slug(meta.name)}-${n}`;
  const full: PillMeta = { ...meta, id, createdAt: new Date().toISOString() };
  writeFileSync(join(PILL_DIR, `${id}.json`), JSON.stringify({ ...full, weights: encodeWeights(weights) }));
  writeIndex();
  return full;
}

export function listPills(): PillMeta[] {
  if (!existsSync(PILL_DIR)) return [];
  return readdirSync(PILL_DIR)
    .filter((f) => f.endsWith('.json') && f !== 'index.json')
    .map((f) => {
      const { weights: _w, ...meta } = JSON.parse(readFileSync(join(PILL_DIR, f), 'utf8'));
      return meta as PillMeta;
    })
    .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
}

export function writeIndex() {
  writeFileSync(join(PILL_DIR, 'index.json'), JSON.stringify(listPills(), null, 1));
}
