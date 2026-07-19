import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { v4 as uuidv4 } from "uuid";
import type { ClientMessage, ServerMessage } from "../shared/protocol";
import type { Direction, GameState, PlayerSummary, RoomState } from "../shared/types";
import "./styles.css";

type LocalIdentity = {
  playerId: string;
  nickname: string;
  roomId: string | null;
};

const STORAGE_KEY = "snake_guest_identity";

function App() {
  const [identity, setIdentity] = useState<LocalIdentity>(() => loadIdentity());
  const [socketState, setSocketState] = useState<"connecting" | "open" | "closed">("connecting");
  const [room, setRoom] = useState<RoomState | null>(null);
  const [self, setSelf] = useState<PlayerSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joinRoomId, setJoinRoomId] = useState("");
  const [rankOpen, setRankOpen] = useState(false);
  const socketRef = useRef<WebSocket | null>(null);
  const seqRef = useRef(0);

  const send = useCallback((message: ClientMessage) => {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    socket.send(JSON.stringify(message));
  }, []);

  useEffect(() => {
    saveIdentity(identity);
  }, [identity]);

  useEffect(() => {
    const socket = new WebSocket(createWsUrl());
    socketRef.current = socket;
    setSocketState("connecting");

    socket.addEventListener("open", () => {
      setSocketState("open");
      if (identity.roomId && identity.playerId) {
        socket.send(
          JSON.stringify({
            type: "reconnect",
            roomId: identity.roomId,
            playerId: identity.playerId,
            nickname: identity.nickname
          } satisfies ClientMessage)
        );
      }
    });

    socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data) as ServerMessage;
      if (message.type === "connected") {
        setIdentity((current) => ({ ...current, playerId: current.playerId || message.playerId }));
      }
      if (message.type === "error") {
        setError(message.message);
      }
      if (message.type === "room_created" || message.type === "room_joined") {
        setRoom(message.room);
        setSelf(message.self);
        setError(null);
        setIdentity((current) => ({ ...current, playerId: message.self.id, roomId: message.room.id }));
      }
      if (message.type === "room_state") {
        if (message.room.players.length === 0) {
          setRoom(null);
          setSelf(null);
          setIdentity((current) => ({ ...current, roomId: null }));
        } else {
          setRoom(message.room);
          setSelf(message.room.players.find((player) => player.id === identity.playerId) ?? null);
        }
      }
      if (message.type === "game_started" || message.type === "game_state") {
        setRoom((current) => (current ? { ...current, phase: "running", game: message.state } : current));
      }
      if (message.type === "game_over") {
        setRoom(message.room);
        setRankOpen(true);
      }
    });

    socket.addEventListener("close", () => setSocketState("closed"));

    return () => socket.close();
  }, []);

  useEffect(() => {
    if (!room) return;
    const nextSelf = room.players.find((player) => player.id === identity.playerId) ?? null;
    setSelf(nextSelf);
  }, [identity.playerId, room]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const direction = keyToDirection(event.key);
      if (!direction) return;
      event.preventDefault();
      send({ type: "input_direction", direction, seq: ++seqRef.current });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [send]);

  const createRoom = () => {
    send({ type: "create_room", nickname: identity.nickname, playerId: identity.playerId });
  };

  const joinRoom = () => {
    send({ type: "join_room", roomId: joinRoomId, nickname: identity.nickname, playerId: identity.playerId });
  };

  const leaveRoom = () => {
    send({ type: "leave_room" });
    setRoom(null);
    setSelf(null);
    setIdentity((current) => ({ ...current, roomId: null }));
  };

  const updateNickname = (nickname: string) => {
    setIdentity((current) => ({ ...current, nickname }));
    if (room) send({ type: "update_nickname", nickname });
  };

  const runningGame = room?.game?.phase === "running" ? room.game : null;
  const ranking = runningGame?.ranking ?? room?.lastRanking ?? [];

  return (
    <main className="app">
      <section className="shell">
        <header className="app-header">
          <div>
            <p className="eyebrow">单服务器 WebSocket · 清爽竞技风</p>
            <h1>多人贪吃蛇</h1>
          </div>
          <span className={`connection ${socketState}`}>{socketState === "open" ? "已连接" : "连接中"}</span>
        </header>

        {!room && (
          <section className="panel lobby-panel">
            <label>
              游客昵称
              <input value={identity.nickname} onChange={(event) => updateNickname(event.target.value)} />
            </label>
            <div className="lobby-actions">
              <button className="primary" onClick={createRoom} disabled={socketState !== "open"}>
                创建房间
              </button>
              <label>
                房间号
                <input value={joinRoomId} onChange={(event) => setJoinRoomId(event.target.value)} placeholder="输入 6 位房间号" />
              </label>
              <button onClick={joinRoom} disabled={!joinRoomId.trim() || socketState !== "open"}>
                加入房间
              </button>
            </div>
          </section>
        )}

        {room && !runningGame && (
          <RoomPanel
            room={room}
            self={self}
            onReady={(ready) => send({ type: "set_ready", ready })}
            onStart={() => send({ type: "start_game" })}
            onLeave={leaveRoom}
          />
        )}

        {room && runningGame && (
          <GameView
            game={runningGame}
            self={self}
            ranking={ranking}
            rankOpen={rankOpen}
            setRankOpen={setRankOpen}
            onDirection={(direction) => send({ type: "input_direction", direction, seq: ++seqRef.current })}
          />
        )}

        {error && <div className="error">{error}</div>}
      </section>
    </main>
  );
}

