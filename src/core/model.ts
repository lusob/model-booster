// Bit's body: one fixed MLP shared by every game.
//   600 inputs -> 256 tanh -> 64 tanh -> 5 action logits (noop, up, down, left, right)
// Matrices are row-major [out][in]: W1[o * 600 + i].

import { OBS_SIZE } from './obs';
import { mulberry32 } from './rng';

export const ARCH = [OBS_SIZE, 256, 64, 5] as const;
export const TENSORS = ['W1', 'b1', 'W2', 'b2', 'W3', 'b3'] as const;
export type TensorName = (typeof TENSORS)[number];
export type Weights = Record<TensorName, Float32Array>;

export const SHAPES: Record<TensorName, [number, number] | [number]> = {
  W1: [ARCH[1], ARCH[0]],
  b1: [ARCH[1]],
  W2: [ARCH[2], ARCH[1]],
  b2: [ARCH[2]],
  W3: [ARCH[3], ARCH[2]],
  b3: [ARCH[3]],
};

export function tensorSize(name: TensorName): number {
  return SHAPES[name].reduce((a, b) => a * b, 1);
}

export const PARAM_COUNT = TENSORS.reduce((n, t) => n + tensorSize(t), 0);

export function zeros(): Weights {
  const w = {} as Weights;
  for (const t of TENSORS) w[t] = new Float32Array(tensorSize(t));
  return w;
}

/** Linear blend between two weight sets: a*(1-t) + b*t. Used by the dose slider. */
export function blend(a: Weights, b: Weights, t: number, out = zeros()): Weights {
  for (const name of TENSORS) {
    const A = a[name], B = b[name], O = out[name];
    for (let i = 0; i < O.length; i++) O[i] = A[i] + (B[i] - A[i]) * t;
  }
  return out;
}

export interface Activations {
  h1: Float32Array;
  h2: Float32Array;
  logits: Float32Array;
}

export function newActivations(): Activations {
  return {
    h1: new Float32Array(ARCH[1]),
    h2: new Float32Array(ARCH[2]),
    logits: new Float32Array(ARCH[3]),
  };
}

function dense(W: Float32Array, b: Float32Array, x: Float32Array, out: Float32Array, act: boolean) {
  const nIn = x.length;
  for (let o = 0; o < out.length; o++) {
    let s = b[o];
    const row = o * nIn;
    for (let i = 0; i < nIn; i++) {
      const xi = x[i];
      if (xi !== 0) s += W[row + i] * xi;
    }
    out[o] = act ? Math.tanh(s) : s;
  }
}

export function forward(w: Weights, obs: Float32Array, a: Activations = newActivations()): Activations {
  dense(w.W1, w.b1, obs, a.h1, true);
  dense(w.W2, w.b2, a.h1, a.h2, true);
  dense(w.W3, w.b3, a.h2, a.logits, false);
  return a;
}

/**
 * Argmax with random tie-breaking. A silly (all-zero) Bit has all logits tied,
 * so it wanders randomly — that's its "confused" look before a pill.
 */
export function chooseAction(logits: Float32Array, rand: () => number): number {
  let best = -Infinity;
  let ties: number[] = [];
  for (let i = 0; i < logits.length; i++) {
    const v = logits[i];
    if (v > best + 1e-6) {
      best = v;
      ties = [i];
    } else if (Math.abs(v - best) <= 1e-6) ties.push(i);
  }
  return ties.length === 1 ? ties[0] : ties[Math.floor(rand() * ties.length)];
}

/** A policy that just picks random actions — reference baseline. */
export function randomPolicy(seed: number) {
  const r = mulberry32(seed);
  return () => Math.floor(r() * 5);
}

// ---- serialization: base64 float32 per tensor (compact pill files) ----

function toBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(b64, 'base64'));
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export type EncodedWeights = Record<TensorName, string>;

export function encodeWeights(w: Weights): EncodedWeights {
  const out = {} as EncodedWeights;
  for (const t of TENSORS) out[t] = toBase64(new Uint8Array(w[t].buffer, w[t].byteOffset, w[t].byteLength));
  return out;
}

export function decodeWeights(e: EncodedWeights): Weights {
  const w = {} as Weights;
  for (const t of TENSORS) {
    const bytes = fromBase64(e[t]);
    const arr = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
    if (arr.length !== tensorSize(t)) throw new Error(`${t}: expected ${tensorSize(t)} values, got ${arr.length}`);
    w[t] = new Float32Array(arr);
  }
  return w;
}

/** Accepts plain JSON arrays (flat or nested) as written by Opus's build script. */
export function weightsFromJSON(obj: Record<string, unknown>): Weights {
  const w = {} as Weights;
  for (const t of TENSORS) {
    const v = obj[t];
    if (v == null) throw new Error(`missing tensor ${t}`);
    const flat = Array.isArray(v) ? (v as unknown[]).flat(Infinity) : null;
    if (!flat) throw new Error(`${t} must be an array`);
    if (flat.length !== tensorSize(t)) throw new Error(`${t}: expected ${tensorSize(t)} values (shape ${SHAPES[t].join('x')}), got ${flat.length}`);
    const arr = new Float32Array(flat.length);
    for (let i = 0; i < flat.length; i++) {
      const n = Number(flat[i]);
      if (!Number.isFinite(n)) throw new Error(`${t}[${i}] is not a finite number`);
      arr[i] = n;
    }
    w[t] = arr;
  }
  return w;
}

export function weightStats(w: Weights) {
  let nonzero = 0, maxAbs = 0;
  for (const t of TENSORS) for (const v of w[t]) {
    if (v !== 0) nonzero++;
    if (Math.abs(v) > maxAbs) maxAbs = Math.abs(v);
  }
  return { nonzero, total: PARAM_COUNT, maxAbs };
}
