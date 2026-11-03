import './styles.css';
import starterRecipes from '../recipes/starter.json';
import { GAMES, getGame } from './core/games/index';
import type { GameDef, GameInstance, Objective } from './core/game';
import { scoreEvents } from './core/game';
import { blend, chooseAction, decodeWeights, forward, newActivations, zeros, ARCH, type Weights } from './core/model';
import { ACTIONS, CHANNEL_NAMES, OBS_SIZE } from './core/obs';
import { mulberry32 } from './core/rng';
import { bitSVG, pillSVG } from './ui/art';
import { agentCenter, drawHeat, drawObs, type PunchFx } from './ui/render';

// ---------- types ----------
interface PillMeta {
  id: string; name: string; game: string; recipe: string; objective: Objective; author: 'opus' | 'human'; notes: string;
  heldout: { score: number; baseline: number; episodes: number };
  brew?: { tries: number[]; model: string; seconds: number };
}
interface Starter { id: string; name: string; game: string; recipe: string }
type BrewEvent =
  | { type: 'phase'; text: string } | { type: 'say'; text: string } | { type: 'tool'; text: string }
  | { type: 'try'; try: number; budget: number; mean: number; silly?: number }
  | { type: 'done'; pill: PillMeta } | { type: 'error'; text: string };
interface ActiveBrew { id: string; name: string; game: string; tries: number[]; silly?: number; status: 'brewing' | 'done' | 'failed' }

// Pills are static files under public/pills, so the lab also runs as a static site (GitHub Pages).
// Brewing needs the local lab server (it drives the claude CLI); without it the station explains how to run it.
const BASE = import.meta.env.BASE_URL;
const REPO_URL = 'https://github.com/lusob/model-booster';
const BREW_GUIDE = `${REPO_URL}#brew-your-own-pills`;

// ---------- state ----------
const S = {
  game: GAMES[0] as GameDef<any>,
  objective: GAMES[0].defaultObjective as Objective,
  pill: null as PillMeta | null,
  pillWeights: zeros(),
  zero: zeros(),
  weights: zeros(),
  dose: 0,
  inst: null as GameInstance | null,
  seed: 1 + Math.floor(Math.random() * 1e6),
  rand: mulberry32(7),
  obs: new Float32Array(OBS_SIZE),
  act: newActivations(),
  lastAction: 0,
  score: 0,
  episodeEvents: {} as Record<string, number>,
  history: [] as number[],
  speed: 8,
  running: true,
  pills: [] as PillMeta[],
  starters: [] as Starter[],
  brews: [] as ActiveBrew[],
  watching: null as string | null,
  serverOn: false,
  selectedStarter: null as Starter | null,
  hoverUnit: -1,
};

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const fmt = (n: number) => (Math.abs(n) >= 100 ? n.toFixed(0) : n.toFixed(1));

