# 多人贪吃蛇

单服务器多人贪吃蛇游戏。Node.js 进程同时提供前端静态资源、WebSocket 联机服务和内存房间状态。

## Docker Compose 一键部署

环境要求：Docker Engine 与 Docker Compose V2。

构建并后台启动：

```bash
docker compose up --build -d
```

启动完成后访问：

```text
http://localhost:3000
```

查看容器状态与健康检查：

```bash
docker compose ps
curl http://localhost:3000/health
```

实时查看日志：

```bash
docker compose logs -f snake
```

停止并删除容器和 Compose 网络：

```bash
docker compose down
```

如果宿主机的 3000 端口已占用，可以修改对外端口：

```bash
SNAKE_PORT=8080 docker compose up --build -d
```

此时访问 `http://localhost:8080`。容器内服务仍监听 `0.0.0.0:3000`。

默认从 AWS Public ECR 获取官方 Node.js 基础镜像。需要改用其他兼容镜像源时：

```bash
NODE_IMAGE=node:22-alpine docker compose up --build -d
```

## 本地开发

安装依赖并启动前后端开发服务：

```bash
npm install
npm run dev
```

生产构建与本地启动：

```bash
npm run build
PORT=3000 HOST=0.0.0.0 npm run start
```

质量检查：

```bash
npm run typecheck
npm run test
npm run build
```

## 部署边界

- Compose 固定运行一个游戏服务实例，避免不同实例之间出现房间状态不一致。
- 房间、玩家和局内状态保存在 Node.js 内存中，容器重启后不会保留。
- 当前配置不包含数据库、Redis、反向代理或 TLS；公网部署时应由外部平台或网关负责 HTTPS/WSS。
