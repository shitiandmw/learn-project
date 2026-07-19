export type Direction = "up" | "down" | "left" | "right";

export type Point = {
  x: number;
  y: number;
};

export type FoodKind = "normal" | "drop";

export type Food = Point & {
  id: string;
  kind: FoodKind;
  value: number;
};

export type PlayerStatus = "waiting" | "alive" | "dead" | "disconnected";

export type PlayerSummary = {
  id: string;
  nickname: string;
  score: number;
  ready: boolean;
  host: boolean;
  connected: boolean;
  status: PlayerStatus;
};

export type SnakeState = {
  playerId: string;
  nickname: string;
  body: Point[];
  direction: Direction;
  score: number;
  status: PlayerStatus;
  respawnAt: number | null;
  connected: boolean;
};

export type RankingItem = {
  playerId: string;
  nickname: string;
  score: number;
};

export type GamePhase = "waiting" | "running" | "ended";

export type GameState = {
  phase: GamePhase;
  board: {
    width: number;
    height: number;
  };
  snakes: SnakeState[];
  foods: Food[];
  ranking: RankingItem[];
  timeLeftMs: number;
  startedAt: number | null;
  endedAt: number | null;
  tick: number;
};

export type RoomState = {
  id: string;
  phase: GamePhase;
  hostId: string;
  players: PlayerSummary[];
  game: GameState | null;
  lastRanking: RankingItem[];
};