function RoomPanel({
  room,
  self,
  onReady,
  onStart,
  onLeave
}: {
  room: RoomState;
  self: PlayerSummary | null;
  onReady: (ready: boolean) => void;
  onStart: () => void;
  onLeave: () => void;
}) {
  const allReady = room.players.filter((player) => player.connected).every((player) => player.ready);
  const isHost = self?.host ?? false;
  return (
    <section className="panel room-panel">
      <div className="room-top">
        <div>
          <span className="label">房间号</span>
          <strong>{room.id}</strong>
        </div>
        <button onClick={onLeave}>退出房间</button>
      </div>

      {room.lastRanking.length > 0 && (
        <div className="settlement">
          <h2>上一局排名</h2>
          {room.lastRanking.map((item, index) => (
            <div key={item.playerId}>
              <span>{index + 1}. {item.nickname}</span>
              <b>{item.score} 分</b>
            </div>
          ))}
        </div>
      )}

      <div className="players">
        {room.players.map((player) => (
          <div key={player.id} className="player-row">
            <span>{player.nickname}</span>
            <span>{player.host ? "房主" : ""}</span>
            <span>{player.connected ? (player.ready ? "已准备" : "未准备") : "断线"}</span>
          </div>
        ))}
      </div>

      <div className="room-actions">
        <button className="primary" onClick={() => onReady(!(self?.ready ?? false))}>
          {self?.ready ? "取消准备" : "准备"}
        </button>
        {isHost && (
          <button onClick={onStart} disabled={!allReady}>
            开始游戏
          </button>
        )}
      </div>
    </section>
  );
}

function GameView({
  game,
  self,
  ranking,
  rankOpen,
  setRankOpen,
  onDirection
}: {
  game: GameState;
  self: PlayerSummary | null;
  ranking: GameState["ranking"];
  rankOpen: boolean;
  setRankOpen: (open: boolean) => void;
  onDirection: (direction: Direction) => void;
}) {
  const cell = useMemo(() => `${100 / game.board.width}%`, [game.board.width]);
  const selfSnake = game.snakes.find((snake) => snake.playerId === self?.id);

  return (
    <section className="game-screen">
      <div className="board" style={{ "--cols": game.board.width, "--rows": game.board.height } as React.CSSProperties}>
        <div className="hud top-left">{formatTime(game.timeLeftMs)}</div>
        <div className="hud score">{selfSnake?.score ?? self?.score ?? 0} 分</div>
        <button className="hud rank-button" onClick={() => setRankOpen(!rankOpen)}>排名</button>
        {selfSnake?.status === "dead" && <div className="hud respawn">复活中 {Math.max(0, Math.ceil(((selfSnake.respawnAt ?? 0) - Date.now()) / 1000))}s</div>}

        {game.foods.map((food) => (
          <span
            key={food.id}
            className={`food ${food.kind}`}
            style={cellStyle(food.x, food.y, cell)}
          />
        ))}
        {game.snakes.flatMap((snake) =>
          snake.body.map((part, index) => (
            <span
              key={`${snake.playerId}-${index}`}
              className={`snake-cell ${snake.playerId === self?.id ? "self" : "other"}`}
              style={cellStyle(part.x, part.y, cell)}
            />
          ))
        )}

        {rankOpen && (
          <aside className="rank-panel">
            <strong>排名</strong>
            {ranking.map((item, index) => (
              <div key={item.playerId}>
                <span>{index + 1}. {item.nickname}</span>
                <b>{item.score}</b>
              </div>
            ))}
          </aside>
        )}
        <Joystick onDirection={onDirection} />
      </div>
    </section>
  );
}

function Joystick({ onDirection }: { onDirection: (direction: Direction) => void }) {
  const startRef = useRef<{ x: number; y: number } | null>(null);

  const update = (x: number, y: number) => {
    const start = startRef.current;
    if (!start) return;
    const dx = x - start.x;
    const dy = y - start.y;
    if (Math.abs(dx) < 16 && Math.abs(dy) < 16) return;
    onDirection(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up");
  };

  return (
    <div
      className="joystick"
      onPointerDown={(event) => {
        startRef.current = { x: event.clientX, y: event.clientY };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => update(event.clientX, event.clientY)}
      onPointerUp={() => {
        startRef.current = null;
      }}
    >
      <span />
    </div>
  );
}

function cellStyle(x: number, y: number, size: string): React.CSSProperties {
  return {
    left: `calc(${x} * ${size})`,
    top: `calc(${y} * ${100 / 56}%)`,
    width: size,
    height: `${100 / 56}%`
  };
}

function keyToDirection(key: string): Direction | null {
  if (key === "ArrowUp" || key.toLowerCase() === "w") return "up";
  if (key === "ArrowDown" || key.toLowerCase() === "s") return "down";
  if (key === "ArrowLeft" || key.toLowerCase() === "a") return "left";
  if (key === "ArrowRight" || key.toLowerCase() === "d") return "right";
  return null;
}

function formatTime(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

function createWsUrl(): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const host = window.location.port === "5173" ? `${window.location.hostname}:3000` : window.location.host;
  return `${protocol}//${host}/ws`;
}

function loadIdentity(): LocalIdentity {
  const fallback = {
    playerId: uuidv4(),
    nickname: `游客${Math.floor(1000 + Math.random() * 9000)}`,
    roomId: null
  };
  try {
    return { ...fallback, ...JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") };
  } catch {
    return fallback;
  }
}

function saveIdentity(identity: LocalIdentity): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(identity));
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
