import type { Direction, GameState, PlayerSummary, RoomState } from "./types.js";

export type ClientMessage =
  | { type: "create_room"; nickname: string; playerId?: string }
  | { type: "join_room"; roomId: string; nickname: string; playerId?: string }
  | { type: "leave_room" }
  | { type: "update_nickname"; nickname: string }
  | { type: "set_ready"; ready: boolean }
  | { type: "start_game" }
  | { type: "input_direction"; direction: Direction; seq?: number }
  | { type: "reconnect"; roomId: string; playerId: string; nickname: string }
  | { type: "ping"; clientTime: number };

export type ServerMessage =
  | { type: "connected"; playerId: string }
  | { type: "error"; code: string; message: string }
  | { type: "room_created"; room: RoomState; self: PlayerSummary }
  | { type: "room_joined"; room: RoomState; self: PlayerSummary }
  | { type: "room_state"; room: RoomState }
  | { type: "game_started"; state: GameState }
  | { type: "game_state"; state: GameState; serverTime: number; tick: number }
  | { type: "player_died"; playerId: string; respawnAt: number }
  | { type: "player_respawned"; playerId: string }
  | { type: "game_over"; ranking: GameState["ranking"]; room: RoomState }
  | { type: "pong"; serverTime: number; clientTime: number };

export function safeParseClientMessage(raw: string): ClientMessage | null {
  try {
    const message = JSON.parse(raw) as Record<string, unknown>;
    if (!isRecord(message) || typeof message.type !== "string") {
      return null;
    }
    return validateClientMessage(message);
  } catch {
    return null;
  }
}

function validateClientMessage(message: Record<string, unknown>): ClientMessage | null {
  switch (message.type) {
    case "create_room":
      if (!isString(message.nickname)) return null;
      if (!isOptionalString(message.playerId)) return null;
      return { type: "create_room", nickname: message.nickname, playerId: message.playerId };
    case "join_room":
      if (!isString(message.roomId) || !isString(message.nickname)) return null;
      if (!isOptionalString(message.playerId)) return null;
      return { type: "join_room", roomId: message.roomId, nickname: message.nickname, playerId: message.playerId };
    case "leave_room":
      return { type: "leave_room" };
    case "update_nickname":
      if (!isString(message.nickname)) return null;
      return { type: "update_nickname", nickname: message.nickname };
    case "set_ready":
      if (typeof message.ready !== "boolean") return null;
      return { type: "set_ready", ready: message.ready };
    case "start_game":
      return { type: "start_game" };
    case "input_direction":
      if (!isDirection(message.direction)) return null;
      if (message.seq !== undefined && typeof message.seq !== "number") return null;
      return { type: "input_direction", direction: message.direction, seq: message.seq };
    case "reconnect":
      if (!isString(message.roomId) || !isString(message.playerId) || !isString(message.nickname)) return null;
      return { type: "reconnect", roomId: message.roomId, playerId: message.playerId, nickname: message.nickname };
    case "ping":
      if (typeof message.clientTime !== "number") return null;
      return { type: "ping", clientTime: message.clientTime };
    default:
      return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isOptionalString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === "string";
}

function isDirection(value: unknown): value is Direction {
  return value === "up" || value === "down" || value === "left" || value === "right";
}
