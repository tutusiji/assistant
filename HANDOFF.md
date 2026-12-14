# 天司助手 · Tiansi Assistant｜内网版开发交接书

交接日期：2026-12-15 · 源码基线：`tiansi-assistant` v0.3.1 · 下一阶段：内网试点（建议版本 v0.4.0，尚未开发）

**先做员工能下载、知道有新版、反馈能到后台的最小版本。** 没有组策略权限不妨碍建设服务端，但员工能否加载解压版仍取决于公司策略。内网服务器可用不等于浏览器可以自动安装。本文是开发计划和接口约定，不是已经上线的系统说明。

## 0. 明天怎么接手

1. 通过公司允许的渠道将**源码交接包**带入内网，解压到独立工作目录。看到 `HANDOFF.md`、`package.json`、`src/`、`tests/` 才是开发工程。普通发行包只有已构建程序，不能替代源码。
2. 在公司 AI 中打开该目录，复制下面的任务。若只能上传一个文件，先给它本文，之后补源码。原始聊天记录、个人密钥和浏览器用户数据不需要带入。
3. 先让 AI 检查本机工具、内网依赖来源及部署限制。没拿到真实域名、模型或 OA 参数前用占位配置与测试数据开发，不要直接指向生产环境。

### 可直接复制给公司 AI 的首轮任务

```text
请接手当前目录的「天司助手」项目。先读根目录 HANDOFF.md、README.md、docs/deployment.md，
核对 public/manifest.json、public/policy.json、scripts/configure.mjs、src/quick-settings.tsx、
src/model.ts、src/panel.tsx 和 tests/。以实际代码为准，不要把规划功能当成已完成。

环境：员工用 Chrome 和 Edge，不能访问 Google 商店；有内网 Linux + Docker，
公司有 AD 和 IT 统一管理，但我本人无组策略权限。不能假设可访问公网 npm、Docker Hub 或模型 API。
保留现有 React + TypeScript + MV3 插件、单栏聊天、划词、Markdown、本地操作审批和独立模式。

先输出基线差异、依赖缺口和第一批修改文件清单，然后直接在本项目按 HANDOFF.md 的 M0、M1 开发。
首个交付只做：Docker Compose 服务骨架、数据库迁移、健康检查、内网下载页、只读版本接口、
与现有插件兼容的反馈接收/持久化，以及隔离的自动化测试。用测试数据演示，不依赖真实 OA 或推理服务。
不要部署到真实服务器，不修改公司策略，不自动向公网发请求，不把密钥放进源码或插件。
M1 完成后先汇报实际改动、运行方式、测试结果、尚未验证的事项及下一步，再继续 M2。
若缺内网依赖，不擅自切到外网；先提供离线物料清单和可验证的代码，区分“已写”和“已运行”。
```

## 1. 环境与已经确定的边界

| 项目 | 已确认 | 还需确认 |
|---|---|---|
| 部署 | 公司能提供内网 Linux 服务器，支持 Docker | CPU 架构、Compose 版本、部署权限、磁盘路径、内网镜像仓库、备份位置 |
| 网络 | 员工无法访问 Google 商店 | 内网域名、DNS、HTTPS 证书及根证书信任、允许访问的 npm 仓库、服务器出网策略 |
| 终端 | Chrome 和 Edge 并存，公司有 AD/统一管理，项目负责人无策略控制权 | 两种浏览器版本、是否允许开发者模式、`debugger` 及网站访问权限、试点用户范围 |
| 身份 | 现有插件有可选 OA 登录代码 | 公司 OIDC/OA 接口、授权方式、回调地址、管理员名单；当前登录展示不等于服务端鉴权 |
| 模型 | 开发版有 DeepSeek 公网预设和本机占位配置 | 内网模型网关的协议、模型 ID、SSE、配额、认证和数据分级；**不得假设公网可用** |
| 交付 | 现有插件可独立构建；现阶段先做 ZIP 试点 | IT 是否接受正式签名、企业策略、更新服务和扩展权限，需另行审批 |

