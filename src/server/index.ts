import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { randomUUID } from "node:crypto";
import { WebSocket, WebSocketServer } from "ws";
import { RoomRegistry } from "./rooms/RoomRegistry.js";
import type { Room } from "./rooms/Room.js";
import { safeParseClientMessage, type ClientMessage, type ServerMessage } from "../shared/protocol.js";

type ClientContext = {
  socket: WebSocket;
  connectionId: string;
  playerId: string;
  roomId: string | null;
};

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "0.0.0.0";
const registry = new RoomRegistry();
const clients = new Map<WebSocket, ClientContext>();
const projectRoot = process.cwd();
const clientDist = join(projectRoot, "dist", "client");

const httpServer = createServer(async (request, response) => {
  try {
    if (request.url === "/health") {
      response.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ status: "ok" }));
      return;
    }
    await serveStatic(request, response);
  } catch {
    response.writeHead(500);
    response.end("Internal Server Error");
  }
});

const wss = new WebSocketServer({ server: httpServer, path: "/ws" });

wss.on("connection", (socket) => {
  const context: ClientContext = {
    socket,
    connectionId: randomUUID(),
    playerId: randomUUID(),
    roomId: null
  };
  clients.set(socket, context);
  send(context, { type: "connected", playerId: context.playerId });

  socket.on("message", (raw) => {
    const message = safeParseClientMessage(raw.toString());
    if (!message) {
      sendError(context, "bad_message", "消息格式不正确");
      return;
    }
    handleMessage(context, message);
  });

  socket.on("close", () => {
    handleDisconnect(context);
    clients.delete(socket);
  });
});

httpServer.listen(port, host, () => {
  console.log(`Snake server listening on http://${host}:${port}`);
});

async function serveStatic(request: IncomingMessage, response: ServerResponse): Promise<void> {
  if (!existsSync(clientDist)) {
    response.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
    response.end("Client build not found. Run npm run build, or use npm run dev for development.");
    return;
  }

  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
  const pathname = url.pathname === "/" ? "/index.html" : url.pathname;
  const safePath = normalize(pathname).replace(/^(\.\.[/\\])+/, "");
  const filePath = join(clientDist, safePath);
  const fallback = join(clientDist, "index.html");
  const target = existsSync(filePath) ? filePath : fallback;
  const content = await readFile(target);
  response.writeHead(200, { "content-type": getContentType(target) });
  response.end(content);
}

function getContentType(path: string): string {
  const extension = extname(path);
  if (extension === ".html") return "text/html; charset=utf-8";
  if (extension === ".js") return "text/javascript; charset=utf-8";
  if (extension === ".css") return "text/css; charset=utf-8";
  if (extension === ".svg") return "image/svg+xml";
  return "application/octet-stream";
}

