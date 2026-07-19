import { describe, expect, it } from "vitest";
import { RoomRegistry } from "../src/server/rooms/RoomRegistry.js";

describe("RoomRegistry and Room", () => {
  it("creates host room, joins players, and gates start by readiness", () => {
    const registry = new RoomRegistry();
    const { room, player: host } = registry.createRoom("Host", "host");
    registry.joinRoom(room.id, "Guest", "guest");

    expect(room.getState().hostId).toBe(host.id);
    expect(room.canStart(host.id)).toBe(false);

    room.setReady("guest", true);
    expect(room.canStart(host.id)).toBe(true);
  });

  it("rejects joining after game starts", () => {
    const registry = new RoomRegistry();
    const { room } = registry.createRoom("Host", "host");
    room.start("host", 0);

    expect(() => registry.joinRoom(room.id, "Late", "late")).toThrow("游戏已经开始");
  });

  it("keeps room after game over but resets readiness", () => {
    const registry = new RoomRegistry();
    const { room } = registry.createRoom("Host", "host");
    const state = room.start("host", 0);
    expect(state.phase).toBe("running");

    room.getState().players.forEach((player) => expect(player.ready).toBe(true));
  });

  it("ignores stale connection close after a newer reconnect", () => {
    const registry = new RoomRegistry();
    const { room } = registry.createRoom("Host", "host", "conn-old");

    const reconnected = room.reconnectPlayer("host", "Host", "conn-new");
    expect(reconnected?.connected).toBe(true);

    const changed = room.markDisconnected("host", "conn-old", 100);
    expect(changed).toBe(false);
    expect(room.getState().players[0].connected).toBe(true);

    const disconnected = room.markDisconnected("host", "conn-new", 200);
    expect(disconnected).toBe(true);
    expect(room.getState().players[0].connected).toBe(false);
  });

  it("deletes rooms after all players are disconnected past the reconnect ttl", () => {
    const registry = new RoomRegistry();
    const { room } = registry.createRoom("Host", "host", "conn-host");
    registry.joinRoom(room.id, "Guest", "guest", "conn-guest");

    room.markDisconnected("host", "conn-host", 1_000);
    room.markDisconnected("guest", "conn-guest", 1_000);

    expect(room.shouldDestroy(10_999, 10_000)).toBe(false);
    expect(registry.getRoom(room.id)).toBe(room);

    const deleted = registry.deleteExpiredEmptyRooms(11_000, 10_000);
    expect(deleted).toEqual([room.id]);
    expect(() => registry.getRoom(room.id)).toThrow("房间不存在");
  });
});
