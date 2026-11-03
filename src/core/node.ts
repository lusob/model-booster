// Node-only helpers bundled into each brewing workspace.
import { readFileSync, writeFileSync } from 'node:fs';
import { decodeWeights, encodeWeights, weightsFromJSON, type Weights } from './model';

/** weights.json format: { "format": "b64f32", "W1": "<base64>", ... } or plain (flat/nested) number arrays. */
export function saveWeights(w: Weights, path = 'weights.json') {
  writeFileSync(path, JSON.stringify({ format: 'b64f32', ...encodeWeights(w) }));
}

export function loadWeights(path = 'weights.json'): Weights {
  const obj = JSON.parse(readFileSync(path, 'utf8'));
  if (obj.format === 'b64f32') return decodeWeights(obj);
  return weightsFromJSON(obj);
}
