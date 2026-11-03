// lib.mjs inside a brewing workspace: everything Opus needs to WRITE weights and to
// inspect the environments — but no forward pass / evaluator (that's try.mjs's budget).
export { ARCH, SHAPES, TENSORS, PARAM_COUNT, zeros, weightStats } from './model';
export type { Weights } from './model';
export { GRID, CHANNELS, OBS_SIZE, CH, CHANNEL_NAMES, ACTIONS, idx, set, inBounds } from './obs';
export { GAMES, getGame } from './games/index';
export { asciiFrame, ASCII_LEGEND } from './evaluate';
export { mulberry32 } from './rng';
export { saveWeights, loadWeights } from './node';
