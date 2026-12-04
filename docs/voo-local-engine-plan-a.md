# VOO Local Engine（方案 A）统一本地服务架构与打包设计

## 1. 产品决策与总体架构

**方案 A 核心原则**：
1. 所有本地 AI 能力收敛为**唯一本机回环守护服务 `VOO Local Engine`**（默认监听 `http://127.0.0.1:1234`，支持 `VOO_LOCAL_ENGINE_PORT` 覆盖）。
2. **Web 端（`https://voo.run` / `localhost`）与轻量桌面 App（Electron）共享同一本机服务与同一模型目录**，避免重复下载模型权重或重复拉起进程。
3. **单安装包体积受控（目标 ~250–350 MB）**：安装包仅内嵌 `VOO Local Engine` 服务程序与轻量资产（开箱离线可用），所有 GB 级大模型（如 `Hunyuan3D-Swift`、`sd-server` 权重、`Unlimited-SVG`）均由服务内部托管一键下载，支持 HTTP Range 断点续传、SHA-256 校验与自定义存储目录（默认优先探测外置盘 `/Volumes/TD/models`）。

```mermaid
flowchart LR
  Web["Web 端 (https://voo.run / localhost)"] -->|"CORS + Chrome PNA + Bearer Token"| Engine
  Desktop["轻量桌面 App (Electron)"] -->|"Probe-first 复用 / 按需托管启动 + IPC"| Engine
  Engine["VOO Local Engine (127.0.0.1:1234)"]
  Engine --> Assets["/assets/:filename (内置/本地轻量 ONNX & WASM)"]
  Engine --> Queue["单队列 FIFO 调度 + 空闲 LRU 卸载"]
  Queue --> Hy3d["Hunyuan3D-Swift (hy3d + mlx.metallib)"]
  Queue --> Sd["sd-server (可选扩展: 本地生图/重绘)"]
  Queue --> Svg["Unlimited-SVG (可选扩展: 矢量 LLM)"]
  Engine --> Storage["自定义模型目录 (默认 /Volumes/TD/models)"]
```

---

## 2. Web 端发现与配对流程

1. **探测（Discovery）**：Web 客户端调用 `GET http://127.0.0.1:1234/health`（公开只读接口，返回版本、平台 `darwin-arm64`、模型根目录、队列与运行时状态，不暴露任何敏感 Token）。
2. **Chrome Private Network Access（PNA）+ CORS 白名单**：
   - 允许的 `Origin`：`http(s)://localhost:*`、`http(s)://127.0.0.1:*`、`https://voo.run`、`https://*.voo.run`、`file://`、`voo://app`、`chrome-extension://*`（可通过 `VOO_LOCAL_ENGINE_ALLOWED_ORIGINS` 追加）。
   - 预检请求（`OPTIONS` 携带 `Access-Control-Request-Private-Network: true`）返回 `204` 并附带 `Access-Control-Allow-Private-Network: true` 与白名单 `Access-Control-Allow-Origin`。
   - 非白名单 `Origin` 直接返回 `403 origin_not_allowed`，不回显 CORS 头。
3. **握手与 Bearer Token 鉴权**：
   - 白名单来源调用 `POST /auth/handshake`（可选开启 `--require-pair-code` 校验 6 位本地配对码）获取有时效的会话 Bearer Token。
   - 所有状态变更和计算接口（`POST /models/storage`、`POST /models/:id/install`、`DELETE /models/:id`、`POST /jobs`、`GET /jobs/:id`、`DELETE /jobs/:id`、`POST /sdcpp/v1/*`）严格校验 `Authorization: Bearer <token>`，缺失或非法返回 `401 unauthorized`。

---

## 3. 轻量桌面 App（Electron）复用流程

1. `electron/local_engine_manager.js` 在 `vooDesktop.localEngine.ensureRunning()` 时**先探测 `127.0.0.1:1234/health`**：
   - 若本机已运行 `VOO Local Engine`（例如由 macOS `LaunchAgent` 或另一个窗口启动），直接进入 `mode: "reused"` 复用该实例，不重复启动进程；退出 App 时也不会误杀共享常驻服务。
   - 若未运行，则按需拉起内嵌 `createLocalEngineServer` 实例（`mode: "managed"`），并在 App 退出时优雅回收。
2. 桌面渲染进程通过 `vooDesktop.localEngine` IPC 桥完成状态查询、启动/停止、原生文件夹选择器修改存储目录以及免 CORS 环回请求代理。
3. 所有前端轻量模型加载器（抠图 `matting_models.js`、矢量化 `local_vectorize.js`、AI 涂抹消除 `local_ai_repair.js`、超分 `local_upscale.js`）均通过 `src/canvas/editor/model_asset_loader.js` 优先从已连接的 `VOO Local Engine` `/assets/:filename` 拉取，再回退到 Electron 内置磁盘、浏览器缓存与远程 CDN，消除对 `voo.run` 404 的强依赖。

---

## 4. API 契约总览

