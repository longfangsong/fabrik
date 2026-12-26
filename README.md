# Fabrik

一个自用的 AI Software Factory:监视若干 GitHub 仓库,对每条 issue 做 Triage(接还是不接),自动派 coding agent 修复并开 PR,然后对自己开的 PR 走完整个 review 循环。详见 [docs/prd/](docs/prd/) 与 [CONTEXT.md](CONTEXT.md)(领域词汇表);代码如何组织见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 运行要求

- **本地开发**:Node ≥24、[pi](https://www.npmjs.com/package/@earendil-works/pi-coding-agent)(coding agent 运行时)、`gh`(已登录或设好 `GH_TOKEN`)、`git`
- **容器部署**:只需要 Docker;LLM endpoint 必须从运行环境可达(默认假设在你自己的局域网内)

## 本地开发

```sh
npm ci
echo 'TOKEN=<bot 账号的 GitHub token>' > .fabrik/.env

# 登记要监视的仓库(只处理登记之后新开的 issue)
node --env-file=.fabrik/.env src/main.ts repo add owner/name

# 启动 Factory(轮询 → Triage → 执行 → PR review 循环)
npm start

# 类型检查与测试
npm run check
npm test
```

CLI:

```sh
node src/main.ts [--repo owner/name]   # 只监视某个仓库
node src/main.ts repo add <owner/name>
node src/main.ts repo rm <owner/name>
```

## Docker

镜像由 CI 构建并发布到 ghcr.io(push main 出滚动 `main` 标签,tag 出语义化版本):

```sh
docker pull ghcr.io/<you>/fabrik:main
```

### 环境变量

| 变量 | 必需 | 说明 |
|---|---|---|
| `TOKEN` | 是 | bot 账号的 GitHub token(Factory 与执行体共用) |
| `PI_PROVIDER` / `PI_MODEL` | 否 | pi 使用的 provider 与 model;不设则用镜像内 `/pi-config` 的配置 |

LLM endpoint 通过 pi 的配置文件指定(`models.json`,放在挂载到 `/pi-config` 的目录里),例如:

```json
{
  "providers": {
    "myllm": {
      "baseUrl": "http://192.168.1.10:4000/v1",
      "api": "openai-completions",
      "apiKey": "***"
    }
  }
}
```

### 运行

镜像零挂载即可独立工作,但状态(SQLite、worktree、日志)会随容器消失。要跨重建保留状态,把 `.fabrik/` 挂成 volume:

```sh
docker run -d \
  -e TOKEN=*** \
  -v fabrik-state:/app/.fabrik \
  -v ./pi-config:/pi-config:ro \
  --restart unless-stopped \
  ghcr.io/<you>/fabrik:main
```

要自定义配置,把 `config.json` 放进 `/app/.fabrik/`(随状态卷持久化),或挂载到 `/app/config.json`,也可以用 `FABRIK_CONFIG` 指定路径;不提供配置文件时全部使用内置默认值。例如:

```sh
docker run -d \
  -e TOKEN=*** \
  -v fabrik-state:/app/.fabrik \
  -v ./config.json:/app/config.json:ro \
  -v ./pi-config:/pi-config:ro \
  --restart unless-stopped \
  ghcr.io/<you>/fabrik:main
```

登记仓库(状态在 volume 里,只需做一次):

```sh
docker run --rm -v fabrik-state:/app/.fabrik -e TOKEN=*** \
  ghcr.io/<you>/fabrik:main repo add owner/name
```

### 安全边界

容器内部是信任域:coding agent 会在容器内执行任意构建脚本,并持有与 Factory 相同的 GitHub 凭据。唯一的边界要求是 **agent 碰不到宿主机**——不要给容器加 `--privileged`、不要挂载 docker socket、不要挂载宿主机敏感目录。已知并接受的风险见 [PRD 0002](docs/prd/0002-containerized-deployment.md) 的 Further Notes。

## 配置

用户配置文件不会烧进镜像。按以下顺序查找(找到即用):

1. 环境变量 `FABRIK_CONFIG` 指定的文件路径
2. `.fabrik/config.json`(本地开发或容器状态卷内)
3. 仓库根目录的 `config.json`(本地开发默认值,容器内可挂载到 `/app/config.json`)

找不到任何配置文件时使用内置默认值:

| 字段 | 默认 | 说明 |
|---|---|---|
| `pollIntervalMs` | 180000 | 轮询间隔 |
| `maxPerRepo` | 1 | 单仓库并行 Work 上限 |
| `maxGlobal` | 3 | 全局并行 Work 上限 |
| `triageTimeoutMs` | 180000 | Triage 超时 |
| `executeTimeoutMs` | 1800000 | 执行体单次开工超时 |

## CI

`.github/workflows/build.yml`:类型检查(`tsc --noEmit`)与测试(`npm test`)作为门禁,通过后构建 linux/amd64 + linux/arm64 多架构镜像并推送 ghcr.io。触发条件:push `main`(滚动标签)或 push `v*` tag(版本标签)。