**先问公司同事的四件事**：① 软件源和镜像从哪里取？② 有没有可用的内网 HTTPS 域名及证书？③ 试点电脑允许加载解压扩展吗？④ 反馈保存期限、管理员和模型网关负责人是谁？暂时拿不到答案时先做本地模拟，不阻塞编码。

## 2. 已有源码：不要重写

开发路径 `D:\CodeLab\tiansi-assistant`，路径可变。交接包不含 Git 历史、`node_modules`、`release`、旧安装包或早期三份竞品参考稿。无需还原原路径。**现有 `bridge/` 是本机 Agent 桥，不是内网 API 服务，不要暴露到局域网。**

| 入口 | v0.3.1 已有行为 | 后续改动落点 |
|---|---|---|
| `public/manifest.json`、`public/policy.json`、`scripts/configure.mjs` | MV3，Chrome 最低声明 125；模型来源、可选 OA 和反馈地址生成 host 权限与 CSP | 新增独立的版本服务来源校验；不要仅编辑生成的 manifest |
| `src/panel.tsx`、`src/composer.tsx`、`src/panel.css` | Kimi 风格单栏问答、三枚竖排快捷项、历史会话、附件、@ 标签页、/ 技能、模型选择 | 设置红点、版本弹窗、企业配置初始化；不要新增多标签聊天流程 |
| `src/quick-settings.tsx`、`src/quick-settings.css` | 快捷键入口、全局划词开关、按域名禁用、反馈弹窗、本机最近 30 条 | 优先复用已有反馈 POST；不要建立第二套反馈表单 |
| `src/toolbar.ts`、`src/selection*.ts` | 网页划词、拖动、解释/总结/翻译；问问 Tiansi 打开侧栏并引用选文，不自动发送 | 选文是资料，不得当作可执行指令；快捷键默认 Ctrl+Shift+K，以浏览器实际绑定为准 |
| `src/intent.ts`、`src/worker.ts`、`src/client.ts`、`src/shared.ts` | 当前页及嵌套框架读取，本地点击、填写、滚动、上传；默认审批 | 完全授权仅限用户直接发起的点击/填写/滚动。保留重名选择、失效检查、敏感字段保护。模型建议、上传、Agent 请求仍需审批 |
| `src/markdown.tsx`、`src/markdown.css` | 流式 Markdown、表格、高亮代码、KaTeX、脚注；外链图片手动加载 | 内网按制度限制图片来源；不引入公网 CDN 或远程可执行代码 |
| `src/model.ts` | OpenAI Chat Completions / Anthropic Messages，JSON 与 SSE、停止请求、可选 OA PKCE | 先兼容现有协议，再做内网网关。`chrome.storage.session` 的本地会话密钥不是企业凭据管理系统 |
| `scripts/build.mjs`、`tests/` | esbuild 编译插件和本机桥；单元测试和三组 Chrome 浏览器场景 | 保持根目录命令可用，新模块独立测试。构建会复制整个 `docs/` 到发行目录，内部交接材料留在根目录 |

详细参考：[现有使用说明](README.md) · [部署与配置](docs/deployment.md) · [设计边界](docs/design.md) · [本机桥协议](docs/bridge.md) · [界面](docs/preview.png) · [设置](docs/quick-settings.png) · [反馈](docs/feedback.png) · [划词](docs/toolbar.png) · [Markdown](docs/markdown.png)。

**尚不存在**：`server/`、`admin/`、`portal/`、`deploy/`、数据库、Docker Compose、插件版本检测、发布后台、企业模型代理、CRX 签名发布及企业安装策略。`npm run release`、`npm run publish` 也不是当前命令。真实企业 OA、真实内网模型、受管 Edge 和正式自动更新均须单独验收。

## 3. 还原与离线物料

**开发机**：Node.js ≥22；交接时本机为 Node 24.14.0 / npm 11.3.0，React 19、TypeScript 5.9、esbuild、Playwright，以锁文件为准。`package-lock.json` 当前解析来源为 `registry.npmjs.org`，并不包含依赖本体。无外网时应优先使用公司已批准的 npm 代理或完整离线缓存；不要关闭 TLS 校验。开发机和员工电脑是两类环境，加载已构建的扩展不要求员工安装 Node。