| 路由 | 鉴权 | 说明 |
| --- | --- | --- |
| `GET /health` | 公开（白名单 Origin） | 服务版本、平台 `darwin-arm64`、模型根目录、内存/队列状态、运行时探测 |
| `POST /auth/handshake` | 白名单 Origin | Web/桌面一键握手签发会话 Bearer Token（可选配对码） |
| `GET /capabilities` | 白名单 Origin | 统一声明 `matting` / `repair` / `vectorize` / `upscale` / `image` / `3d` 就绪或可下载状态 |
| `GET /models` | 白名单 Origin | 全部轻量与重型模型清单、安装状态、体积、路径、下载进度 |
| `POST /models/storage` | Bearer Token | 切换并持久化模型存储根目录（如 `/Volumes/TD/models`）与运行时路径 |
| `POST /models/:id/install` | Bearer Token | 启动托管下载（HTTP Range 断点续传 + SHA-256 校验 + 原子落盘） |
| `GET /models/:id/progress` | 白名单 Origin | 查询下载进度 JSON（支持 `?stream=1` 或 `Accept: text/event-stream` SSE） |
| `POST /models/:id/cancel` / `DELETE /models/:id` | Bearer Token | 取消下载或删除受管存储目录内的模型权重（保护内置只读资产） |
| `GET /assets/:filename` | 白名单 Origin | 提供内置或本地缓存的轻量 `.onnx`/`.wasm` 资产（支持 `HEAD`、`ETag`、`Range`） |
| `POST /jobs` / `GET /jobs/:id` / `DELETE /jobs/:id` | Bearer Token | 统一单队列 FIFO 任务调度、进度查询与取消，附带空闲 LRU 模型卸载 |
| `/sdcpp/v1/*` | 写/查需 Bearer Token | 兼容既有 `sd-server` 协议的适配层 |

---

## 5. 模型目录结构与分级资产清单

默认模型根目录优先探测 `/Volumes/TD/models`，否则回退 `~/.voo-local-engine/models`：

```text
/Volumes/TD/models/
├── assets/                   # 托管下载或覆盖的轻量 ONNX/WASM 资产
│   ├── ben3-fp16.onnx
│   ├── lama_512_int8.onnx
│   ├── rmbg-1.4-fp16.onnx
│   ├── rustorizer.wasm
│   └── u2netp.onnx
├── hunyuan3d-mlx/            # Hunyuan3D-Swift 原生 MLX 3D 权重
│   ├── shape-small/          # ~3.82 GB（默认推荐，~5.6 GB 峰值内存）
│   ├── shape-large/          # ~5.4 GB
│   ├── paint-small/          # ~12 GB（高内存）
│   └── paint-large/          # ~18 GB（高内存）
├── sd-server/                # 后续扩展：stable-diffusion.cpp GGUF 权重
│   └── qwen-image-2.1-q4/
└── unlimited-svg/            # 后续扩展：Unlimited-SVG 权重或外部端点配置
```

### 安装包内置轻量资产预算（~250–350 MB）

- 已随仓库内置并校验通过：`realesr-general-x4v3.onnx`（4.87 MB）、`realesr-animevideov3.onnx`（2.49 MB）。
- 清单已定义 SHA-256 与上游源、发版构建时按需拉取/注入：`u2netp.onnx`（4.57 MB）、`rustorizer.wasm`（1.46 MB）、`lama_512_int8.onnx`（62.07 MB）、`lama_512_fp16.onnx`（106.56 MB）、`rmbg-1.4-fp16.onnx`（88.22 MB）。
- 托管下载重型/增强模型：`ben3-fp16.onnx`（216.90 MB）、`shape-small`、`shape-large`、`paint-small`、`paint-large`、`sd-server-qwen-image`、`unlimited-svg`。

---

## 6. 内存保护与扩展方式

- **统一内存防 OOM**：单队列 FIFO（`maxConcurrency = 1`），切换重型模型前自动释放前一个已加载模型；空闲超过 `VOO_LOCAL_ENGINE_IDLE_UNLOAD_MS`（默认 5 分钟）自动触发 LRU 卸载。
- **接入 `sd-server`**：将 Apple Silicon Metal 编译版 `sd-server` 置于 `/Volumes/TD/env/bin/sd-server`（或通过 `VOO_SD_SERVER_BIN` / `POST /models/storage` 配置 `sdServerEndpoint`），并把 GGUF 权重放入 `<modelsRoot>/sd-server/qwen-image-2.1-q4/` 即可自动点亮 `image` 能力。
- **接入 `Unlimited-SVG`**：在 `POST /models/storage` 中设置 `unlimitedSvgEndpoint`（例如 `http://127.0.0.1:10000/v1`）或将本地权重放入 `<modelsRoot>/unlimited-svg/`。
- **废弃说明**：旧版无入口 Python `hunyuan3d:8081` 后端已标记为 `deprecated: true`，默认 3D 路由统一收口到 `VOO Local Engine` 内的原生 Swift `Hunyuan3D-Swift`（`hy3d`）。

---

## 7. macOS Apple Silicon 打包与运行

```bash
# 本地启动统一服务
npm run local-engine:start

# 构建 macOS Apple Silicon 单安装包目录（含 manifest.json 与 LaunchAgent plist）
npm run local-engine:build:mac

# 构建并输出 DMG 安装镜像
node scripts/build-local-engine-macos.mjs --dmg
```
