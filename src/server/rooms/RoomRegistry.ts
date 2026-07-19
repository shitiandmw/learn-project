import { randomUUID } from "node:crypto";
import { Room } from "./Room.js";
import type { PlayerSession } from "./PlayerSession.js";

export class RoomRegistry {
  private rooms = new Map<string, Room>();

  createRoom(nickname: string, playerId: string = randomUUID(), connectionId: string | null = null): { room: Room; player: PlayerSession } {
    const id = this.createRoomId();
    const player: PlayerSession = {
      id: playerId,
      nickname,
      score: 0,
      ready: true,
      connected: true,
      connectionId
    };
    const room = new Room(id, player);
    this.rooms.set(id, room);
    return { room, player };
  }

  joinRoom(roomId: string, nickname: string, playerId: string = randomUUID(), connectionId: string | null = null): { room: Room; player: PlayerSession } {
    const room = this.getRoom(roomId);
    const player: PlayerSession = {
      id: playerId,
      nickname,
      score: 0,
      ready: false,
      connected: true,
      connectionId
    };
    room.addPlayer(player);
    return { room, player };
  }

  getRoom(roomId: string): Room {
    const room = this.rooms.get(roomId);
    if (!room) throw new Error("房间不存在");
    return room;
  }

  findRoomByPlayer(playerId: string): Room | null {
    for (const room of this.rooms.values()) {
      if (room.hasPlayer(playerId)) return room;
    }
    return null;
  }

  deleteRoom(roomId: string): void {
    const room = this.rooms.get(roomId);
    room?.stopLoop();
    this.rooms.delete(roomId);
  }

  deleteExpiredEmptyRooms(now = Date.now(), emptyRoomTtlMs?: number): string[] {
    const deleted: string[] = [];
    for (const room of this.rooms.values()) {
      if (!room.shouldDestroy(now, emptyRoomTtlMs)) continue;
      this.deleteRoom(room.id);
      deleted.push(room.id);
    }
    return deleted;
  }

  private createRoomId(): string {
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const id = Math.floor(100000 + Math.random() * 900000).toString();
      if (!this.rooms.has(id)) return id;
    }
    return randomUUID().slice(0, 6).toUpperCase();
  }
}