// ---------- layout ----------
$('#app').innerHTML = `
<div class="lab">
  <header class="head">
    <div><h1>Model <span>Booster</span> Lab</h1>
    <p>Bit is a tiny neural net with no training. Opus brews <em>smart pills</em> by writing its weights directly — weight-space programming.</p></div>
    <div class="status off" id="status">lab server offline</div>
  </header>

  <section class="panel shelf"><h2>Pill shelf</h2><div class="list" id="shelf"></div></section>

  <section class="panel chamber">
    <div class="chamber-top">
      <div class="bit" id="bit"></div>
      <div class="chamber-title"><div class="t" id="ctitle"></div><div class="s" id="csub"></div></div>
      <div class="games" id="games"></div>
    </div>
    <div class="stage">
      <div class="screen"><canvas id="screen" width="560" height="560"></canvas><div class="flash" id="flash"></div></div>
      <div class="scoreboard">
        <div class="stat"><div class="k">Score this round</div><div class="v" id="score">0</div></div>
        <div class="stat"><div class="k">Last rounds</div><div class="v small" id="hist">—</div></div>
        <div class="stat"><div class="k">Events</div><div class="events-list" id="events">—</div></div>
        <div class="stat"><div class="k">Lab grade (held-out)</div><div class="v small" id="grade">silly Bit, no pill</div></div>
      </div>
    </div>
    <div class="controls">
      <label class="dose">Dose <input type="range" id="dose" min="0" max="1" step="0.01" value="0"><output id="doseOut">0%</output></label>
      <label class="speed">Speed <input type="range" id="speed" min="1" max="30" value="8"></label>
      <button class="btn" id="pause">Pause</button>
      <button class="btn" id="next">New level</button>
      <button class="btn" id="spit">Spit out pill</button>
    </div>
  </section>

  <section class="panel brain">
    <div><h2>Bit's brain</h2>
      <div class="layer-label"><span>hidden 1 · 256 tanh</span><span>hover a cell</span></div>
      <canvas id="h1" width="256" height="256"></canvas></div>
    <div><div class="layer-label"><span>hidden 2 · 64 tanh</span><span></span></div><canvas id="h2" width="256" height="64"></canvas></div>
    <div><div class="layer-label"><span>action logits</span><span id="chosen"></span></div><div class="logits" id="logits"></div></div>
    <div><div class="layer-label"><span id="rflabel">what hidden-1 unit looks at</span><span></span></div><div class="rf" id="rf"></div></div>
    <div class="notes" id="notes"></div>
  </section>

  <section class="panel station">
    <div>
      <h2>Brewing station</h2>
      <div class="recipes" id="recipes"></div>
      <textarea id="recipe" placeholder="Write your own recipe… e.g. “In Catch, chase blue balls and run away from red ones.”"></textarea>
      <div class="brew-row">
        <select id="brewGame"></select>
        <button class="btn primary" id="brew">Brew pill with Opus</button>
        <span class="hint" id="brewHint"></span>
      </div>
      <div class="offline-note" id="offlineNote" hidden>
        <b>This online lab is a showcase.</b> Bit and every pill on the shelf run right here in your browser, but brewing new
        pills needs Opus and a small lab server on your own computer. <a href="${BREW_GUIDE}" target="_blank" rel="noopener">Install the lab locally
        and brew your own pills →</a>
      </div>
    </div>
    <div>
      <div class="log-head"><h2 id="logTitle">Opus's notebook</h2><svg class="spark" id="spark" viewBox="0 0 160 34"></svg></div>
      <div class="log" id="log"><div class="tool">Pick a recipe and press Brew. Opus will design a circuit, write the weights in code,
test them with a small budget of practice games, and bottle the result.</div></div>
    </div>
  </section>
</div>`;

const ctx = ($<HTMLCanvasElement>('#screen')).getContext('2d')!;
const h1ctx = ($<HTMLCanvasElement>('#h1')).getContext('2d')!;
const h2ctx = ($<HTMLCanvasElement>('#h2')).getContext('2d')!;

// receptive field canvases (one per input channel)
$('#rf').innerHTML = CHANNEL_NAMES.map((n) => `<div><canvas width="50" height="50"></canvas>${n}</div>`).join('');
const rfCtx = [...document.querySelectorAll<HTMLCanvasElement>('#rf canvas')].map((c) => c.getContext('2d')!);

$('#logits').innerHTML = ACTIONS.map((a) => `<div class="logit"><span>${a}</span><div class="bar"><i></i></div><span>0</span></div>`).join('');

// ---------- game / pill switching ----------
function accent() { return S.pill && S.dose > 0.5 ? getGame(S.pill.game).color : S.game.color; }

function setGame(game: GameDef<any>, objective?: Objective) {
  S.game = game;
  S.objective = objective ?? game.defaultObjective;
  S.history = [];
  newLevel();
  renderChrome();
}

function newLevel() {
  S.seed = 1 + Math.floor(Math.random() * 1e6);
  S.inst = S.game.create(S.seed, S.game.parseConfig(S.objective.config));
  S.rand = mulberry32(S.seed ^ 77);
  S.score = 0;
  S.episodeEvents = {};
  S.inst.observe(S.obs);
}

function setDose(d: number) {
  S.dose = d;
  blend(S.zero, S.pillWeights, d, S.weights);
  ($<HTMLInputElement>('#dose')).value = String(d);
  $('#doseOut').textContent = `${Math.round(d * 100)}%`;
  renderBit();
  renderRF();
}