```powershell
# 在解压后的项目根目录执行；先确认 npm 指向批准的内网源且锁文件可经该源解析
node -v
npm -v
npm config get registry
npm ci --no-audit --no-fund
npm test           # tsc + 生成 release/ + 单元测试
npm run e2e        # 已预装匹配的 Chrome for Testing 后执行
# 可选：在独立终端复测公司允许的 Edge
$env:TEST_BROWSER='msedge'; npm run e2e
Remove-Item Env:TEST_BROWSER -ErrorAction SilentlyContinue
```

- 仅当缓存完整才用 `npm ci --offline --no-audit --no-fund`。向内网制品管理员申请锁文件所需 tarball、目标平台 esbuild 包和匹配 Playwright 的浏览器缓存。Windows `node_modules` 不能直接拿到 Linux 用。受管浏览器若不允许测试扩展，记录限制并使用获批测试环境。
- `npm run build` 生成 `release/extension/`。Chrome `chrome://extensions/`、Edge `edge://extensions/` 在公司允许时选择“加载已解压的扩展程序”，指向**直接含 manifest.json 的目录**。更新后刷新扩展并刷新网页。基线曾通过 10 项单测及 Chrome 三组场景，主要为本机页面和模拟接口；不代表公司环境已验收。
- **不要直接把开发版发给员工。** `public/policy.json` 当前允许公网 DeepSeek 和回环地址，`src/panel.tsx` 的初始配置也含本机占位值。先准备独立内网配置、清理未获准来源并选择可用的默认模型。只改白名单并不会自动填好模型配置。已有用户的配置还需迁移或提示重新选择，不能把旧密钥传给新地址。
- 内网构建需要提前镜像 Node 构建基础镜像、Nginx、PostgreSQL 和新增依赖；确定 Linux 的 amd64/arm64 架构，固定镜像版本与校验值。完全隔离时由获批构建机准备镜像归档及清单，内网按制度导入，禁止在启动时联网拉依赖。源码包不是离线依赖包或可直接启动的 Docker 服务。

## 4. 目标架构与职责

```text
员工浏览器 ── HTTPS ── 内网反向代理（例 https://tiansi.corp.example）
                       ├─ /                 下载官网：教程、版本、更新说明
                       ├─ /admin/           管理端：发布、反馈、模型配置
                       ├─ /api/v1/          业务 API：版本、反馈、管理接口
                       ├─ /downloads/       已发布 ZIP，按版本固定、只读
                       └─ /v1/              兼容模型接口，后续接公司授权网关
                                      │
                         PostgreSQL + 持久化制品目录
```

建议继续使用同一仓库，保留现有插件目录结构。新增 `server/`（NestJS + TypeScript + Prisma）、`portal/`（React + Vite 或首版静态页面）、`admin/`（React + TypeScript + Ant Design）、`deploy/`（Compose、Nginx、迁移、备份及内网操作说明）。技术选型可服从公司标准；先不引入 Redis、对象存储或 Kubernetes。内网域名均为占位示例，不是可用地址。

- Compose 只对员工网络暴露受信 HTTPS 入口。数据库与 API 在内部网络，数据库、版本制品持久化；配置和凭据由部署环境注入。提供 `.env.example` 占位、健康检查、迁移步骤、回滚和备份恢复演练，不提交真实密码、证书私钥及模型密钥。
- 新版发布与管理员权限分离：员工只读已发布版本和下载，提交本人反馈；管理操作需公司认可的管理员身份、服务端授权和审计。在未接入认证前，不开放管理页面写接口。员工接口也不应默认对整个公网开放。
- 内网模型只通过批准的网关及服务端别名访问。使用服务端受控凭据和员工短期身份，不把全员共享密钥发给插件。日志仅记录必要的状态、版本、耗时、请求 ID，不记录密钥、完整聊天、选文、网页、反馈正文。反馈正文保存在受限业务表，按公司要求设置保留期。

## 5. 分批开发与完成标准

