import type { Direction, Food, Point, SnakeState } from "../../shared/types.js";
import { randomInt, type RandomSource } from "./random.js";

const DIRECTIONS: Direction[] = ["right", "left", "down", "up"];

export function findFreePoint(
  width: number,
  height: number,
  snakes: SnakeState[],
  foods: Food[],
  random: RandomSource
): Point {
  const occupied = new Set<string>();
  for (const snake of snakes) {
    for (const part of snake.body) occupied.add(key(part));
  }
  for (const food of foods) occupied.add(key(food));

  for (let attempt = 0; attempt < 500; attempt += 1) {
    const point = {
      x: randomInt(width, random),
      y: randomInt(height, random)
    };
    if (!occupied.has(key(point))) return point;
  }

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const point = { x, y };
      if (!occupied.has(key(point))) return point;
    }
  }

  return { x: Math.floor(width / 2), y: Math.floor(height / 2) };
}

export function createSpawnSnake(
  playerId: string,
  nickname: string,
  width: number,
  height: number,
  snakes: SnakeState[],
  foods: Food[],
  random: RandomSource,
  score = 0,
  connected = true
): SnakeState {
  const direction = DIRECTIONS[randomInt(DIRECTIONS.length, random)];
  const head = findFreePoint(width, height, snakes, foods, random);
  const body: Point[] = [head];

  for (let i = 1; i < 5; i += 1) {
    const next = tailPoint(head, direction, i, width, height);
    body.push(next);
  }

  return {
    playerId,
    nickname,
    body,
    direction,
    score,
    status: "alive",
    respawnAt: null,
    connected
  };
}

function tailPoint(head: Point, direction: Direction, distance: number, width: number, height: number): Point {
  if (direction === "right") return { x: Math.max(0, head.x - distance), y: head.y };
  if (direction === "left") return { x: Math.min(width - 1, head.x + distance), y: head.y };
  if (direction === "down") return { x: head.x, y: Math.max(0, head.y - distance) };
  return { x: head.x, y: Math.min(height - 1, head.y + distance) };
}

function key(point: Point): string {
  return `${point.x}:${point.y}`;
}