function renderBit() {
  const el = $('#bit');
  const color = S.pill ? getGame(S.pill.game).color : '#7cf6c8';
  el.innerHTML = bitSVG(S.pill ? S.dose : 0, color);
  el.classList.toggle('smart', !!S.pill && S.dose > 0.5);
  el.style.setProperty('--glow', color);
}

function renderChrome() {
  $('#ctitle').textContent = S.pill ? `Bit on “${S.pill.name}”` : 'Silly Bit (no pill)';
  $('#csub').textContent = S.pill ? S.pill.recipe : `${S.game.name}: ${S.game.blurb} Bit has all-zero weights, so it just wanders.`;
  $('#games').innerHTML = GAMES.map((g) => `<button class="chip ${g.id === S.game.id ? 'on' : ''}" style="--gc:${g.color}" data-game="${g.id}">${g.name}</button>`).join('');
  const g = S.pill?.heldout;
  $('#grade').innerHTML = g
    ? `<b style="color:var(--good)">${fmt(g.score)}</b> avg with pill<br>${fmt(g.baseline)} avg silly<br><span style="color:var(--ink-faint)">${g.episodes} unseen levels</span>`
    : 'silly Bit, no pill';
  $('#notes').innerHTML = S.pill
    ? `<b>${S.pill.author === 'opus' ? 'How Opus wired it' : 'Hand-wired circuit'}</b>\n${esc(S.pill.notes || '(no notes)')}` +
      (S.pill.brew ? `\n\n<b>Brew</b>: ${S.pill.brew.tries.length} test tries, ${Math.round(S.pill.brew.seconds / 60)} min, ${esc(S.pill.brew.model)}` : '')
    : 'Give Bit a pill from the shelf. Then drag the dose slider to watch its behaviour change as the weights blend from zero to the pill.';
  renderShelf();
  renderBit();
}

async function swallow(p: PillMeta, from?: HTMLElement) {
  const res = await fetch(S.serverOn ? `/api/pills/${p.id}` : `${BASE}pills/${p.id}.json`);
  if (!res.ok || !res.headers.get('content-type')?.includes('json')) {
    logLine('error', `Could not load pill “${p.name}” (${res.status}).`);
    return;
  }
  const full = await res.json();
  const w: Weights = decodeWeights(full.weights);
  if (from) await flyPill(from);
  S.pill = p;
  S.pillWeights = w;
  setGame(getGame(p.game), p.objective);
  $('#bit').classList.remove('gulp');
  void $('#bit').offsetWidth;
  $('#bit').classList.add('gulp');
  // dose ramps up so you can watch silly -> smart
  const t0 = performance.now();
  const ramp = (now: number) => {
    const t = Math.min(1, (now - t0) / 1400);
    setDose(t * t * (3 - 2 * t));
    if (t < 1) requestAnimationFrame(ramp);
  };
  setDose(0);
  requestAnimationFrame(ramp);
}