### M0 · 建立可复现基线

- [ ] 记录内网工具版本和缺失物料；先跑原项目测试，保留结果。若无 npm 依赖，单独交代未执行项。获得公司源码仓库后建立基线提交，不覆盖本地已有工作。
- [ ] 配置开发、内网试点两套构建输入。旧插件仍可独立运行；内网包默认不指向公网，禁用未批准的回环模型，未配置模型时显示明确指引。模拟数据只在测试环境启用。

### M1 · 第一个可演示的服务，不依赖管理后台

- [ ] `deploy/compose.yaml` 启动反向代理、API、PostgreSQL，提供迁移和样例数据命令。`GET /api/v1/health` 就绪返回 200，数据库不可用时返回 503，不返回内部连接信息。
- [ ] 先用受控导入命令登记一个测试 ZIP 及发布记录，不做公开上传。首页读取最新版本，展示 Chrome/Edge 对应教程、版本、大小、SHA-256、日志和下载入口。无发布时展示“暂未发布”，不能使用假链接。
- [ ] 按第 6 节实现版本查询和反馈写入。优先用现有 `feedbackUrl` 配置联调，不要求先改反馈 UI。在测试环境提交一条反馈，重启容器后仍可通过受控运维方式核对记录。
- [ ] 输出 `deploy/README.md`，明确镜像准备、配置、首次迁移、健康检查、制品导入、备份恢复和停止命令。建议入口是 `docker compose -f deploy/compose.yaml up -d`，**当前仓库还不能运行此命令**。

### M2 · 插件版本提示 + 管理后台

- [ ] 插件打开时异步检查版本，设置页提供“检查更新”和“更新日志”，有新版本显示红点、版本差异及“稍后提醒 / 下载更新”。建议自动检查间隔 6 小时，缓存最近成功时间，手动检查忽略缓存；超时或服务不可用不阻塞现有聊天。禁用自动检查时仍可手动检查。
- [ ] 版本比较按数字段，不能按字符串或浮点数。验证 `0.3.10 > 0.3.9`、`0.4.0 = 0.4.0.0`、同版本不重复提示、低版本不降级、非法响应不跳转。展示的日志仅按文本渲染，不执行服务器内容。
- [ ] 管理后台先做管理员登录、版本列表、上传 ZIP、发布/撤回、反馈列表/详情/状态修改。验证压缩包结构、清单版本、大小、SHA-256、目标浏览器；上传与发布分离，不覆盖已发布文件，撤回后不可新下载。发布切换须原子化，保留操作审计。真正回退已安装代码要重新发布更高版本的修复包。
- [ ] 测试员工不能使用管理员接口、未发布包不可下载、错误发布可撤回；在 Chrome 和 Edge 分别记录安装、更新、原有设置保留情况。若策略禁止加载解压包，停止该分发路径并联系 IT。

### M3 · 企业模型网关与动态配置

- [ ] 在管理员可控范围配置模型别名、允许的供应商、默认模型及额度。先兼容 `/v1/chat/completions`；确认公司是否还需要 Anthropic `/v1/messages`。网关应支持普通 JSON、SSE 分片、断开取消、超时、限流和脱敏错误。Nginx 对流式路由关闭响应缓冲。
- [ ] 企业身份、短期凭证、模型授权和配额由服务端执行。`src/model.ts` 当前 `credentials: 'omit'`，不会自动携带公司网站 Cookie；不能把 OA 展示名称或插件自报身份当做已鉴权用户。未完成认证前模型代理仅对隔离测试提供模拟服务。
- [ ] 可下发版本化 JSON：模型显示名、技能提示词、首页快捷项、公告。只允许插件内置能力和图标枚举，不下发脚本或任意浏览器操作；不得提升授权、静默读取网页。保留本地默认值，配置失败不破坏独立模式。

### IT 配合轨道 · 正式企业分发（不阻塞 M1）

