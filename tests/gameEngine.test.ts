import { describe, expect, it } from "vitest";
import { GameEngine } from "../src/server/game/GameEngine.js";
import type { PlayerSummary } from "../src/shared/types.js";

const players: PlayerSummary[] = [
  { id: "p1", nickname: "A", score: 0, ready: true, host: true, connected: true, status: "waiting" },
  { id: "p2", nickname: "B", score: 0, ready: true, host: false, connected: true, status: "waiting" }
];

function sequenceRandom(values: number[]) {
  let index = 0;
  return () => values[index++ % values.length] ?? 0.5;
}

describe("GameEngine", () => {
  it("keeps normal food within configured minimum", () => {
    const engine = new GameEngine({ width: 20, height: 20, normalFoodMin: 4, normalFoodMax: 6, random: sequenceRandom([0.1, 0.2, 0.3, 0.4]) });
    const state = engine.start(players, 0);
    expect(state.foods.filter((food) => food.kind === "normal").length).toBeGreaterThanOrEqual(4);
  });

  it("kills on wall collision and converts body to drop food", () => {
    const engine = new GameEngine({ width: 8, height: 8, normalFoodMin: 0, normalFoodMax: 0, respawnDelayMs: 3000, random: () => 0 });
    engine.start([players[0]], 0);
    engine.setDirection("p1", "left");

    let result = engine.tick(100);
    for (let i = 0; i < 10 && result.state.snakes[0].status !== "dead"; i += 1) {
      result = engine.tick(200 + i * 100);
    }

    expect(result.state.snakes[0].status).toBe("dead");
    expect(result.state.foods.some((food) => food.kind === "drop")).toBe(true);
  });

  it("respawns dead players after delay", () => {
    const engine = new GameEngine({ width: 8, height: 8, normalFoodMin: 0, normalFoodMax: 0, respawnDelayMs: 3000, random: () => 0 });
    engine.start([players[0]], 0);
    engine.setDirection("p1", "left");

    let result = engine.tick(100);
    for (let i = 0; i < 10 && result.state.snakes[0].status !== "dead"; i += 1) {
      result = engine.tick(200 + i * 100);
    }

    const respawnAt = result.state.snakes[0].respawnAt!;
    result = engine.tick(respawnAt);
    expect(result.state.snakes[0].status).toBe("alive");
    expect(result.events.respawned).toEqual([{ playerId: "p1" }]);
  });

  it("ends after configured duration", () => {
    const engine = new GameEngine({ width: 20, height: 20, normalFoodMin: 0, normalFoodMax: 0, durationMs: 1000, random: () => 0.5 });
    engine.start([players[0]], 0);
    const result = engine.tick(1000);
    expect(result.state.phase).toBe("ended");
    expect(result.events.ended).toBe(true);
  });

  it("does not move, score, rank, or drop food for disconnected players", () => {
    const engine = new GameEngine({ width: 10, height: 10, normalFoodMin: 0, normalFoodMax: 0, random: () => 0.5 });
    let state = engine.start([players[0]], 0);
    const before = state.snakes[0];
    engine.setConnected("p1", false);
    engine.setDirection("p1", "up");

    const result = engine.tick(100);
    const after = result.state.snakes[0];

    expect(after.status).toBe("disconnected");
    expect(after.body).toEqual(before.body);
    expect(after.direction).toBe(before.direction);
    expect(after.score).toBe(0);
    expect(result.state.foods.filter((food) => food.kind === "drop")).toHaveLength(0);
    expect(result.state.ranking.some((item) => item.playerId === "p1")).toBe(false);
  });
});
