// Draws a game purely from Bit's observation (what you see is exactly what Bit sees),
// with a per-game art style on top.
import { CH, idx } from '../core/obs';

const COL = { red: '#ff5d6c', green: '#4fe08a', blue: '#4fb3ff', wall: '#2f3d5c' };

function on(o: Float32Array, c: number, x: number, y: number) {
  return x >= 0 && y >= 0 && x < 10 && y < 10 && o[idx(c, x, y)] > 0;
}

type Ctx = CanvasRenderingContext2D;

function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}
function dot(ctx: Ctx, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}
function glow(ctx: Ctx, color: string, blur: number) {
  ctx.shadowColor = color;
  ctx.shadowBlur = blur;
}

function grid(ctx: Ctx, S: number, color = '#1a2438') {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  for (let i = 1; i < 10; i++) {
    ctx.beginPath(); ctx.moveTo(i * S, 0); ctx.lineTo(i * S, 10 * S); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i * S); ctx.lineTo(10 * S, i * S); ctx.stroke();
  }
}

// ---------- backgrounds ----------
function background(ctx: Ctx, gameId: string, S: number, t: number) {
  const W = 10 * S;
  if (gameId === 'flutter') {
    const g = ctx.createLinearGradient(0, 0, 0, W);
    g.addColorStop(0, '#1b2350'); g.addColorStop(1, '#3b2a4f');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, W);
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    for (let i = 0; i < 5; i++) {
      const x = ((i * 157 - t * 0.02) % (W + 120) + W + 120) % (W + 120) - 60;
      rr(ctx, x, (i * 97) % (W * 0.6) + 20, 110, 26, 13);
    }
    return;
  }
  if (gameId === 'swarm') {
    ctx.fillStyle = '#070912'; ctx.fillRect(0, 0, W, W);
    for (let i = 0; i < 60; i++) {
      const x = (i * 97) % W, y = ((i * 61 + t * 0.03 * (1 + (i % 3))) % W);
      ctx.fillStyle = `rgba(255,255,255,${0.15 + (i % 4) * 0.12})`;
      ctx.fillRect(x, y, 2, 2);
    }
    return;
  }
  if (gameId === 'crossing') {
    for (let y = 0; y < 10; y++) {
      const lane = y >= 1 && y <= 8 && y !== 5;
      ctx.fillStyle = lane ? '#22262f' : y === 0 ? '#0e2a44' : '#1d3a2a';
      ctx.fillRect(0, y * S, W, S);
      if (lane && y !== 4 && y !== 8) {
        ctx.fillStyle = 'rgba(255,220,120,0.35)';
        for (let x = 0; x < 10; x++) ctx.fillRect(x * S + S * 0.2, (y + 1) * S - 1.5, S * 0.6, 3);
      }
    }
    // finish line checkers
    for (let x = 0; x < 20; x++) for (let k = 0; k < 2; k++) {
      ctx.fillStyle = (x + k) % 2 ? 'rgba(255,255,255,0.18)' : 'rgba(79,179,255,0.35)';
      ctx.fillRect(x * S / 2, k * S / 2, S / 2, S / 2);
    }
    return;
  }
  if (gameId === 'ring') {
    ctx.fillStyle = '#0f1420'; ctx.fillRect(0, 0, W, W);
    const g = ctx.createRadialGradient(W / 2, W / 2, S, W / 2, W / 2, W * 0.6);
    g.addColorStop(0, '#3a2f3a'); g.addColorStop(1, '#241e2a');
    ctx.fillStyle = g; ctx.fillRect(S * 0.5, S * 0.5, W - S, W - S);
    return;
  }
  ctx.fillStyle = '#121a2a';
  ctx.fillRect(0, 0, W, W);
  grid(ctx, S);
}

