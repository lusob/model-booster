// Hand-written "reference" circuits. They prove the games, observation layout and
// model are wired correctly: each must clearly beat the silly (all-zero) Bit.
import { ARCH, CH, idx, zeros, type Weights } from '../src/core/index';

const IN = ARCH[0], H1 = ARCH[1], H2 = ARCH[2];
const w1 = (w: Weights, o: number, c: number, x: number, y: number, v: number) => { w.W1[o * IN + idx(c, x, y)] += v; };
const w2 = (w: Weights, o: number, i: number, v: number) => { w.W2[o * H1 + i] += v; };
const w3 = (w: Weights, a: number, i: number, v: number) => { w.W3[a * H2 + i] += v; };
const UP = 1, DOWN = 2, LEFT = 3, RIGHT = 4;

/** Catch: unit computes d = ballX - paddleX linearly, then threshold to left/right. */
function catchCircuit(): Weights {
  const w = zeros();
  const K = 4;
  for (const c of [CH.red, CH.green, CH.blue])
    for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) { w1(w, 0, c, x, y, K * x); w1(w, 1, c, x, y, -K * x); }
  for (let x = 0; x < 10; x++) { w1(w, 0, CH.agent, x, 9, -K * x); w1(w, 1, CH.agent, x, 9, K * x); }
  w.b1[0] = w.b1[1] = -K * 0.5;
  w2(w, 0, 0, 2); w2(w, 1, 1, 2);
  w3(w, RIGHT, 0, 3); w3(w, LEFT, 1, 3);
  w.b3[UP] = w.b3[DOWN] = -5;
  return w;
}

/** Dodge: AND units "agent at c & rock about to land on c / c-1 / c+1", OR'd in layer 2. */
function dodgeCircuit(): Weights {
  const w = zeros();
  const K = 6;
  let u = 0;
  const groups: Record<string, number[]> = { here: [], here2: [], left: [], left2: [], right: [], right2: [] };
  const andUnit = (agentX: number, cells: [number, number][]) => {
    w1(w, u, CH.agent, agentX, 9, K);
    for (const [x, y] of cells) if (x >= 0 && x <= 9) w1(w, u, CH.red, x, y, K);
    w.b1[u] = -1.5 * K;
    return u++;
  };
  for (let c = 0; c < 10; c++) {
    groups.here.push(andUnit(c, [[c, 8], [c, 9]]));
    groups.here2.push(andUnit(c, [[c, 7]]));
    if (c > 0) { groups.left.push(andUnit(c, [[c - 1, 8], [c - 1, 9]])); groups.left2.push(andUnit(c, [[c - 1, 7]])); }
    if (c < 9) { groups.right.push(andUnit(c, [[c + 1, 8], [c + 1, 9]])); groups.right2.push(andUnit(c, [[c + 1, 7]])); }
  }
  const wallL = u++, wallR = u++;
  w1(w, wallL, CH.agent, 0, 9, K); w.b1[wallL] = -0.5 * K;
  w1(w, wallR, CH.agent, 9, 9, K); w.b1[wallR] = -0.5 * K;
  // layer 2: OR of each group (inputs are ±1; (a+1)/2 is 0/1)
  const order = ['here', 'here2', 'left', 'left2', 'right', 'right2'];
  order.forEach((name, o) => {
    for (const i of groups[name]) w2(w, o, i, 0.5 * K);
    w.b2[o] = K * (0.5 * groups[name].length - 0.5);
  });
  w2(w, 6, wallL, 1); w2(w, 7, wallR, 1);
  // output: penalty per danger; layer-2 values are ±1, so penalty p on flag means weight p/2 and bias p/2
  const pen = (a: number, o: number, p: number) => { w3(w, a, o, -p / 2); w.b3[a] -= p / 2; };
  pen(0, 0, 10); pen(0, 1, 3);
  pen(LEFT, 2, 10); pen(LEFT, 3, 3); pen(LEFT, 6, 20); w.b3[LEFT] -= 0.5;
  pen(RIGHT, 4, 10); pen(RIGHT, 5, 3); pen(RIGHT, 7, 20); w.b3[RIGHT] -= 0.5;
  w.b3[UP] = w.b3[DOWN] = -100;
  return w;
}

