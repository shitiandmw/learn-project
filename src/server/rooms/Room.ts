import { GameEngine, type GameEngineEvents } from "../game/GameEngine.js";
import { TICK_RATE_MS } from "../game/constants.js";
import type { Direction, GameState, PlayerSummary, RoomState } from "../../shared/types.js";
import { type PlayerSession, toPlayerSummary } from "./PlayerSession.js";

export const EMPTY_ROOM_TTL_MS = 10_000;

export type RoomEvents = {
  gameStarted?: GameState;
  gameState?: { state: GameState; events: GameEngineEvents };
  gameOver?: GameState;
};

export class Room {
  readonly id: string;
  hostId: string;
  private players = new Map<string, PlayerSession>();
  private engine: GameEngine | null = null;
  private tickTimer: NodeJS.Timeout | null = null;
  private lastRanking: GameState["ranking"] = [];
  private emptySince: number | null = null;

  constructor(id: string, host: PlayerSession) {
    this.id = id;
    this.hostId = host.id;
    this.players.set(host.id, host);
  }

  addPlayer(player: PlayerSession): void {
    if (this.phase !== "waiting") {
      throw new Error("游戏已经开始，不能加入房间");
    }
    this.players.set(player.id, player);
    this.emptySince = null;
  }

  reconnectPlayer(playerId: string, nickname: string, connectionId: string | null = null): PlayerSession | null {
    const player = this.players.get(playerId);
    if (!player) return null;
    player.nickname = nickname;
    player.connected = true;
    player.connectionId = connectionId;
    this.emptySince = null;
    this.engine?.setConnected(playerId, true);
    this.engine?.updateNickname(playerId, nickname);
    return player;
  }

  removePlayer(playerId: string): boolean {
    this.players.delete(playerId);
    if (this.hostId === playerId) {
      const nextHost = this.players.keys().next().value as string | undefined;
      if (nextHost) this.hostId = nextHost;
    }
    if (!this.hasConnectedPlayers()) {
      this.emptySince = Date.now();
    }
    return this.players.size === 0;
  }

  markDisconnected(playerId: string, connectionId: string | null = null, now = Date.now()): boolean {
    const player = this.players.get(playerId);
    if (!player) return false;
    if (connectionId !== null && player.connectionId !== connectionId) {
      return false;
    }
    player.connected = false;
    player.connectionId = null;
    player.ready = false;
    this.engine?.setConnected(playerId, false);
    if (!this.hasConnectedPlayers()) {
      this.emptySince = now;
    }
    return true;
  }

  updateNickname(playerId: string, nickname: string): void {
    const player = this.getPlayer(playerId);
    player.nickname = nickname;
    this.engine?.updateNickname(playerId, nickname);
  }

  setReady(playerId: string, ready: boolean): void {
    const player = this.getPlayer(playerId);
    if (this.phase !== "waiting") return;
    player.ready = ready;
  }

  canStart(playerId: string): boolean {
    return (
      this.phase === "waiting" &&
      playerId === this.hostId &&
      this.onlinePlayers.length > 0 &&
      this.onlinePlayers.every((player) => player.ready)
    );
  }

  start(playerId: string, now = Date.now()): GameState {
    if (!this.canStart(playerId)) {
      throw new Error("只有房主可以在所有在线玩家准备后开始游戏");
    }
    for (const player of this.players.values()) {
      player.score = 0;
    }
    this.engine = new GameEngine();
    return this.engine.start(this.onlinePlayers.map((player) => this.toSummary(player)), now);
  }

  startLoop(onTick: (events: RoomEvents) => void): void {
    this.stopLoop();
    this.tickTimer = setInterval(() => {
      if (!this.engine || this.engine.getState().phase !== "running") return;
      const tick = this.engine.tick();
      this.syncScores(tick.state);
      const events: RoomEvents = { gameState: tick };
      if (tick.events.ended) {
        events.gameOver = tick.state;
        this.lastRanking = tick.state.ranking;
        this.resetForNextRound();
        this.engine = null;
        this.stopLoop();
      }
      onTick(events);
    }, TICK_RATE_MS);
  }

  stopLoop(): void {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  setDirection(playerId: string, direction: Direction): void {
    this.engine?.setDirection(playerId, direction);
  }

  get phase(): RoomState["phase"] {
    return this.engine?.getState().phase ?? "waiting";
  }

  getState(): RoomState {
    const game = this.engine?.getState() ?? null;
    return {
      id: this.id,
      phase: game?.phase ?? "waiting",
      hostId: this.hostId,
      players: [...this.players.values()].map((player) => this.toSummary(player, game)),
      game,
      lastRanking: this.lastRanking
    };
  }

  getPlayer(playerId: string): PlayerSession {
    const player = this.players.get(playerId);
    if (!player) throw new Error("玩家不在房间中");
    return player;
  }

  hasPlayer(playerId: string): boolean {
    return this.players.has(playerId);
  }

  isCurrentConnection(playerId: string, connectionId: string): boolean {
    return this.players.get(playerId)?.connectionId === connectionId;
  }

  get empty(): boolean {
    return this.players.size === 0;
  }

  hasConnectedPlayers(): boolean {
    return this.onlinePlayers.length > 0;
  }

  shouldDestroy(now = Date.now(), emptyRoomTtlMs = EMPTY_ROOM_TTL_MS): boolean {
    if (this.empty) return true;
    if (this.hasConnectedPlayers()) {
      this.emptySince = null;
      return false;
    }
    this.emptySince ??= now;
    return now - this.emptySince >= emptyRoomTtlMs;
  }

  private get onlinePlayers(): PlayerSession[] {
    return [...this.players.values()].filter((player) => player.connected);
  }

  private toSummary(player: PlayerSession, game?: GameState | null): PlayerSummary {
    const snake = game?.snakes.find((item) => item.playerId === player.id);
    return toPlayerSummary(player, this.hostId, snake?.status ?? (player.connected ? "waiting" : "disconnected"));
  }

  private syncScores(state: GameState): void {
    for (const ranking of state.ranking) {
      const player = this.players.get(ranking.playerId);
      if (player) player.score = ranking.score;
    }
  }

  private resetForNextRound(): void {
    for (const player of this.players.values()) {
      player.ready = false;
    }
  }
}
