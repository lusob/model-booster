// Shared observation layout for every game: a 10x10 grid with 6 channels.
// Flattened channel-major: index = channel * 100 + y * 10 + x  (y = 0 is the top row).

export const GRID = 10;
export const CHANNELS = 6;
export const OBS_SIZE = GRID * GRID * CHANNELS; // 600

export const CH = {
  agent: 0, // Bit's body (paddle cells, player cell)
  wall: 1, // walls / solid blocks
  red: 2, // red objects
  green: 3, // green objects
  blue: 4, // blue objects (goals, gems)
  trail: 5, // where moving things were on the previous step (gives motion direction)
} as const;

export type Channel = keyof typeof CH;
export const CHANNEL_NAMES: Channel[] = ['agent', 'wall', 'red', 'green', 'blue', 'trail'];

export function idx(channel: number, x: number, y: number): number {
  return channel * 100 + y * GRID + x;
}

export function inBounds(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < GRID && y < GRID;
}

export function set(obs: Float32Array, channel: number, x: number, y: number, v = 1) {
  if (inBounds(x, y)) obs[idx(channel, x, y)] = v;
}

export const ACTIONS = ['noop', 'up', 'down', 'left', 'right'] as const;
export type Action = 0 | 1 | 2 | 3 | 4;
export const DX = [0, 0, 0, -1, 1];
export const DY = [0, -1, 1, 0, 0];
