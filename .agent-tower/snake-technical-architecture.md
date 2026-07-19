# 多人联机贪吃蛇单服务器技术架构说明

## 这份文档的目的

这一步已经进入实现准备阶段，但本任务只做架构说明，不写正式实现代码。

目标是先把“浏览器怎么和服务器联机”“服务器怎么管理房间”“游戏为什么要有循环”这些概念讲清楚，后续工程师就可以按这个文档拆任务实现。

## 先用简单语言理解几个概念

### 浏览器页面

浏览器页面就是玩家打开的网址页面。它负责显示大厅、房间、棋盘、蛇、食物、分数、排名和手机轮盘。

它本身不应该决定真正的游戏结果。比如蛇有没有撞墙、谁吃到了食物、谁死亡，最终都应该由服务器判断，这样多人联机才公平。

### WebSocket

WebSocket 可以理解成浏览器和服务器之间的一根“实时电话线”。

普通网页请求像发短信：浏览器问一次，服务器回一次。WebSocket 像一直通话：玩家按方向键后，浏览器可以马上告诉服务器；服务器也可以每秒很多次把最新棋盘状态推给所有玩家。

### Node 服务器

Node 服务器就是第一版游戏的“总控室”。它做三件事：

- 提供网页资源，比如 HTML、CSS、JS。
- 接收每个玩家的 WebSocket 连接。
- 在内存里管理房间、玩家、蛇、食物、分数和游戏倒计时。

### 房间管理

房间管理就是维护“有哪些房间、每个房间有哪些玩家、哪个玩家是房主、这个房间有没有开局”。

比如玩家创建房间后，服务器生成房间号 `839201`，然后把这个房间保存起来。其他玩家输入 `839201` 时，服务器就找到这个房间，把玩家加进去。

### 游戏循环

游戏循环可以理解成游戏的“心跳”。服务器会按固定频率运行，比如每秒 10 到 20 次。

每一次心跳做这些事：

- 读取玩家最后一次输入方向。
- 移动每条蛇。
- 判断是否吃到食物。
- 判断是否撞墙或撞到别人身体。
- 处理死亡、复活、分数和倒计时。
- 把最新游戏状态广播给房间里的所有玩家。

### 内存状态

内存状态就是服务器运行时临时保存的数据，比如：

- 房间列表。
- 玩家连接。
- 每条蛇的位置。
- 食物位置。
- 分数和剩余时间。

第一版用单服务器时，这些状态都存在这台 Node 服务器的内存里。优点是简单、快；缺点是服务器重启后房间会丢失。对第一版联机 Demo 来说，这是可以接受的。

## 单服务器技术架构图

```mermaid
flowchart TD
  P1[玩家 A 浏览器] --> H[HTTP 获取页面资源]
  P2[玩家 B 浏览器] --> H
  P3[玩家 C 浏览器] --> H

  H --> C[前端页面 HTML/CSS/JS]
  C --> WS[建立 WebSocket 连接]

  WS --> S[单台 Node 游戏服务器]
  S --> WR[WebSocket Handler]
  WR --> RR[RoomRegistry 房间登记表]
  RR --> R1[Room 839201]
  RR --> R2[Room 888888]
  R1 --> GE1[GameEngine 游戏引擎]
  R2 --> GE2[GameEngine 游戏引擎]
  GE1 --> WR
  GE2 --> WR
  WR --> B[广播最新游戏状态]
  B --> P1
  B --> P2
  B --> P3
```

这张图可以这样理解：

- 浏览器先通过 HTTP 下载页面。
- 页面加载后，再通过 WebSocket 连到 Node 服务器。
- WebSocket Handler 负责收发消息。
- RoomRegistry 像前台登记本，记录房间号对应哪个 Room。
- Room 保存一个房间里的玩家和游戏状态。
- GameEngine 专门负责蛇移动、碰撞、食物、复活、结算。

## 核心数据流图

### 创建房间

```mermaid
sequenceDiagram
  participant C as 玩家浏览器
  participant WS as WebSocket Handler
  participant RR as RoomRegistry
  participant R as Room

  C->>WS: create_room 昵称
  WS->>RR: 创建房间
  RR->>R: new Room(roomId)
  R->>R: 把创建者设为房主
  RR-->>WS: 返回 roomId
  WS-->>C: room_created 房间号和玩家信息
```

### 加入房间

```mermaid
sequenceDiagram
  participant C as 玩家浏览器
  participant WS as WebSocket Handler
  participant RR as RoomRegistry
  participant R as Room

  C->>WS: join_room roomId 昵称
  WS->>RR: 查找 roomId
  RR->>R: 找到房间
  R->>R: 检查游戏是否已开始
  R->>R: 加入玩家
  R-->>WS: 返回房间状态
  WS-->>C: room_joined
  WS-->>R: 广播玩家列表变化
```

### 准备和开始

