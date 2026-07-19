import type { PlayerSummary, PlayerStatus } from "../../shared/types.js";

export type PlayerSession = {
  id: string;
  nickname: string;
  score: number;
  ready: boolean;
  connected: boolean;
  connectionId: string | null;
};

export function toPlayerSummary(player: PlayerSession, hostId: string, status: PlayerStatus): PlayerSummary {
  return {
    id: player.id,
    nickname: player.nickname,
    score: player.score,
    ready: player.ready,
    host: player.id === hostId,
    connected: player.connected,
    status
  };
}