// ---------- sprites ----------
function alien(ctx: Ctx, px: number, py: number, S: number, t: number) {
  const pat = Math.floor(t / 400) % 2
    ? ['..#...#..', '...###...', '..#####..', '.##.#.##.', '#########', '#.#...#.#', '...#.#...']
    : ['..#...#..', '#..###..#', '#.#####.#', '###.#.###', '#########', '..#...#..', '.#.....#.'];
  const u = (S * 0.8) / 9;
  ctx.fillStyle = COL.red;
  glow(ctx, COL.red, S * 0.3);
  pat.forEach((row, j) => [...row].forEach((c, i) => c === '#' && ctx.fillRect(px + S * 0.1 + i * u, py + S * 0.18 + j * u, u + 0.5, u + 0.5)));
  ctx.shadowBlur = 0;
}

function car(ctx: Ctx, px: number, py: number, S: number, dir: number) {
  ctx.fillStyle = COL.red;
  glow(ctx, COL.red, S * 0.25);
  rr(ctx, px + S * 0.06, py + S * 0.2, S * 0.88, S * 0.6, S * 0.16);
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(10,14,24,0.65)';
  rr(ctx, px + S * (dir > 0 ? 0.48 : 0.22), py + S * 0.28, S * 0.3, S * 0.44, S * 0.08);
  ctx.fillStyle = '#fff6b0';
  const hx = dir > 0 ? px + S * 0.9 : px + S * 0.1;
  dot(ctx, hx, py + S * 0.32, S * 0.06);
  dot(ctx, hx, py + S * 0.68, S * 0.06);
}

function bitFace(ctx: Ctx, cx: number, cy: number, S: number, t: number, look = 0) {
  ctx.fillStyle = '#0b0f17';
  const blink = Math.floor(t / 900) % 6 === 0 && t % 900 < 120;
  for (const dx of [-S * 0.15, S * 0.15]) {
    if (blink) ctx.fillRect(cx + dx - S * 0.07, cy, S * 0.14, S * 0.03);
    else dot(ctx, cx + dx + look * S * 0.04, cy, S * 0.07);
  }
}

// ---------- boxing (Ring): top-down boxers whose gloves move ----------

/** What happened on the last step, so the ring can animate punches the observation can't show. */
export interface PunchFx {
  events: string[];
  action: number; // Bit's last action (its punch direction)
  prev: Float32Array; // observation before the step (where the opponent's glove target was)
  at: number; // performance.now() when the step happened
}

const PUNCH_MS = 260;
const ACTION_VEC: [number, number][] = [[0, 0], [0, -1], [0, 1], [-1, 0], [1, 0]];

function cellOf(o: Float32Array, c: number): [number, number] | null {
  for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) if (on(o, c, x, y)) return [x, y];
  return null;
}

/** 0 -> 1 -> 0 over PUNCH_MS: a jab that snaps out and comes back. */
function jab(fx: PunchFx | undefined, now: number) {
  if (!fx) return 0;
  const k = (now - fx.at) / PUNCH_MS;
  return k < 0 || k > 1 ? 0 : Math.sin(Math.PI * Math.min(1, k * 1.25));
}

