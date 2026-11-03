// build.mjs — write Bit's weights IN CODE, then save them. Run: node build.mjs
// Do not run the network or score it here; use `node try.mjs` for that (it has a budget).
import { zeros, idx, CH, ARCH, saveWeights, weightStats } from './lib.mjs';

const [IN, H1, H2, OUT] = ARCH; // 600, 256, 64, 5
const w = zeros(); // { W1: Float32Array(256*600), b1(256), W2(64*256), b2(64), W3(5*64), b3(5) }, row-major [out][in]

// helpers: connect input cell (channel, x, y) -> hidden-1 unit u, etc.
const in2h1 = (u, ch, x, y, v) => { w.W1[u * IN + idx(ch, x, y)] += v; };
const h1h2 = (o, u, v) => { w.W2[o * H1 + u] += v; };
const h2out = (a, o, v) => { w.W3[a * H2 + o] += v; };
// actions: 0 noop, 1 up, 2 down, 3 left, 4 right

// TODO: your circuit here

saveWeights(w, 'weights.json');
console.log('saved weights.json', weightStats(w));