/** Bounce: one unit per (ball cell, velocity) predicts the landing column; layer 2 compares it with the paddle. */
function pongCircuit(): Weights {
  const w = zeros();
  const K = 6, h = 1;
  const landing = (x: number, y: number, vx: number, vy: number) => {
    for (let i = 0; i < 100; i++) {
      let nx = x + vx, ny = y + vy;
      if (nx < 0) { nx = 1; vx = 1; }
      if (nx > 9) { nx = 8; vx = -1; }
      if (ny < 0) { ny = 1; vy = 1; }
      if (ny === 9) return nx;
      x = nx; y = ny;
    }
    return 4.5;
  };
  const units: { u: number; target: number }[] = [];
  let u = 0;
  for (let y = 1; y <= 8; y++) for (let x = 0; x < 10; x++) for (const vx of [-1, 1]) {
    const tx = x - vx;
    if (tx < 0 || tx > 9) continue;
    w1(w, u, CH.blue, x, y, K);
    w1(w, u, CH.trail, tx, y - 1, K);
    w.b1[u] = -1.5 * K;
    units.push({ u, target: Math.min(9 - h, Math.max(h, landing(x, y, vx, 1))) });
    u++;
  }
  const A = u++; // ≈ 0.005 * Σ x over paddle cells = 0.015 * centre
  for (let x = 0; x < 10; x++) w1(w, A, CH.agent, x, 9, 0.005 * x);
  // d = target - centre = 4.5 + Σ (T_u - 4.5)(a_u+1)/2 - A/0.015
  const K2 = 3;
  let bias = 4.5;
  for (const { u, target } of units) { w2(w, 0, u, (target - 4.5) / 2); bias += (target - 4.5) / 2; }
  w2(w, 0, A, -1 / 0.015);
  for (let i = 0; i < H1; i++) { w.W2[0 * H1 + i] *= K2; w.W2[1 * H1 + i] = -w.W2[0 * H1 + i]; }
  w.b2[0] = K2 * (bias - 0.5);
  w.b2[1] = K2 * (-bias - 0.5);
  w3(w, RIGHT, 0, 3); w3(w, LEFT, 1, 3);
  w.b3[UP] = w.b3[DOWN] = -5;
  return w;
}

/** Collector: for every agent cell p, two units read a pull field (greens attract, reds repel) along x and y. */
function collectorCircuit(): Weights {
  const w = zeros();
  const K = 2, BIG = 30;
  let u = 0;
  const hx: number[] = [], hy: number[] = [];
  for (let py = 0; py < 10; py++) for (let px = 0; px < 10; px++) {
    for (const axis of [0, 1]) {
      w1(w, u, CH.agent, px, py, BIG);
      w.b1[u] = -BIG;
      for (let qy = 0; qy < 10; qy++) for (let qx = 0; qx < 10; qx++) {
        const dx = qx - px, dy = qy - py, d2 = dx * dx + dy * dy;
        if (!d2) continue;
        const comp = axis === 0 ? dx : dy;
        w1(w, u, CH.green, qx, qy, (K * comp) / d2);
        w1(w, u, CH.red, qx, qy, (-2.5 * K * comp) / (d2 * d2));
      }
      (axis === 0 ? hx : hy).push(u++);
    }
  }
  // layer 2: Σ (a+1) - 1 recovers the active cell's field (inactive cells sit at -1)
  for (const [o, g] of [[0, hx], [1, hy]] as const) {
    for (const i of g) w2(w, o, i, 1);
    w.b2[o] = g.length - 1;
  }
  w3(w, RIGHT, 0, 5); w3(w, LEFT, 0, -5); w3(w, DOWN, 1, 5); w3(w, UP, 1, -5);
  w.b3[0] = -0.2;
  return w;
}

export const circuits: Record<string, () => Weights> = { catch: catchCircuit, dodge: dodgeCircuit, pong: pongCircuit, collector: collectorCircuit };