function boxer(
  ctx: Ctx, S: number, cx: number, cy: number, face: number, body: string, glove: string, t: number,
  punch: { side: -1 | 1; ext: number; dir: number } | null, cocked: -1 | 0 | 1, wobble: number, isBit = false,
) {
  const bob = Math.sin(t / 160 + cx) * S * 0.03;
  const shake = wobble * Math.sin(t / 25) * S * 0.08;
  if (isBit) {
    // Bit keeps its usual look: the glowing rounded block with eyes, now looking at the opponent
    ctx.fillStyle = body;
    glow(ctx, body, S * 0.4);
    rr(ctx, cx + shake - S * 0.42, cy + bob - S * 0.38, S * 0.84, S * 0.76, S * 0.22);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#0b0f17';
    const lx = Math.cos(face) * S * 0.06, ly = Math.sin(face) * S * 0.06;
    const blink = Math.floor(t / 900) % 6 === 0 && t % 900 < 120;
    for (const dx of [-S * 0.15, S * 0.15]) {
      if (blink) ctx.fillRect(cx + shake + dx - S * 0.07, cy + bob - S * 0.04, S * 0.14, S * 0.03);
      else dot(ctx, cx + shake + dx + lx, cy + bob - S * 0.04 + ly, S * 0.07);
    }
  } else {
    ctx.save();
    ctx.translate(cx + shake, cy + bob);
    // shoulders: an ellipse across the facing direction
    ctx.rotate(face);
    ctx.fillStyle = body;
    glow(ctx, body, S * 0.3);
    ctx.beginPath(); ctx.ellipse(0, 0, S * 0.3, S * 0.56, 0, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    // head (top-down) with a little hair swirl
    ctx.fillStyle = '#f1c9a5';
    dot(ctx, S * 0.03, 0, S * 0.26);
    ctx.fillStyle = 'rgba(40,24,16,.55)';
    ctx.beginPath(); ctx.arc(-S * 0.03, 0, S * 0.21, Math.PI * 0.55, Math.PI * 1.45); ctx.fill();
    ctx.restore();
  }
  // gloves: two fists at the front shoulders; a punching glove shoots out
  for (const side of [-1, 1] as const) {
    const ang = face + side * 1.05, reach = S * 0.46;
    let gx = cx + Math.cos(ang) * reach, gy = cy + Math.sin(ang) * reach;
    if (cocked === side) { // wind-up: pull the fist back by the ear
      gx -= Math.cos(face) * S * 0.26; gy -= Math.sin(face) * S * 0.26;
    }
    if (punch && punch.side === side && punch.ext > 0) {
      const d = S * 0.75 * punch.ext;
      gx += Math.cos(punch.dir) * d; gy += Math.sin(punch.dir) * d;
      // arm
      ctx.strokeStyle = isBit ? '#8090b0' : '#f1c9a5'; ctx.lineWidth = S * (isBit ? 0.1 : 0.14); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(ang) * S * 0.3, cy + Math.sin(ang) * S * 0.3); ctx.lineTo(gx, gy); ctx.stroke();
    }
    ctx.fillStyle = glove;
    glow(ctx, glove, S * 0.25);
    dot(ctx, gx + shake, gy + bob, S * 0.21);
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255,255,255,.45)';
    dot(ctx, gx + shake - S * 0.06, gy + bob - S * 0.07, S * 0.06);
  }
}

function impact(ctx: Ctx, x: number, y: number, S: number, k: number, color: string) {
  if (k <= 0) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = k;
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const r = (i % 2 ? 0.18 : 0.42) * S * (0.7 + 0.5 * (1 - k));
    const a = (i / 16) * Math.PI * 2;
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.globalAlpha = 1;
}

