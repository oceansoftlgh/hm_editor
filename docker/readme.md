# emr-editor 服务 Docker 化

本目录是 **emr-editor 站点服务**的容器化部署单元，包含镜像构建文件（`Dockerfile`）与容器编排文件（`docker-compose.yml`）。

服务入口为 `docker/index.js`（Express，容器内监听 `0.0.0.0:39090`），对外提供：

- `/emr-editor/**` —— 站点静态资源（`vendor/`、`album/`、`album_public/` 等）
- `/emr-editor/album/` —— 图片素材库目录浏览（模板 `album_public/directory.html`）
- `/emr-editor/health` —— 健康检查，返回 `{"status":"UP"}`
- `/emr-editor/dynamicHeader`、`/dynamicFooter`、`/dynamicHtml`、`/dynamicHeaderFooter` —— 打印组件用的动态页眉/页脚 HTML 存取
- `/emr-editor/base64` —— 参数 Base64 编码

> 说明：项目根目录的 `Dockerfile` / `docker-compose.yml` / `docker-compose.prod.yml` 属于**另一套服务**（完整编辑器服务，端口 `3071`），与本目录的 `39090` 服务互不影响，请勿混用。

---

## 一、目录结构

```
docker/
├── Dockerfile           # 第一步：构建启动镜像
├── docker-compose.yml   # 第二步：根据镜像启动容器
├── index.js             # 服务入口（Express，39090）
├── package.json         # 服务描述与依赖声明
├── node_modules.tar     # 离线依赖包（构建镜像时不联网装包）
└── readme.md            # 本文档
```

镜像内站点根为 `/app`：

| 容器内路径 | 来源 | 说明 |
| --- | --- | --- |
| `/app/index.js` | `docker/index.js` | 服务入口 |
| `/app/package.json` | `docker/package.json` | 服务描述 |
| `/app/node_modules` | `docker/node_modules.tar` | 离线依赖（纯 JS，无原生模块） |
| `/app/vendor` | `vendor/` | 第三方库：jquery / bootstrap / font-awesome 等 |
| `/app/album` | `album/` | 图片素材库 |
| `/app/album_public` | `album_public/` | 素材库目录页模板 |

站点根同时是 `express.static` 的根，因此 `/emr-editor/<路径>` 映射到 `/app/<路径>`；
`serve-index` 的模板路径 `./album_public/directory.html` 相对进程 cwd 解析，故 `WORKDIR` 固定为 `/app`。

---

## 二、第一步：构建镜像

**在项目根目录执行**（构建上下文为项目根，需要读取 `vendor/`、`album/`、`album_public/`）：

```bash
docker build -f docker/Dockerfile -t hmeditor/emr-editor:latest .
```

常用参数：

```bash
# 指定镜像标签
docker build -f docker/Dockerfile -t hmeditor/emr-editor:1.0.0 .

# 需要 wkhtmltopdf 打印能力时，改用团队基础镜像（由根目录 Dockerfile.base 构建）
docker build -f docker/Dockerfile \
  --build-arg BASE_IMAGE=hmeditor/node_wkhtmltox:14.18.3-0.12.4 \
  -t hmeditor/emr-editor:latest .
```

依赖安装**不访问 npm 仓库**：依赖来自仓库内的 `docker/node_modules.tar`（`tar -xf` 直接解压）。
但构建仍需访问镜像源——拉取基础镜像、`# syntax=docker/dockerfile:1` 前端镜像，以及 `apk add tzdata`；
内网离线环境请参考第六章对应说明。

构建完成后确认镜像：

```bash
docker images hmeditor/emr-editor
```

---

## 三、第二步：根据镜像启动容器

```bash
docker compose -f docker/docker-compose.yml up -d
```

常用运维命令：

```bash
docker compose -f docker/docker-compose.yml ps        # 查看状态与健康检查结果
docker compose -f docker/docker-compose.yml logs -f   # 跟踪日志
docker compose -f docker/docker-compose.yml down      # 停止并移除容器
docker compose -f docker/docker-compose.yml restart   # 重启
```

`docker-compose.yml` 中只声明 `image`、不声明 `build`，以保证「构建镜像」与「启动容器」两步分离；镜像不存在时 `up` 会直接失败并提示镜像名，此时请先执行第二步（构建镜像）。

---

## 四、验证