function handleMessage(context: ClientContext, message: ClientMessage): void {
  try {
    if (message.type === "create_room") {
      const { room, player } = registry.createRoom(cleanNickname(message.nickname), message.playerId ?? context.playerId, context.connectionId);
      detachStaleContexts(player.id, context.connectionId);
      context.playerId = player.id;
      context.roomId = room.id;
      send(context, { type: "room_created", room: room.getState(), self: room.getState().players.find((p) => p.id === player.id)! });
      broadcastRoom(room);
      return;
    }

    if (message.type === "join_room") {
      const { room, player } = registry.joinRoom(message.roomId.trim(), cleanNickname(message.nickname), message.playerId ?? context.playerId, context.connectionId);
      detachStaleContexts(player.id, context.connectionId);
      context.playerId = player.id;
      context.roomId = room.id;
      send(context, { type: "room_joined", room: room.getState(), self: room.getState().players.find((p) => p.id === player.id)! });
      broadcastRoom(room);
      return;
    }

    if (message.type === "reconnect") {
      const room = registry.getRoom(message.roomId.trim());
      const player = room.reconnectPlayer(message.playerId, cleanNickname(message.nickname), context.connectionId);
      if (!player) throw new Error("无法恢复这个玩家，请重新加入房间");
      detachStaleContexts(player.id, context.connectionId);
      context.playerId = player.id;
      context.roomId = room.id;
      send(context, { type: "room_joined", room: room.getState(), self: room.getState().players.find((p) => p.id === player.id)! });
      broadcastRoom(room);
      return;
    }

    if (message.type === "ping") {
      send(context, { type: "pong", serverTime: Date.now(), clientTime: message.clientTime });
      return;
    }

    const room = requireRoom(context);

    if (message.type === "leave_room") {
      leaveRoom(context, true);
      return;
    }

    if (message.type === "update_nickname") {
      room.updateNickname(context.playerId, cleanNickname(message.nickname));
      broadcastRoom(room);
      return;
    }

    if (message.type === "set_ready") {
      room.setReady(context.playerId, message.ready);
      broadcastRoom(room);
      return;
    }

    if (message.type === "start_game") {
      const state = room.start(context.playerId);
      broadcastToRoom(room, { type: "game_started", state });
      room.startLoop((events) => {
        if (events.gameState) {
          const { state: gameState, events: gameEvents } = events.gameState;
          for (const item of gameEvents.died) {
            broadcastToRoom(room, { type: "player_died", playerId: item.playerId, respawnAt: item.respawnAt });
          }
          for (const item of gameEvents.respawned) {
            broadcastToRoom(room, { type: "player_respawned", playerId: item.playerId });
          }
          broadcastToRoom(room, { type: "game_state", state: gameState, serverTime: Date.now(), tick: gameState.tick });
        }
        if (events.gameOver) {
          broadcastToRoom(room, { type: "game_over", ranking: events.gameOver.ranking, room: room.getState() });
          broadcastRoom(room);
        }
      });
      broadcastRoom(room);
      return;
    }

    if (message.type === "input_direction") {
      room.setDirection(context.playerId, message.direction);
    }
  } catch (error) {
    sendError(context, "request_failed", error instanceof Error ? error.message : "请求失败");
  }
}

function handleDisconnect(context: ClientContext): void {
  if (!context.roomId) return;
  try {
    const room = registry.getRoom(context.roomId);
    const changed = room.markDisconnected(context.playerId, context.connectionId);
    if (!changed) return;
    broadcastRoom(room);
    scheduleRoomCleanup(room.id);
  } catch {
    // Room may have been deleted.
  }
}

function leaveRoom(context: ClientContext, notifySelf: boolean): void {
  if (!context.roomId) return;
  const room = registry.getRoom(context.roomId);
  const roomId = room.id;
  const empty = room.removePlayer(context.playerId);
  context.roomId = null;
  if (empty) {
    registry.deleteRoom(roomId);
  } else {
    broadcastRoom(room);
    scheduleRoomCleanup(roomId);
  }
  if (notifySelf) {
    send(context, { type: "room_state", room: { ...room.getState(), players: [] } });
  }
}

function requireRoom(context: ClientContext): Room {
  if (!context.roomId) throw new Error("还没有进入房间");
  const room = registry.getRoom(context.roomId);
  if (!room.isCurrentConnection(context.playerId, context.connectionId)) {
    throw new Error("连接已失效，请刷新后重试");
  }
  return room;
}

function broadcastRoom(room: Room): void {
  broadcastToRoom(room, { type: "room_state", room: room.getState() });
}

function broadcastToRoom(room: Room, message: ServerMessage): void {
  for (const client of clients.values()) {
    if (client.roomId === room.id) send(client, message);
  }
}

function send(context: ClientContext, message: ServerMessage): void {
  if (context.socket.readyState === WebSocket.OPEN) {
    context.socket.send(JSON.stringify(message));
  }
}

function sendError(context: ClientContext, code: string, message: string): void {
  send(context, { type: "error", code, message });
}

function detachStaleContexts(playerId: string, activeConnectionId: string): void {
  for (const client of clients.values()) {
    if (client.playerId === playerId && client.connectionId !== activeConnectionId) {
      client.roomId = null;
    }
  }
}

function scheduleRoomCleanup(roomId: string): void {
  setTimeout(() => {
    try {
      const room = registry.getRoom(roomId);
      if (room.shouldDestroy()) {
        registry.deleteRoom(roomId);
      }
    } catch {
      // Room already deleted.
    }
  }, 10_000).unref();
}

function cleanNickname(nickname: string): string {
  const cleaned = nickname.trim().slice(0, 18);
  return cleaned || `游客${Math.floor(1000 + Math.random() * 9000)}`;
}