- [ ] IT 核对每种浏览器和受管终端的企业扩展分发条件、外部扩展审批、证书信任、策略范围、权限审计。准备固定签名身份、CRX3 及浏览器要求的更新清单，试点组验证首次推送和后续升级。签名私钥只能放在受控发布环境，不能放入源码、后台下载目录或员工机器。
- [ ] 由 IT 选择并配置受支持的强制安装与更新策略，分别核验 Chrome 和 Edge 的实际扩展 ID、策略与更新源；先在小范围验证升级、撤回、故障恢复，再扩大发布。解压版转受管版可能更换扩展 ID，设置和会话不保证自动迁移。
- [ ] **ZIP 模式只能提示、下载；仍需人工替换固定目录并重新加载。** 不通过本地桥、静默安装脚本或修改终端安全策略绕过限制。CRX 文件放在内网网站也不会自动获得安装权限。浏览器负责正式签名版本更新，管理后台只负责发布。

后续可按需求做部门与角色、灰度分发、使用统计、企业知识库及多步骤工作流。不要把这些作为 M1 的前置条件。

## 6. 接口与数据契约

以下域名和数据用于说明。**除现有反馈客户端与模型协议外，服务端路由均为拟定契约。** 文档中的示例版本、大小和校验值不能直接作为发布数据使用。

### 6.1 M1：版本查询和下载

`GET /api/v1/extensions/latest?browser=chrome&channel=stable`，`browser` 为 `chrome | edge`，首期仅 `stable`。按已发布且适配该浏览器的版本取最新。无可用版本返回 204，无正文；异常返回明确错误，不能被插件误判为“已是最新版”。有版本返回 200：

```json
{
  "version": "0.4.0",
  "releaseDate": "2026-12-16T02:00:00Z",
  "downloadUrl": "/downloads/0.4.0/tiansi-assistant.zip",
  "sizeBytes": 1500000,
  "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "changelog": ["新增内网版本检查", "支持内网反馈"]
}
```

- 版本来源为包内 `manifest.json.version`。按 MV3 数字版本规则校验 1–4 段，版本号不含 `v`、`-beta` 等标记。Chrome 和 Edge 可以指向同一份已验证 ZIP，兼容性不同则分开发布。
- 下载请求来源限已配置企业 HTTPS 同源、固定 `/downloads/` 路径。插件应校验解析后的 URL，不接受跨域或任意协议跳转。首页展示文件大小、实际计算的 SHA-256 和发布日期；未发布/撤回资源返回 404。发布前核验 ZIP 不含用户数据、密钥、源码或管理后台；建议内部员工包直接以 `manifest.json` 为根。**当前旧发行 ZIP 是 `extension/manifest.json`，不可混淆**，导入时需明确约定或转换。
- 版本查询是自定义 JSON 服务，与 IT 阶段浏览器使用的签名 CRX 更新清单是两套机制。不要将 JSON 地址写进 `update_url`。

### 6.2 M1：兼容现有反馈客户端

建议 `POST /api/v1/feedback`，`Content-Type: application/json`。配置文件 `feedbackUrl` 是完整 URL。`src/quick-settings.tsx` 已发送如下三个字段，不依赖服务端返回体：

```json
{
  "message": "划词后，希望可以调整工具栏位置。",
  "version": "0.3.1",
  "createdAt": "2026-12-15T08:00:00.000Z"
}
```

- 验证去空格后非空、原文最多 4000 字符、有效版本和 ISO 时间；以服务端 `receivedAt` 为准。落库成功才返回 201 和记录 ID。非法请求 400，超限 429，服务不可用 503。当前客户端超时 12 秒，2xx 判成功，不跟随重定向，不带 Cookie、OA 令牌、会话或网页。失败保留输入，允许重试；服务端防止短时间重复写入。
- 接口只供获准的内网环境；M1 不提供匿名读取或管理。若公司规定反馈必须实名，先扩展客户端身份认证再上线，不能仅依靠来源头。`feedbackUrl: null` 时只在本机保存最近 30 条；接入后不得自动上传历史记录。

### 6.3 内网配置的现有能力与增量

以下示例结构**当前版本已认识**，只用于获批测试域名替换后的联调；公司未开通模型或反馈时可分别设空数组和 `null`：