function flyPill(from: HTMLElement): Promise<void> {
  const svg = from.querySelector('.capsule');
  if (!svg) return Promise.resolve();
  const a = svg.getBoundingClientRect(), b = $('#bit').getBoundingClientRect();
  const clone = svg.cloneNode(true) as HTMLElement;
  clone.classList.add('flying');
  Object.assign(clone.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px` });
  document.body.appendChild(clone);
  requestAnimationFrame(() => {
    clone.style.transform = `translate(${b.left + b.width / 2 - a.left - a.width / 2}px, ${b.top + b.height / 2 - a.top - a.height / 2}px) scale(.4) rotate(200deg)`;
    clone.style.opacity = '0.2';
  });
  return new Promise((r) => setTimeout(() => { clone.remove(); r(); }, 700));
}

function spit() {
  S.pill = null;
  S.pillWeights = zeros();
  setDose(0);
  setGame(S.game);
}

// ---------- shelf ----------
function renderShelf() {
  const brewing = S.brews.filter((b) => b.status === 'brewing');
  const items = [
    ...brewing.map((b) => {
      const g = getGame(b.game);
      const last = b.tries.length ? `try ${b.tries.length}: ${fmt(b.tries[b.tries.length - 1])}` : 'designing…';
      return `<div class="pill brewing" data-brew="${b.id}" style="--pc:${g.color}">${pillSVG(g.color, { fill: 0.15 + 0.85 * Math.min(1, b.tries.length / 12), brewing: true })}
        <div><div class="name">${esc(b.name)}</div><div class="meta">brewing · ${esc(last)}</div></div></div>`;
    }),
    ...[...S.pills].reverse().map((p) => {
      const g = getGame(p.game);
      const gain = p.heldout.score - p.heldout.baseline;
      return `<button class="pill ${S.pill?.id === p.id ? 'active' : ''}" data-pill="${p.id}" style="--pc:${g.color}" title="${esc(p.recipe)}">${pillSVG(g.color)}
        <div><div class="name">${esc(p.name)}</div>
        <div class="meta">${g.name} · <b>${gain >= 0 ? '+' : ''}${fmt(gain)}</b> vs silly${p.author === 'human' ? ' · <span class="human">hand-wired</span>' : ''}</div></div></button>`;
    }),
  ];
  $('#shelf').innerHTML = items.join('') || '<div class="empty">No pills yet. Brew one below!</div>';
}

$('#shelf').addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-pill],[data-brew]');
  if (!el) return;
  if (el.dataset.brew) return watchBrew(el.dataset.brew);
  const p = S.pills.find((p) => p.id === el.dataset.pill);
  if (p) swallow(p, el);
});

// ---------- brain ----------
function renderBrain() {
  const a = S.act;
  drawHeat(h1ctx, a.h1, 16, 16, 1);
  if (S.hoverUnit >= 0) {
    const cw = 256 / 16;
    h1ctx.strokeStyle = '#7cf6c8';
    h1ctx.lineWidth = 2;
    h1ctx.strokeRect((S.hoverUnit % 16) * cw + 1, Math.floor(S.hoverUnit / 16) * cw + 1, cw - 2, cw - 2);
  }
  drawHeat(h2ctx, a.h2, 32, 2, 1);
  const max = Math.max(1, ...[...a.logits].map(Math.abs));
  document.querySelectorAll<HTMLElement>('.logit').forEach((el, i) => {
    const v = a.logits[i];
    const bar = el.querySelector('i') as HTMLElement;
    const w = (Math.abs(v) / max) * 50;
    bar.style.left = v >= 0 ? '50%' : `${50 - w}%`;
    bar.style.width = `${w}%`;
    el.classList.toggle('chosen', i === S.lastAction);
    (el.lastElementChild as HTMLElement).textContent = v.toFixed(2);
  });
  $('#chosen').textContent = `→ ${ACTIONS[S.lastAction]}`;
}

function renderRF() {
  const u = S.hoverUnit >= 0 ? S.hoverUnit : strongestUnit();
  $('#rflabel').textContent = u >= 0 ? `inputs feeding hidden-1 unit #${u}` : 'what hidden-1 units look at';
  const IN = ARCH[0];
  let max = 0;
  for (let i = 0; i < IN; i++) max = Math.max(max, Math.abs(S.weights.W1[u * IN + i] || 0));
  rfCtx.forEach((c, ch) => drawHeat(c, u >= 0 ? S.weights.W1.subarray(u * IN + ch * 100, u * IN + ch * 100 + 100) : new Float32Array(100), 10, 10, max));
}

function strongestUnit() {
  let best = -1, bv = 0;
  for (let u = 0; u < ARCH[1]; u++) {
    const v = S.act.h1[u] + 1; // units at rest sit near -1; pick the most excited one
    if (v > bv + 1e-3) { bv = v; best = u; }
  }
  return best;
}

$('#h1').addEventListener('mousemove', (e) => {
  const r = (e.target as HTMLElement).getBoundingClientRect();
  const x = Math.floor(((e.clientX - r.left) / r.width) * 16), y = Math.floor(((e.clientY - r.top) / r.height) * 16);
  S.hoverUnit = Math.max(0, Math.min(255, y * 16 + x));
  renderRF();
});
$('#h1').addEventListener('mouseleave', () => { S.hoverUnit = -1; });

// ---------- simulation loop ----------
let acc = 0, last = performance.now(), flashTimer = 0, shake = 0;
let fx: PunchFx | undefined;

// juice: sparks + floating points wherever Bit is when a scored event fires
interface Particle { x: number; y: number; vx: number; vy: number; life: number; color: string; text?: string }
const particles: Particle[] = [];
function burst(x: number, y: number, pts: number) {
  const color = pts > 0 ? '#7cf6c8' : '#ff6b6b';
  const n = Math.min(26, 8 + Math.abs(pts) * 3);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = 1.5 + Math.random() * 3.5;
    particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1, life: 1, color });
  }
  particles.push({ x, y: y - 10, vx: 0, vy: -1.2, life: 1.4, color, text: `${pts > 0 ? '+' : ''}${fmt(pts)}` });
  if (pts < 0) shake = Math.min(14, 4 + Math.abs(pts));
  if (particles.length > 400) particles.splice(0, particles.length - 400);
}
function drawParticles(dt: number) {
  const k = dt / 16;
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx * k; p.y += p.vy * k; p.vy += (p.text ? 0 : 0.15) * k;
    p.life -= 0.025 * k;
    if (p.life <= 0) { particles.splice(i, 1); continue; }
    ctx.globalAlpha = Math.min(1, p.life);
    ctx.fillStyle = p.color;
    if (p.text) {
      ctx.font = '700 26px "Space Grotesk", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(p.text, p.x, p.y);
    } else {
      ctx.beginPath(); ctx.arc(p.x, p.y, 3 * p.life + 1, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

function step() {
  if (!S.inst) return;
  S.inst.observe(S.obs);
  forward(S.weights, S.obs, S.act);
  S.lastAction = chooseAction(S.act.logits, S.rand);
  const [ax, ay] = agentCenter(S.obs, ctx.canvas.width / 10);
  const prev = S.obs.slice();
  const res = S.inst.step(S.lastAction);
  fx = { events: res.events, action: S.lastAction, prev, at: performance.now() };
  const gained = scoreEvents(res.events.filter((e) => e !== 'tick'), S.objective);
  if (gained !== 0) burst(ax, ay, gained);
  S.score += scoreEvents(res.events, S.objective);
  for (const ev of res.events) if (ev !== 'tick' && ev !== 'move') S.episodeEvents[ev] = (S.episodeEvents[ev] ?? 0) + 1;
  S.inst.observe(S.obs);
  if (res.done) {
    S.history.push(S.score);
    if (S.history.length > 6) S.history.shift();
    showFlash(`Round over<br><span style="font-size:40px">${fmt(S.score)}</span>`);
    flashTimer = 1100;
    newLevel();
  }
  updateStats();
}

function showFlash(html: string) {
  const f = $('#flash');
  f.innerHTML = html;
  f.classList.add('show');
  setTimeout(() => f.classList.remove('show'), 900);
}

function updateStats() {
  $('#score').textContent = fmt(S.score);
  $('#hist').textContent = S.history.length ? S.history.map(fmt).join('  ') : '—';
  const pts = S.objective.points;
  const entries = Object.entries(S.episodeEvents);
  $('#events').innerHTML = entries.length
    ? entries.map(([k, v]) => `<div class="${(pts[k] ?? 0) > 0 ? 'pos' : (pts[k] ?? 0) < 0 ? 'neg' : ''}">${esc(k)} × ${v}</div>`).join('')
    : '—';
}

function frame(now: number) {
  const dt = Math.min(250, now - last);
  last = now;
  if (S.running) {
    if (flashTimer > 0) flashTimer -= dt;
    else {
      acc += dt;
      const interval = 1000 / S.speed;
      while (acc >= interval) { acc -= interval; step(); }
    }
  }
  forward(S.weights, S.obs, S.act);
  drawObs(ctx, S.obs, S.game.id, accent(), now, fx);
  drawParticles(dt);
  if (shake > 0.3) {
    $('#screen').style.transform = `translate(${(Math.random() - 0.5) * shake}px, ${(Math.random() - 0.5) * shake}px)`;
    shake *= 0.85;
  } else $('#screen').style.transform = '';
  renderBrain();
  if (S.hoverUnit < 0 && Math.floor(now / 250) !== Math.floor((now - dt) / 250)) renderRF();
  requestAnimationFrame(frame);
}

// ---------- controls ----------
$('#dose').addEventListener('input', (e) => setDose(Number((e.target as HTMLInputElement).value)));
$('#speed').addEventListener('input', (e) => (S.speed = Number((e.target as HTMLInputElement).value)));
$('#pause').addEventListener('click', () => { S.running = !S.running; $('#pause').textContent = S.running ? 'Pause' : 'Play'; });
$('#next').addEventListener('click', () => { newLevel(); updateStats(); });
$('#spit').addEventListener('click', spit);
$('#games').addEventListener('click', (e) => {
  const id = (e.target as HTMLElement).closest<HTMLElement>('[data-game]')?.dataset.game;
  if (!id) return;
  if (S.pill && S.pill.game !== id) { S.pill = null; S.pillWeights = zeros(); setDose(0); }
  setGame(getGame(id), S.pill?.objective);
});

// ---------- brewing station ----------
function renderStation() {
  $('#recipes').innerHTML = S.starters.map((s) => {
    const g = getGame(s.game);
    return `<button class="recipe ${S.selectedStarter?.id === s.id ? 'on' : ''}" style="--gc:${g.color}" data-starter="${s.id}">${esc(s.name)}<small>${g.name}</small></button>`;
  }).join('');
  $('#brewGame').innerHTML = GAMES.map((g) => `<option value="${g.id}">${g.name}</option>`).join('');
  updateBrewButton();
}

function updateBrewButton() {
  const btn = $<HTMLButtonElement>('#brew');
  const text = ($<HTMLTextAreaElement>('#recipe')).value.trim();
  btn.disabled = !S.serverOn || !text;
  $('#brewHint').textContent = !S.serverOn
    ? 'Brewing runs on your own computer.'
    : S.selectedStarter ? 'Starter recipe — scoring is pre-set.' : text ? 'Custom recipe — Opus will first decide how to score it.' : '';
}

$('#recipes').addEventListener('click', (e) => {
  const id = (e.target as HTMLElement).closest<HTMLElement>('[data-starter]')?.dataset.starter;
  const s = S.starters.find((s) => s.id === id);
  if (!s) return;
  S.selectedStarter = s;
  ($<HTMLTextAreaElement>('#recipe')).value = s.recipe;
  ($<HTMLSelectElement>('#brewGame')).value = s.game;
  renderStation();
});
$('#recipe').addEventListener('input', () => {
  if (S.selectedStarter && ($<HTMLTextAreaElement>('#recipe')).value.trim() !== S.selectedStarter.recipe) {
    S.selectedStarter = null;
    renderStation();
  } else updateBrewButton();
});
$('#brewGame').addEventListener('change', () => { if (S.selectedStarter) { S.selectedStarter = null; renderStation(); } });

$('#brew').addEventListener('click', async () => {
  const recipe = ($<HTMLTextAreaElement>('#recipe')).value.trim();
  const game = ($<HTMLSelectElement>('#brewGame')).value;
  const body = S.selectedStarter ? { starterId: S.selectedStarter.id } : { game, recipe };
  const res = await fetch('/api/brews', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await res.json();
  if (!res.ok) return logLine('error', j.error ?? 'could not start brew');
  S.brews.push({ id: j.id, name: j.name, game: j.game, tries: [], status: 'brewing' });
  renderShelf();
  trackBrew(j.id);
  watchBrew(j.id);
});

let es: EventSource | null = null;
function watchBrew(id: string) {
  S.watching = id;
  es?.close();
  $('#log').innerHTML = '';
  const b = S.brews.find((b) => b.id === id)!;
  $('#logTitle').textContent = `Opus's notebook · ${b?.name ?? id}`;
  if (b) b.tries = [];
  drawSpark();
  es = new EventSource(`/api/brews/${id}/events`);
  es.onmessage = (m) => onBrewEvent(id, JSON.parse(m.data) as BrewEvent);
  es.onerror = () => {};
}

function trackBrew(id: string) {
  // background listener so the shelf pill updates even when another brew is in the notebook
  const src = new EventSource(`/api/brews/${id}/events`);
  src.onmessage = (m) => {
    const e = JSON.parse(m.data) as BrewEvent;
    if (S.watching === id) return;
    const b = S.brews.find((b) => b.id === id);
    if (!b) return;
    if (e.type === 'try') { b.tries.push(e.mean); renderShelf(); }
    if (e.type === 'done' || e.type === 'error') { finishBrew(b, e); src.close(); }
  };
}

function finishBrew(b: ActiveBrew, e: BrewEvent) {
  b.status = e.type === 'done' ? 'done' : 'failed';
  if (e.type === 'done') S.pills.push(e.pill);
  renderShelf();
}

function onBrewEvent(id: string, e: BrewEvent) {
  const b = S.brews.find((b) => b.id === id);
  switch (e.type) {
    case 'phase': logLine('phase', `▸ ${e.text}`); break;
    case 'say': logLine('say', e.text); break;
    case 'tool': logLine('tool', `  ${e.text}`); break;
    case 'try':
      logLine('try', `🧪 test ${e.try}/${e.budget}: score ${fmt(e.mean)}${e.silly != null ? ` (silly Bit ${fmt(e.silly)})` : ''}`);
      if (b) { b.tries.push(e.mean); if (e.silly != null) b.silly = e.silly; renderShelf(); drawSpark(); }
      break;
    case 'done':
      logLine('done', `💊 Bottled “${e.pill.name}”: ${fmt(e.pill.heldout.score)} on unseen levels (silly Bit ${fmt(e.pill.heldout.baseline)}). Click it on the shelf!`);
      if (b && b.status === 'brewing') finishBrew(b, e);
      break;
    case 'error':
      logLine('error', `✗ ${e.text}`);
      if (b && b.status === 'brewing') finishBrew(b, e);
      break;
  }
}

function logLine(cls: string, text: string) {
  const log = $('#log');
  const el = document.createElement('div');
  el.className = cls;
  el.textContent = text;
  log.appendChild(el);
  log.scrollTop = log.scrollHeight;
}

function drawSpark() {
  const b = S.brews.find((b) => b.id === S.watching);
  const svg = $('#spark');
  if (!b || !b.tries.length) { svg.innerHTML = ''; return; }
  const vals = [...b.tries, ...(b.silly != null ? [b.silly] : [])];
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const y = (v: number) => 30 - ((v - lo) / (hi - lo || 1)) * 26;
  const pts = b.tries.map((v, i) => `${4 + (i / Math.max(1, b.tries.length - 1)) * 152},${y(v)}`).join(' ');
  svg.innerHTML = (b.silly != null ? `<line x1="0" x2="160" y1="${y(b.silly)}" y2="${y(b.silly)}"/>` : '') + `<polyline points="${pts}"/>`;
}

// ---------- boot ----------
async function boot() {
  // the lab server only ever runs locally; on a static host (GitHub Pages) don't even probe for it
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  if (local) try {
    const h = await fetch('/api/health');
    if (h.ok && h.headers.get('content-type')?.includes('json')) {
      const j = await h.json();
      S.serverOn = true;
      $('#status').className = 'status on';
      $('#status').textContent = `lab server · ${j.model}`;
    }
  } catch {}
  try {
    S.pills = await (await fetch(S.serverOn ? '/api/pills' : `${BASE}pills/index.json`)).json();
  } catch { S.pills = []; }
  try {
    S.starters = S.serverOn ? await (await fetch('/api/recipes')).json() : (starterRecipes as Starter[]);
  } catch {}
  if (!S.serverOn) {
    $('#offlineNote').hidden = false;
    $('#status').textContent = 'online showcase · brewing runs locally';
  }
  if (S.serverOn) {
    try {
      const list = await (await fetch('/api/brews')).json();
      for (const b of list) {
        S.brews.push({ id: b.id, name: b.name, game: b.game, tries: [], status: b.status });
        if (b.status === 'brewing') trackBrew(b.id);
      }
    } catch {}
  }
  renderStation();
  setGame(S.game);
  setDose(0);
  requestAnimationFrame(frame);
  // pills brewed elsewhere (another tab, `npm run brew`) show up without a reload
  setInterval(refreshPills, 8000);
}

async function refreshPills() {
  try {
    const list: PillMeta[] = await (await fetch(S.serverOn ? '/api/pills' : `${BASE}pills/index.json`, { cache: 'no-store' })).json();
    if (list.map((p) => p.id).join() !== S.pills.map((p) => p.id).join()) {
      S.pills = list;
      renderShelf();
    }
  } catch {}
}
boot();