```mermaid
sequenceDiagram
  participant C as 玩家浏览器
  participant WS as WebSocket Handler
  participant R as Room
  participant GE as GameEngine

  C->>WS: set_ready true
  WS->>R: 更新玩家准备状态
  R-->>WS: 广播准备状态

  C->>WS: start_game
  WS->>R: 检查是否房主、是否全员准备
  R->>GE: 初始化棋盘、蛇、食物、倒计时
  GE-->>R: 游戏开始
  R-->>WS: 广播 game_started
```

### 移动输入和服务器 Tick

```mermaid
sequenceDiagram
  participant C as 玩家浏览器
  participant WS as WebSocket Handler
  participant R as Room
  participant GE as GameEngine

  C->>WS: input_direction up/down/left/right
  WS->>R: 保存玩家最后输入方向
  loop 每次服务器 tick
    R->>GE: tick(deltaTime)
    GE->>GE: 移动蛇、碰撞检测、食物刷新、计分
    GE-->>R: 最新游戏状态
    R-->>WS: broadcast game_state
    WS-->>C: game_state
  end
```

### 死亡、复活、结算回房间

```mermaid
flowchart TD
  A[服务器 tick 检查碰撞] --> B{是否死亡}
  B -- 否 --> C[继续游戏]
  B -- 是 --> D[蛇身转成掉落食物]
  D --> E[玩家进入 3 秒复活倒计时]
  E --> F[自动复活到安全位置]
  F --> C
  C --> G{5 分钟是否结束}
  G -- 否 --> A
  G -- 是 --> H[按分数生成排名]
  H --> I[广播 game_over]
  I --> J[玩家回到/停留在房间]
  J --> K[所有成员退出后房间销毁]
```

## 推荐项目目录结构

下面是后续实现时建议的目录结构。具体框架可以按项目现有技术栈调整，但职责建议保持清晰。

```text
snake-game/
  package.json
  src/
    client/
      app/
        main.ts
        routes.ts
      components/
        LobbyPage.tsx
        RoomPage.tsx
        GameScreen.tsx
        MobileJoystick.tsx
        RankingOverlay.tsx
      styles/
        globals.css
        game.css

    server/
      index.ts
      httpServer.ts
      websocket/
        socketServer.ts
        messageHandler.ts
        connectionRegistry.ts
      rooms/
        Room.ts
        RoomRegistry.ts
        PlayerSession.ts
      game/
        GameEngine.ts
        collision.ts
        food.ts
        spawn.ts
        scoring.ts
        constants.ts

    shared/
      types/
        game.ts
        room.ts
        player.ts
      protocol/
        clientMessages.ts
        serverMessages.ts
        validators.ts

  tests/
    game/
      collision.test.ts
      food.test.ts
      spawn.test.ts
      gameEngine.test.ts
    server/
      roomRegistry.test.ts
      websocketMessages.test.ts
    e2e/
      multiplayer-flow.spec.ts
```

### 为什么这样分目录

- `client/`：浏览器页面代码，只负责显示和用户操作。
- `server/`：Node 服务器代码，负责连接、房间、游戏状态。
- `shared/`：前后端都要用的类型和消息协议，避免前端和后端对消息格式理解不一致。
- `tests/`：测试，先重点测游戏规则和房间逻辑。

## 核心模块职责

### server

启动 HTTP 服务和 WebSocket 服务。可以理解为整个后端程序的入口。

### websocket handler

负责处理浏览器发来的消息，比如创建房间、加入房间、准备、开始、方向输入、断线重连。

它不应该直接写复杂游戏规则，而是把请求转交给 Room 或 GameEngine。

### RoomRegistry

房间登记表。职责是：

- 创建房间号。
- 根据房间号找到房间。
- 删除空房间。
- 未来如果升级多服务器，可以把“房间在哪台服务器”这件事抽象到这里。

### Room

一个房间对象。职责是：

- 保存房间玩家。
- 保存房主是谁。
- 管理准备状态。
- 管理游戏是否开始。
- 持有一个 GameEngine。
- 把 GameEngine 的结果广播给房间里的玩家。

### GameEngine

真正的游戏规则核心。职责是：

- 初始化地图、蛇、食物。
- 每次 tick 移动蛇。
- 计算分数。
- 处理死亡和复活。
- 判断 5 分钟结束并生成排名。

GameEngine 最好不要直接依赖 WebSocket。这样以后写测试会简单，也方便未来换网络层。

### collision / food / spawn

这些是 GameEngine 里的小工具模块：

- `collision`：判断撞墙、头撞别人身体。
- `food`：生成普通食物、把死亡蛇身转成掉落食物。
- `spawn`：找复活位置，尽量避免复活到危险区域。

### client UI

浏览器界面。职责是：

- 显示大厅、房间、棋盘、排名、结算。
- 把玩家点击、键盘、轮盘输入发送给服务器。
- 接收服务器广播的 game_state 并渲染。

### mobile controls

手机虚拟轮盘。职责是：

- 把手指拖动转换成方向。
- 只发送方向输入，不直接修改蛇的位置。
- 保持半透明浮在棋盘上，不遮挡核心视野。

## WebSocket 消息协议草案