function drawBoxing(ctx: Ctx, o: Float32Array, S: number, accent: string, t: number, fx?: PunchFx) {
  const me = cellOf(o, CH.agent), opp = cellOf(o, CH.red);
  if (!me || !opp) return;
  const c = (p: [number, number]) => [(p[0] + 0.5) * S, (p[1] + 0.5) * S] as const;
  const [mx, my] = c(me), [ox, oy] = c(opp);
  const faceMe = Math.atan2(oy - my, ox - mx), faceOpp = Math.atan2(my - oy, mx - ox);
  const k = jab(fx, t);
  const ev = fx?.events ?? [];
  // the glove target the opponent is aiming at (faint pulsing mark on the canvas floor)
  const target = cellOf(o, CH.blue);
  if (target) {
    ctx.strokeStyle = `rgba(255,107,107,${0.35 + 0.3 * Math.sin(t / 70)})`;
    ctx.lineWidth = 3; ctx.setLineDash([6, 6]);
    ctx.beginPath(); ctx.arc((target[0] + 0.5) * S, (target[1] + 0.5) * S, S * 0.4, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
  }
  const step = fx ? Math.floor(fx.at / PUNCH_MS) : 0; // alternate left/right jabs
  // Bit's punch (any swing at the opponent: landed or blocked)
  const myPunch = ev.includes('hit:opponent') || ev.includes('blocked')
    ? { side: (step % 2 ? 1 : -1) as -1 | 1, ext: k, dir: Math.atan2(ACTION_VEC[fx!.action][1], ACTION_VEC[fx!.action][0]) }
    : null;
  // the opponent's punch towards the cell it marked before the step
  let oppPunch: { side: -1 | 1; ext: number; dir: number } | null = null;
  if (fx && (ev.includes('hit:bit') || ev.includes('whiff'))) {
    const tg = cellOf(fx.prev, CH.blue) ?? me;
    oppPunch = { side: 1, ext: k, dir: Math.atan2((tg[1] + 0.5) * S - oy, (tg[0] + 0.5) * S - ox) };
  }
  const open = on(o, CH.green, opp[0], opp[1]);
  boxer(ctx, S, ox, oy, faceOpp, COL.red, '#ffefe8', t, oppPunch, target ? 1 : 0, open ? 0.6 : ev.includes('hit:opponent') ? k : 0);
  boxer(ctx, S, mx, my, faceMe, accent, '#ffffff', t, myPunch, 0, ev.includes('hit:bit') ? k : 0, true);
  if (open) {
    ctx.fillStyle = '#ffe66b';
    for (let i = 0; i < 3; i++) {
      const a = t / 200 + (i * Math.PI * 2) / 3;
      dot(ctx, ox + Math.cos(a) * S * 0.42, oy - S * 0.42 + Math.sin(a) * S * 0.12, S * 0.07);
    }
  }
  if (ev.includes('hit:opponent')) impact(ctx, ox, oy, S, k, 'rgba(255,230,107,.9)');
  if (ev.includes('hit:bit')) impact(ctx, mx, my, S, k, 'rgba(255,107,107,.9)');
  if (ev.includes('blocked') && myPunch) {
    ctx.fillStyle = `rgba(200,215,255,${0.6 * k})`;
    ctx.font = `700 ${S * 0.3}px "Space Grotesk", sans-serif`; ctx.textAlign = 'center';
    ctx.fillText('block', ox, oy - S * 0.6);
  }
}

export function drawObs(ctx: Ctx, o: Float32Array, gameId: string, accent: string, t: number, fx?: PunchFx) {
  const S = ctx.canvas.width / 10;
  ctx.clearRect(0, 0, 10 * S, 10 * S);
  background(ctx, gameId, S, t);

  // walls / bodies / ropes
  if (gameId === 'ring') {
    ctx.strokeStyle = '#d9d0c0';
    for (const [k, c] of [[0.35, '#ff6b4a'], [0.5, '#e6ecff'], [0.65, '#4fb3ff']] as const) {
      ctx.strokeStyle = c; ctx.lineWidth = 3;
      ctx.strokeRect(S * k, S * k, 10 * S - 2 * S * k, 10 * S - 2 * S * k);
    }
    ctx.fillStyle = '#c9ccd6';
    for (const [x, y] of [[0, 0], [9, 0], [0, 9], [9, 9]]) rr(ctx, x * S + S * 0.15, y * S + S * 0.15, S * 0.7, S * 0.7, S * 0.2);
    drawBoxing(ctx, o, S, accent, t, fx);
    return;
  } else if (gameId === 'snake') {
    for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) {
      if (!on(o, CH.wall, x, y)) continue;
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.75;
      rr(ctx, x * S + S * 0.1, y * S + S * 0.1, S * 0.8, S * 0.8, S * 0.3);
      // join neighbouring segments
      if (on(o, CH.wall, x + 1, y) || on(o, CH.agent, x + 1, y) || on(o, CH.trail, x + 1, y)) ctx.fillRect(x * S + S * 0.5, y * S + S * 0.18, S, S * 0.64);
      if (on(o, CH.wall, x, y + 1) || on(o, CH.agent, x, y + 1) || on(o, CH.trail, x, y + 1)) ctx.fillRect(x * S + S * 0.18, y * S + S * 0.5, S * 0.64, S);
      ctx.globalAlpha = 1;
    }
  } else {
    for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) {
      if (!on(o, CH.wall, x, y)) continue;
      if (gameId === 'flutter') {
        const g = ctx.createLinearGradient(x * S, 0, (x + 1) * S, 0);
        g.addColorStop(0, '#5a7a3a'); g.addColorStop(0.5, '#8fbf55'); g.addColorStop(1, '#4a6a2e');
        ctx.fillStyle = g;
        ctx.fillRect(x * S + S * 0.08, y * S, S * 0.84, S);
        const capTop = !on(o, CH.wall, x, y + 1) && y < 9, capBot = !on(o, CH.wall, x, y - 1) && y > 0;
        if (capTop || capBot) { ctx.fillStyle = '#a6d86a'; rr(ctx, x * S, y * S + (capTop ? S * 0.6 : 0), S, S * 0.4, 4); }
      } else {
        ctx.fillStyle = COL.wall;
        rr(ctx, x * S + 1, y * S + 1, S - 2, S - 2, S * 0.12);
      }
    }
  }

  // trails (motion ghosts)
  if (gameId !== 'snake' && gameId !== 'crossing') {
    for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) {
      if (!on(o, CH.trail, x, y)) continue;
      ctx.fillStyle = 'rgba(200,215,255,0.12)';
      dot(ctx, x * S + S / 2, y * S + S / 2, S * 0.26);
    }
  }

  // objects
  for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) {
    const px = x * S, py = y * S, cx = px + S / 2, cy = py + S / 2;
    if (on(o, CH.red, x, y)) {
      if (gameId === 'swarm') alien(ctx, px, py, S, t);
      else if (gameId === 'crossing') car(ctx, px, py, S, on(o, CH.trail, (x + 9) % 10, y) ? 1 : -1);
      else if (gameId === 'dodge') {
        ctx.fillStyle = COL.red; glow(ctx, COL.red, S * 0.35);
        ctx.beginPath();
        for (let k = 0; k < 7; k++) {
          const a = (k / 7) * Math.PI * 2 + 0.3, rad = S * (0.32 + 0.04 * ((k * 37) % 3));
          ctx.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
        }
        ctx.closePath(); ctx.fill();
      } else if (gameId === 'snake') {
        ctx.fillStyle = '#b05cff'; glow(ctx, '#b05cff', S * 0.3);
        for (const [dx, dy] of [[-0.12, 0.05], [0.12, 0.05], [0, -0.13]]) dot(ctx, cx + dx * S, cy + dy * S, S * 0.13);
      } else {
        ctx.fillStyle = COL.red; glow(ctx, COL.red, S * 0.35); dot(ctx, cx, cy, S * 0.3);
      }
      ctx.shadowBlur = 0;
    }
    if (on(o, CH.green, x, y)) {
      glow(ctx, COL.green, S * 0.35);
      if (gameId === 'snake') {
        ctx.fillStyle = '#ff5d6c'; dot(ctx, cx, cy + S * 0.04, S * 0.3);
        ctx.fillStyle = COL.green; rr(ctx, cx, cy - S * 0.38, S * 0.18, S * 0.12, 3);
      } else if (gameId === 'swarm') {
        ctx.strokeStyle = COL.green; ctx.lineWidth = 3; ctx.beginPath();
        for (let k = 0; k <= 4; k++) ctx.lineTo(cx + (k % 2 ? 0.12 : -0.12) * S, py + S * (0.15 + k * 0.17));
        ctx.stroke();
      } else if (gameId === 'flutter' || gameId === 'crossing' || gameId === 'maze' || gameId === 'dodge') {
        ctx.fillStyle = '#ffd23f'; glow(ctx, '#ffd23f', S * 0.35); dot(ctx, cx, cy, S * 0.24);
        ctx.fillStyle = '#b8860b'; dot(ctx, cx, cy, S * 0.12);
      } else {
        ctx.fillStyle = COL.green; dot(ctx, cx, cy, S * 0.3);
      }
      ctx.shadowBlur = 0;
    }
    if (on(o, CH.blue, x, y)) {
      if (gameId === 'crossing') continue; // finish line is drawn in the background
      ctx.fillStyle = COL.blue; glow(ctx, COL.blue, S * 0.4);
      if (gameId === 'swarm') rr(ctx, cx - S * 0.06, py + S * 0.05, S * 0.12, S * 0.9, 4);
      else if (gameId === 'maze') {
        rr(ctx, px + S * 0.14, py + S * 0.14, S * 0.72, S * 0.72, S * 0.18);
        ctx.shadowBlur = 0; ctx.fillStyle = '#0b1830';
        rr(ctx, px + S * 0.34, py + S * 0.3, S * 0.32, S * 0.56, S * 0.12);
      } else if (gameId === 'collector') {
        ctx.beginPath();
        ctx.moveTo(cx, py + S * 0.16); ctx.lineTo(px + S * 0.82, cy); ctx.lineTo(cx, py + S * 0.84); ctx.lineTo(px + S * 0.18, cy);
        ctx.closePath(); ctx.fill();
      } else dot(ctx, cx, cy, S * 0.3);
      ctx.shadowBlur = 0;
    }
  }

  // Bit: contiguous agent cells per row become one body (a paddle) with eyes in the middle
  for (let y = 0; y < 10; y++) {
    let x = 0;
    while (x < 10) {
      if (!on(o, CH.agent, x, y)) { x++; continue; }
      let x2 = x;
      while (x2 + 1 < 10 && on(o, CH.agent, x2 + 1, y)) x2++;
      const bx = x * S + S * 0.08, bw = (x2 - x + 1) * S - S * 0.16;
      ctx.fillStyle = accent;
      glow(ctx, accent, S * 0.4);
      if (gameId === 'flutter') {
        const rising = on(o, CH.trail, x, y + 1);
        const flap = rising ? -1 : 1;
        rr(ctx, bx, y * S + S * 0.16, bw, S * 0.68, S * 0.34);
        ctx.shadowBlur = 0;
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.beginPath();
        ctx.ellipse(bx + bw * 0.25, y * S + S * 0.5, S * 0.22, S * 0.1, flap * 0.6, 0, Math.PI * 2);
        ctx.fill();
      } else if (gameId === 'swarm') {
        ctx.beginPath();
        ctx.moveTo(bx, y * S + S * 0.88); ctx.lineTo(bx + bw / 2, y * S + S * 0.1); ctx.lineTo(bx + bw, y * S + S * 0.88);
        ctx.closePath(); ctx.fill();
      } else rr(ctx, bx, y * S + S * 0.12, bw, S * 0.76, S * 0.22);
      ctx.shadowBlur = 0;
      bitFace(ctx, bx + bw / 2, y * S + S * (gameId === 'swarm' ? 0.6 : 0.46), S * (gameId === 'swarm' ? 0.8 : 1), t);
      x = x2 + 1;
    }
  }
}

/** Agent centre in pixels (for particle bursts), or the canvas centre. */
export function agentCenter(o: Float32Array, S: number): [number, number] {
  let sx = 0, sy = 0, n = 0;
  for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) if (on(o, CH.agent, x, y)) { sx += x; sy += y; n++; }
  return n ? [(sx / n + 0.5) * S, (sy / n + 0.5) * S] : [5 * S, 5 * S];
}

/** Small heatmap of values in [-max, max]. */
export function drawHeat(ctx: Ctx, vals: ArrayLike<number>, cols: number, rows: number, max: number) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  const cw = W / cols, ch = H / rows;
  ctx.fillStyle = '#0d1422';
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < cols * rows && i < vals.length; i++) {
    const v = Math.max(-1, Math.min(1, vals[i] / (max || 1)));
    const a = Math.abs(v);
    ctx.fillStyle = v >= 0 ? `rgba(255,170,80,${a})` : `rgba(90,170,255,${a})`;
    ctx.fillRect((i % cols) * cw + 0.5, Math.floor(i / cols) * ch + 0.5, cw - 1, ch - 1);
  }
}
