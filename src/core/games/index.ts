import type { GameDef } from '../game';
import { catchGame } from './catch';
import { collectorGame } from './collector';
import { crossingGame } from './crossing';
import { dodgeGame } from './dodge';
import { flutterGame } from './flutter';
import { mazeGame } from './maze';
import { pongGame } from './pong';
import { ringGame } from './ring';
import { snakeGame } from './snake';
import { swarmGame } from './swarm';

export const GAMES: GameDef<any>[] = [
  catchGame, dodgeGame, pongGame, collectorGame, mazeGame,
  flutterGame, ringGame, snakeGame, swarmGame, crossingGame,
];

export function getGame(id: string): GameDef<any> {
  const g = GAMES.find((g) => g.id === id);
  if (!g) throw new Error(`unknown game "${id}" (known: ${GAMES.map((g) => g.id).join(', ')})`);
  return g;
}