协议可以理解成前端和后端约定的“通信暗号”。双方都按同一格式说话，系统才不会乱。

### client -> server

```ts
type ClientMessage =
  | { type: "create_room"; nickname: string }
  | { type: "join_room"; roomId: string; nickname: string }
  | { type: "leave_room" }
  | { type: "update_nickname"; nickname: string }
  | { type: "set_ready"; ready: boolean }
  | { type: "start_game" }
  | { type: "input_direction"; direction: "up" | "down" | "left" | "right"; seq: number }
  | { type: "reconnect"; roomId: string; playerId: string }
  | { type: "ping"; clientTime: number };
```

说明：

- `create_room`：创建房间，创建者成为房主。
- `join_room`：输入房间号加入房间。
- `set_ready`：玩家准备或取消准备。
- `start_game`：房主开始游戏。
- `input_direction`：玩家移动方向。`seq` 是输入序号，用来排查乱序。
- `reconnect`：刷新或断线后尝试回到原房间。
- `ping`：测延迟或保持连接。

### server -> client

```ts
type ServerMessage =
  | { type: "error"; code: string; message: string }
  | { type: "room_created"; room: RoomState; self: PlayerState }
  | { type: "room_joined"; room: RoomState; self: PlayerState }
  | { type: "room_state"; room: RoomState }
  | { type: "game_started"; state: GameState }
  | { type: "game_state"; state: GameState; serverTime: number; tick: number }
  | { type: "player_died"; playerId: string; respawnAt: number }
  | { type: "player_respawned"; playerId: string }
  | { type: "game_over"; ranking: RankingItem[]; room: RoomState }
  | { type: "pong"; serverTime: number };
```

说明：

- `room_state`：房间玩家列表、房主、准备状态。
- `game_state`：服务器每次 tick 后广播的棋盘状态。
- `player_died`：某玩家死亡，客户端可以显示复活倒计时。
- `game_over`：5 分钟结束后的排名，房间仍保留。

## 为什么第一版采用单服务器

第一版目标是先把核心体验做出来：

- 不登录，自动游客。
- 创建房间、输入房间号加入。
- 多人同屏移动。
- 房主开始。
- 5 分钟一局。
- 死亡 3 秒复活。
- 按分数排名。
- 手机轮盘操作。

这些功能本身已经不少。如果一开始就做多服务器，会额外引入负载均衡、房间路由、跨服务器同步、Redis、服务发现等复杂问题，初学者理解成本和测试成本都会大很多。

单服务器的优点：

- 架构简单，容易理解。
- 游戏状态都在一处，实时同步更容易。
- 调试方便。
- 第一版开发速度快。

单服务器的限制：

- 服务器重启后内存房间会丢失。
- 玩家量太大时需要扩展。
- 单台服务器故障会影响全部房间。

## 如何为未来多服务器预留口子

虽然第一版是单服务器，但代码可以提前把边界设计好。

### RoomRegistry 留扩展口

第一版：

```text
RoomRegistry = 内存里的 Map<roomId, Room>
```

未来多服务器：

```text
RoomRegistry = 本机房间 Map + Redis 房间路由表
Redis 只记录 roomId 在哪台服务器，不记录每一帧蛇的位置
```

也就是说，未来 Redis 更像“前台登记本”，只告诉玩家房间在哪里，不负责保存实时游戏画面。

### GameEngine 独立

GameEngine 不直接碰 WebSocket，只接收输入、产出状态。这样以后不管是单服务器还是多服务器，游戏规则都不用大改。

推荐边界：

```text
WebSocket 负责通信
Room 负责房间
GameEngine 负责游戏规则
RoomRegistry 负责找房间
```

## 实现阶段顺序建议

### 1. 先做核心游戏引擎

先不管 WebSocket 和页面，先写纯逻辑：

- 地图。
- 蛇移动。
- 普通食物。
- 吃食物加分。
- 撞墙死亡。
- 头撞别人身体死亡。
- 撞自己不死亡。
- 死亡蛇身转食物。
- 3 秒复活。
- 5 分钟结算。

这样最容易测试。

### 2. 再做 WebSocket 房间

实现：

- 创建房间。
- 加入房间。
- 房主。
- 准备。
- 开始。
- 断线重连。
- 房间空了销毁。

### 3. 再做前端 UI

实现：

- 大厅。
- 房间等待页。
- 手机端棋盘全屏 UI。
- 排名浮层。
- 结算后回房间。

### 4. 再做移动端控制

实现：

- 半透明虚拟轮盘。
- 触摸方向计算。
- 防止误触。
- 和键盘输入共用同一套方向消息。

### 5. 最后做测试交付

建议测试：

- GameEngine 单元测试。
- 房间管理测试。
- WebSocket 消息测试。
- 两个浏览器联机 E2E。
- 手机视口截图检查。

## 本任务边界

- 本任务只输出架构文档。
- 不修改业务代码。
- 不实现 WebSocket。
- 不实现前端 UI。
- 不实现游戏逻辑。
- 后续进入代码实现前，建议先确认本架构文档中的目录结构和模块边界。