```bash
# 健康检查
curl http://localhost:39090/emr-editor/health
# 预期：{"status":"UP"}

# 静态资源
curl -I http://localhost:39090/emr-editor/vendor/font-awesome.min.css

# 素材库目录页
curl http://localhost:39090/emr-editor/album/
```

容器健康状态：

```bash
docker inspect --format '{{.State.Health.Status}}' hmeditor-emr-editor
```

---

## 五、端口与参数

| 项 | 值 | 说明 |
| --- | --- | --- |
| 容器内端口 | `39090` | `docker/index.js` 中硬编码，`EXPOSE` 与之保持一致 |
| 宿主机端口 | `39090` | compose 中 `39090:39090`，如需改为 `8080:39090` 请修改 compose |
| `NODE_ENV` | `production` | |
| `TZ` | `Asia/Shanghai` | |

宿主机端口被占用时，改 compose 的端口映射即可；容器内端口由服务代码固定，不要改动。

---

## 六、常见问题

**构建报 `COPY failed: file not found`**
构建上下文必须是项目根目录，不能在 `docker/` 目录下执行 `docker build .`。

**构建上下文过大导致传输慢**
项目根的 `.dockerignore` 已排除 `.git`、`/node_modules`、`/logs`、`/tmp` 等；如仍偏大，可继续追加排除项。

**`docker compose up` 报找不到镜像 `hmeditor/emr-editor:latest`**
第二步依赖第一步的产物，请先执行 `docker build -f docker/Dockerfile -t hmeditor/emr-editor:latest .`。

**需要挂载宿主机素材目录**
在 `docker-compose.yml` 的 `services.emr-editor` 下放开 `volumes` 注释，例如 `./album:/app/album:ro`。

**构建时拉取 `docker/dockerfile:1` 失败**
`Dockerfile` 首行 `# syntax=docker/dockerfile:1` 会让 BuildKit 拉取该前端镜像。内网离线构建需预先 `docker pull docker/dockerfile:1` 并保证镜像源可达，或改用 `DOCKER_BUILDKIT=0 docker build ...` 走传统构建器。

**Docker Hub（docker.io）拉取超时**
为 dockerd 配置镜像加速后重试，`/etc/docker/daemon.json`：

```json
{ "registry-mirrors": ["https://docker.m.daocloud.io"] }
```

---

## 七、构建与验证记录（2026-11-23）

本次已按第二、三章完成构建与启动验证，**镜像仅保留在本地，未推送 Docker Hub**。

| 项 | 值 |
| --- | --- |
| 镜像 | `hmeditor/emr-editor:latest`（image id `3e8358e400d5`） |
| 基础镜像 | `node:14.18.3-alpine`（digest `sha256:a9b200d25469…`） |
| 镜像体积 | 133 MB |
| 导出 tar | `hmeditor-emr-editor-latest.tar`，132.7 MB，sha256 `bf6dcfae3c0812c7855f649d6d7ca6ed6d20c09d12e6629d1bd081d366f927f6` |
| 推送状态 | 未推送（按要求保留在本机 docker 存储中） |

验证结果（第四章全部通过）：

- `/emr-editor/health` → `{"status":"UP"}`
- `/emr-editor/vendor/font-awesome.min.css` → `200`，`Content-Length: 999515`
- `/emr-editor/album/` → 返回 `album_public/directory.html` 目录页
- `/emr-editor/base64` → `{"param":"abc"}` 返回 `ImFiYyI=`
- `docker compose -f docker/docker-compose.yml up -d` → 容器 `Up (healthy)`；`down` 可正常清理
- 容器内 `node -v` → v14.18.3，`TZ=Asia/Shanghai` 生效（`GMT+0800`）

构建环境说明：本机构建机未安装 Docker Desktop，构建在 WSL2（Alpine 3.21 + Docker 27.3.1，overlay2）中完成，dockerd 配置了 `registry-mirrors: https://docker.m.daocloud.io` 以便拉取 `node:14.18.3-alpine`。镜像内容与 Dockerfile 一致，未因构建环境做任何改动。

未覆盖项：需要 wkhtmltopdf 打印能力的变体（`--build-arg BASE_IMAGE=hmeditor/node_wkhtmltox:14.18.3-0.12.4`）本次未构建——其底座 `Dockerfile.base` 依赖仓库根 `wkhtmltox/` 目录下的 deb 包，当前仓库未提供。