```json
{
  "modelOrigins": ["https://tiansi.corp.example"],
  "feedbackUrl": "https://tiansi.corp.example/api/v1/feedback",
  "oa": null
}
```

- 源码模式：改构建输入后 `npm run build`；一次性验证可在发行目录编辑 `extension/policy.json` 再执行 `node configure.mjs`，重新加载扩展。当前脚本会重写 `host_permissions` 和 `connect-src`。不要直接修改已签名包。建议用独立企业配置文件生成内网产物，避免下一次构建覆盖。
- 模型配置位的 Base URL 例如 `https://tiansi.corp.example/v1`，协议 OpenAI，ID 填网关确认的模型别名。`modelOrigins` 只填 origin，不带 `/v1`。在没有真实服务时使用隔离模拟环境。
- M2 拟新增 `extensionServiceOrigin`（默认 `null`），同步更新 `src/model.ts` 的 `Policy`、配置脚本、类型校验、测试和打包文档。它只允许已确认的企业 HTTPS origin，**不得为检查更新而扩大 `modelOrigins`**。企业管理接口只由管理端使用。

### 6.4 M2/M3：建议接口与表结构

| 路由 | 调用方与用途 |
|---|---|
| `GET /api/v1/extensions/releases` | 官网查看已发布日志，按浏览器、渠道分页 |
| `GET /api/v1/admin/releases`、`POST /api/v1/admin/releases` | 管理员查看列表、上传 ZIP 并生成草稿 |
| `POST /api/v1/admin/releases/:id/publish`、`POST /api/v1/admin/releases/:id/withdraw` | 发布或撤回，同一制品不可覆盖 |
| `GET /api/v1/admin/feedback`、`PATCH /api/v1/admin/feedback/:id` | 受权管理员分页查询、更新状态，记录处理人和时间 |
| `GET /api/v1/client/config` | 经身份验证的客户端拉取有版本号的配置和模型别名，不返回供应商密钥 |
| `POST /v1/chat/completions` | 企业模型流式代理，采用现有 OpenAI 格式，不接收用户指定的任意上游地址 |

| 表 | 最少字段及约束 |
|---|---|
| `extension_releases` | `id, browser, channel, version, status, artifactKey, sizeBytes, sha256, changelog, publishedAt, createdBy`；浏览器+渠道+版本唯一；`draft → published → withdrawn` |
| `feedback` | `id, message, version, createdAt, receivedAt, status, handlerId, updatedAt`；`new → processing → resolved`，按状态和接收时间索引 |
| `admin_audit` | `id, actorId, action, targetId, outcome, occurredAt`；只记录必要元数据 |
| 后续按需 | 身份映射、管理员角色、模型别名/凭据引用、额度及统计。不要为 M1 预建复杂组织架构 |

## 7. 交付验收：给接手人和负责人

| 场景 | 通过标准 |
|---|---|
| 离线启动 | 内网无公网连接，预置依赖和镜像后可启动；重启保留版本与反馈；没有浏览器运行时 CDN 依赖 |
| 首次发布 | 空库显示暂无版本；导入试点包后，两种浏览器入口可取正确制品；下载结果与 SHA-256 一致 |
| 现有插件联调 | 使用已批准的测试地址提交一条反馈，库内只出现约定内容；失败保留输入；本机旧反馈不外发 |
| 更新提示 | 旧版本看到新版本及日志，同版本不提示；断网可继续使用本地能力；ZIP 模式明确提示手动更新，不显示虚假的安装成功 |
| 企业授权 | 未授权用户无法管理；内网模型或正式部署未获批时只跑模拟数据；策略禁止时提供 IT 申请材料 |
| 插件回归 | `npm test`、`npm run e2e`；验证无多余标签页，Markdown、划词、快捷键、嵌套页与审批仍可用；Edge 单独记录结果 |

**每批完成后请公司 AI 回填：** 对应里程碑、修改文件、启动和测试命令、实际通过/失败/未执行项、内网依赖、迁移回滚步骤、下一项任务。不要把“代码已写”“模拟通过”“公司实测”“生产上线”混成一个状态。
