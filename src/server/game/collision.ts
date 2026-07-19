import type { Point, SnakeState } from "../../shared/types.js";
import { pointsEqual } from "./geometry.js";

export function isWallCollision(point: Point, width: number, height: number): boolean {
  return point.x < 0 || point.y < 0 || point.x >= width || point.y >= height;
}

export function hitsOtherSnakeBody(point: Point, playerId: string, snakes: SnakeState[]): boolean {
  return snakes.some((snake) => {
    if (snake.playerId === playerId || snake.status !== "alive") return false;
    return snake.body.some((part) => pointsEqual(part, point));
  });
}
