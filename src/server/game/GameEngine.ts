import type { Direction, Food, GameState, PlayerSummary, RankingItem, SnakeState } from "../../shared/types.js";
import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  GAME_DURATION_MS,
  NORMAL_FOOD_MAX,
  NORMAL_FOOD_MIN,
  RESPAWN_DELAY_MS
} from "./constants.js";
import { hitsOtherSnakeBody, isWallCollision } from "./collision.js";
import { createFood } from "./food.js";
import { isOpposite, movePoint, pointsEqual } from "./geometry.js";
import { type RandomSource } from "./random.js";
import { createSpawnSnake, findFreePoint } from "./spawn.js";

export type GameEngineEvents = {
  died: { playerId: string; respawnAt: number }[];
  respawned: { playerId: string }[];
  ended: boolean;
};

export type GameEngineOptions = {
  width?: number;
  height?: number;
  durationMs?: number;
  respawnDelayMs?: number;
  normalFoodMin?: number;
  normalFoodMax?: number;
  random?: RandomSource;
};

export class GameEngine {
  private width: number;
  private height: number;
  private durationMs: number;
  private respawnDelayMs: number;
  private normalFoodMin: number;
  private normalFoodMax: number;
  private random: RandomSource;
  private snakes = new Map<string, SnakeState>();
  private foods: Food[] = [];
  private phase: GameState["phase"] = "waiting";
  private startedAt: number | null = null;
  private endedAt: number | null = null;
  private tickCount = 0;

  constructor(options: GameEngineOptions = {}) {
    this.width = options.width ?? BOARD_WIDTH;
    this.height = options.height ?? BOARD_HEIGHT;
    this.durationMs = options.durationMs ?? GAME_DURATION_MS;
    this.respawnDelayMs = options.respawnDelayMs ?? RESPAWN_DELAY_MS;
    this.normalFoodMin = options.normalFoodMin ?? NORMAL_FOOD_MIN;
    this.normalFoodMax = options.normalFoodMax ?? NORMAL_FOOD_MAX;
    this.random = options.random ?? Math.random;
  }

  start(players: PlayerSummary[], now = Date.now()): GameState {
    this.phase = "running";
    this.startedAt = now;
    this.endedAt = null;
    this.tickCount = 0;
    this.snakes.clear();
    this.foods = [];

    for (const player of players) {
      const snake = createSpawnSnake(
        player.id,
        player.nickname,
        this.width,
        this.height,
        [...this.snakes.values()],
        this.foods,
        this.random,
        player.score,
        player.connected
      );
      this.snakes.set(player.id, snake);
    }

    this.ensureNormalFoods();
    return this.getState(now);
  }

  setConnected(playerId: string, connected: boolean): void {
    const snake = this.snakes.get(playerId);
    if (!snake) return;
    snake.connected = connected;
    if (!connected) {
      snake.status = "disconnected";
      snake.respawnAt = null;
      return;
    }

    if (snake.status === "disconnected") {
      if (snake.body.length === 0) {
        const respawned = createSpawnSnake(
          snake.playerId,
          snake.nickname,
          this.width,
          this.height,
          [...this.snakes.values()],
          this.foods,
          this.random,
          snake.score,
          true
        );
        this.snakes.set(snake.playerId, respawned);
      } else {
        snake.status = "alive";
      }
    }
  }

  updateNickname(playerId: string, nickname: string): void {
    const snake = this.snakes.get(playerId);
    if (snake) snake.nickname = nickname;
  }

  setDirection(playerId: string, direction: Direction): void {
    const snake = this.snakes.get(playerId);
    if (!snake || snake.status !== "alive") return;
    if (isOpposite(snake.direction, direction)) return;
    snake.direction = direction;
  }

  tick(now = Date.now()): { state: GameState; events: GameEngineEvents } {
    const events: GameEngineEvents = { died: [], respawned: [], ended: false };
    if (this.phase !== "running") {
      return { state: this.getState(now), events };
    }

    this.tickCount += 1;
    this.respawnDuePlayers(now, events);
    this.moveAliveSnakes(now, events);
    this.ensureNormalFoods();

    if (this.startedAt !== null && now - this.startedAt >= this.durationMs) {
      this.phase = "ended";
      this.endedAt = now;
      events.ended = true;
    }

    return { state: this.getState(now), events };
  }

  getState(now = Date.now()): GameState {
    return {
      phase: this.phase,
      board: { width: this.width, height: this.height },
      snakes: [...this.snakes.values()].map((snake) => ({
        ...snake,
        body: snake.body.map((part) => ({ ...part }))
      })),
      foods: this.foods.map((food) => ({ ...food })),
      ranking: this.getRanking(),
      timeLeftMs: this.getTimeLeft(now),
      startedAt: this.startedAt,
      endedAt: this.endedAt,
      tick: this.tickCount
    };
  }

  getRanking(): RankingItem[] {
    return [...this.snakes.values()]
      .filter((snake) => snake.status !== "disconnected")
      .map((snake) => ({
        playerId: snake.playerId,
        nickname: snake.nickname,
        score: snake.score
      }))
      .sort((a, b) => b.score - a.score || a.nickname.localeCompare(b.nickname));
  }

  private moveAliveSnakes(now: number, events: GameEngineEvents): void {
    const snakes = [...this.snakes.values()];

    for (const snake of snakes) {
      if (snake.status !== "alive") continue;
      const nextHead = movePoint(snake.body[0], snake.direction);

      if (
        isWallCollision(nextHead, this.width, this.height) ||
        hitsOtherSnakeBody(nextHead, snake.playerId, snakes)
      ) {
        this.killSnake(snake, now, events);
        continue;
      }

      snake.body.unshift(nextHead);
      const eatenIndex = this.foods.findIndex((food) => pointsEqual(food, nextHead));
      if (eatenIndex >= 0) {
        const [food] = this.foods.splice(eatenIndex, 1);
        snake.score += food.value;
      } else {
        snake.body.pop();
      }
    }
  }

  private killSnake(snake: SnakeState, now: number, events: GameEngineEvents): void {
    for (const part of snake.body) {
      this.foods.push(createFood(part, "drop"));
    }
    snake.body = [];
    snake.status = "dead";
    snake.respawnAt = now + this.respawnDelayMs;
    events.died.push({ playerId: snake.playerId, respawnAt: snake.respawnAt });
  }

  private respawnDuePlayers(now: number, events: GameEngineEvents): void {
    for (const snake of this.snakes.values()) {
      if (snake.status !== "dead" || snake.respawnAt === null || now < snake.respawnAt) {
        continue;
      }
      const respawned = createSpawnSnake(
        snake.playerId,
        snake.nickname,
        this.width,
        this.height,
        [...this.snakes.values()],
        this.foods,
        this.random,
        snake.score,
        snake.connected
      );
      this.snakes.set(snake.playerId, respawned);
      events.respawned.push({ playerId: snake.playerId });
    }
  }

  private ensureNormalFoods(): void {
    const normalCount = this.foods.filter((food) => food.kind === "normal").length;
    if (normalCount >= this.normalFoodMin) return;

    const target = this.normalFoodMin + Math.floor((this.normalFoodMax - this.normalFoodMin) / 2);
    for (let i = normalCount; i < target; i += 1) {
      const point = findFreePoint(this.width, this.height, [...this.snakes.values()], this.foods, this.random);
      this.foods.push(createFood(point, "normal"));
    }
  }

  private getTimeLeft(now: number): number {
    if (this.startedAt === null) return this.durationMs;
    return Math.max(0, this.durationMs - (now - this.startedAt));
  }
}
