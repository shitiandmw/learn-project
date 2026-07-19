import { describe, expect, it } from "vitest";
import { safeParseClientMessage } from "../src/shared/protocol.js";

describe("safeParseClientMessage", () => {
  it("accepts valid direction input", () => {
    expect(safeParseClientMessage(JSON.stringify({ type: "input_direction", direction: "left", seq: 1 }))).toEqual({
      type: "input_direction",
      direction: "left",
      seq: 1
    });
  });

  it("rejects invalid direction input", () => {
    expect(safeParseClientMessage(JSON.stringify({ type: "input_direction", direction: "north" }))).toBeNull();
  });

  it("rejects messages with invalid field types", () => {
    expect(safeParseClientMessage(JSON.stringify({ type: "join_room", roomId: 123, nickname: "Guest" }))).toBeNull();
    expect(safeParseClientMessage(JSON.stringify({ type: "reconnect", roomId: "123456", playerId: null, nickname: "Guest" }))).toBeNull();
    expect(safeParseClientMessage(JSON.stringify({ type: "set_ready", ready: "yes" }))).toBeNull();
  });
});
