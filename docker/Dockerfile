# syntax=docker/dockerfile:1
#
# emr-editor 站点服务镜像（服务入口：docker/index.js，容器内端口 39090）
#
# 构建上下文 = 项目根目录（需要读取 vendor/、album/、album_public/ 等站点资源）
#   docker build -f docker/Dockerfile -t hmeditor/emr-editor:latest .
#
# 镜像内站点根 = /app
#   /app/index.js       服务入口（express，监听 0.0.0.0:39090）
#   /app/package.json   服务描述
#   /app/node_modules   离线依赖（由 docker/node_modules.tar 解压而来）
#   /app/vendor         第三方库（jquery / bootstrap / font-awesome 等）
#   /app/album          图片素材库（由 /emr-editor/album 提供目录浏览）
#   /app/album_public   素材库目录页模板
#
# 站点根同时是 express.static 的根，因此 /emr-editor/<路径> 映射到 /app/<路径>；
# serve-index 的模板 './album_public/directory.html' 相对进程 cwd 解析，
# 故 WORKDIR 必须保持在 /app。

# 默认使用官方 node 镜像（依赖全部为纯 JS，无需联网装包、无原生模块）。
# 需要 wkhtmltopdf 打印能力时改用团队基础镜像：
#   docker build -f docker/Dockerfile --build-arg BASE_IMAGE=hmeditor/node_wkhtmltox:14.18.3-0.12.4 -t hmeditor/emr-editor:latest .
ARG BASE_IMAGE=node:14.18.3-alpine
FROM ${BASE_IMAGE}

# 时区数据：Node 解析 TZ=Asia/Shanghai 需要 tzdata
RUN apk add --no-cache tzdata 2>/dev/null || true

ENV NODE_ENV=production \
    TZ=Asia/Shanghai

WORKDIR /app

# 1) 离线依赖：使用仓库内预置的 node_modules.tar，构建过程不访问外网
COPY docker/package.json ./package.json
COPY docker/node_modules.tar ./node_modules.tar
RUN tar -xf node_modules.tar \
    && rm -f node_modules.tar \
    && node -e "require('express');require('serve-index');require('body-parser');require('uuid/v1');console.log('node_modules ready')"

# 2) 服务入口
COPY docker/index.js ./index.js

# 3) 站点静态资源
COPY vendor ./vendor
COPY album ./album
COPY album_public ./album_public

EXPOSE 39090

# 健康检查走服务自带的 /emr-editor/health，用 node 发起请求，不依赖 curl/wget
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD node -e "require('http').get('http://127.0.0.1:39090/emr-editor/health',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"

CMD ["node", "index.js"]
