// The brief Opus reads before writing a pill, and the prompt that turns a free-text
// recipe into a scoring objective.

import type { GameDef, Objective } from '../src/core/game';
import { ASCII_LEGEND } from '../src/core/evaluate';
import { ARCH, PARAM_COUNT } from '../src/core/model';

export const MODEL = process.env.BREW_MODEL ?? 'claude-opus-5-5';

function eventTable(game: GameDef<any>) {
  return Object.entries(game.events).map(([e, d]) => `- \`${e}\`: ${d}`).join('\n');
}

export function briefMarkdown(game: GameDef<any>, recipe: string, objective: Objective, budget: number, gameSource: string): string {
  const config = game.parseConfig(objective.config);
  return `# Brew a smart pill for Bit — ${game.name}

You are the pharmacist of a weight-space programming lab. **Bit** is a tiny neural network that currently has all-zero weights,
so it acts randomly (ties between equal logits are broken at random). Your job: **write Bit's weights directly, in code,
so that it plays this game well for the recipe below.** No gradient descent, no training loop, no optimizer, no search over random
weights — design a circuit, understand what each unit computes, and set the numbers on purpose (like a programmer writing a program).

## The recipe
> ${recipe.replace(/\n/g, '\n> ')}

## Bit's body (fixed — you only choose the numbers)
- MLP ${ARCH.join(' → ')}, ${PARAM_COUNT.toLocaleString('en')} parameters.
- \`h1 = tanh(W1·x + b1)\`, \`h2 = tanh(W2·h1 + b2)\`, \`logits = W3·h2 + b3\`. The action is \`argmax(logits)\`; exact ties are broken randomly.
- Matrices are row-major \`[out][in]\` Float32Arrays: \`W1[u*600 + i]\`, \`W2[o*256 + u]\`, \`W3[a*64 + o]\`.
- Actions: 0 noop, 1 up, 2 down, 3 left, 4 right.
- Bit has **no memory**: each step it sees only the current observation. Motion/heading is available through the *trail* channel.

## Observation (600 numbers, all 0 or 1)
A 10×10 grid × 6 channels, flattened channel-major: \`i = channel*100 + y*10 + x\` (x = column 0..9 left→right, y = row 0..9 top→bottom).
Channels: 0 agent, 1 wall, 2 red, 3 green, 4 blue, 5 trail. \`idx(ch, x, y)\` and \`CH.red\` etc. are exported by lib.mjs.

## Game rules: ${game.name}
${game.rules}

### Events
${eventTable(game)}

### This brew's config
\`\`\`json
${JSON.stringify(config, null, 2)}
\`\`\`

## How the pill is graded (objective.json)
Score per episode = sum of points for every event that fires. Unlisted events are worth 0.
\`\`\`json
${JSON.stringify(objective.points, null, 2)}
\`\`\`
The lab grades the final pill on **held-out seeds** you never see, against the silly all-zero Bit. Maximise the expected score.

## Your workspace
- \`build.mjs\` — **write your circuit here.** It must construct the weights in code and call \`saveWeights(w)\` to write \`weights.json\`. Run it with \`node build.mjs\`.
- \`lib.mjs\` — helpers (\`zeros, idx, CH, ARCH, saveWeights, getGame, asciiFrame\`). You may read it and use \`getGame('${game.id}').create(seed, config)\` + \`observe()\` / \`step()\` to check the environment and the observation encoding. **Do not run Bit's network or evaluate a policy inside build.mjs** — forward passes are what try.mjs is for.
- \`try.mjs\` — your **forward-pass budget: ${budget} tries.** \`node try.mjs\` runs 64 practice episodes and prints the mean score, event counts and a replay of the worst episode. \`node try.mjs trace <seed>\` prints one full practice episode step by step. Each call costs one try. ASCII legend: ${ASCII_LEGEND}.
- \`game-source.ts\` — the exact source code of the game.

## Method (what worked in the weight-space programming paper)
1. Read the rules and \`game-source.ts\`. Decide what a good policy is, then decompose it into a circuit: e.g. layer 1 detects
   features with AND/threshold units (\`tanh(K*(a + b - 1.5))\` is an AND of two binary inputs; a big negative bias keeps a unit at −1 until its inputs fire),
   layer 2 combines/ORs them, the output layer maps them to action preferences. Linear read-outs (e.g. \`Σ x·cell\`) give positions;
   one unit per agent position lets you make anything agent-relative.
2. Write it cleanly in \`build.mjs\` with comments, run \`node build.mjs\`, then \`node try.mjs\`.
3. Read the worst-episode replay, explain the failure to yourself, and make a **targeted** fix. Keep a change only if the score improves.
   Stop when the score is clearly good or the budget is spent — you don't have to use every try.
4. Finish by writing \`CIRCUIT.md\`: a short (≤ 12 lines), friendly explanation of how your circuit works, for curious humans watching the lab.
   Make sure the final \`weights.json\` is your best version (re-run \`node build.mjs\` with the best circuit if needed).

Shell commands available: \`node build.mjs\`, \`node try.mjs ...\`, and read-only \`ls/cat/grep/head/tail/wc\`. Stay inside this folder.
`;
}

export const BREW_PROMPT = `You are brewing a smart pill in a weight-space programming lab. Read BRIEF.md in the current directory and follow it exactly.
Write Bit's weights in build.mjs, test with node try.mjs (limited budget), iterate with targeted fixes, and finish with weights.json + CIRCUIT.md.
Before each try, say in one short sentence what you are about to test.`;

export function objectivePrompt(game: GameDef<any>, recipe: string): string {
  return `A tiny game-playing network will be graded on the game below. Turn the user's recipe into a scoring objective.

GAME: ${game.name}
${game.rules}

EVENTS (the only things that can be scored):
${eventTable(game)}

CONFIG OPTIONS (you may override these to set up the scenario the recipe wants):
${Object.entries(game.configDoc).map(([k, d]) => `- ${k}: ${d}`).join('\n')}

DEFAULT OBJECTIVE: ${JSON.stringify(game.defaultObjective.points)}

USER RECIPE: """${recipe}"""

Reply with ONLY a JSON object, no prose, no code fence:
{"name": "<pill name, 2-4 words>", "points": {"<event>": <number>, ...}, "config": {<config overrides, may be empty>}, "explain": "<one sentence: how the score captures the recipe>"}
Points must use only the listed event names. Keep magnitudes simple (mostly between -10 and 10). If the recipe asks for something the
events cannot measure, approximate it as well as possible and say so in "explain".`;
}
