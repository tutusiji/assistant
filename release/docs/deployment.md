# Windows 内网部署与联调手册

## 1. 离线分发

开发机 Node.js 22.12+，本项目使用 npm lockfile、TypeScript、React 与 esbuild。联网构建机或内部制品库装好依赖后执行 `npm run build`。只分发 `release` 的内容，不带 `node_modules`、浏览器测试环境、原始参考稿或真实密钥。浏览器使用本地打包的脚本和样式，不需要公共 CDN。Chrome/Edge 建议采用企业当前稳定版，最低 Chrome 125。只用扩展的终端不需要 Node；配置生成和可选桥接服务需要 Node 22+。

**划词权限**：`content_scripts` 在获准访问的 HTTP(S) 网页及其框架中运行，用于显示选文工具条。企业部署可按站点缩小 `matches` 范围。模型网络白名单与此权限独立；外链图片须用户点击才会向图片站点请求。

**反馈接收**：默认 `"feedbackUrl": null`，不联网提交，仅保存本机最近 30 条反馈。若已有接收服务，可在 policy.json 顶层填写 `"feedbackUrl": "https://support.corp.example/feedback"`，按下文重新生成权限。使用独立的 HTTPS 地址，不支持查询串、片段、凭据或重定向。接收端应接受 JSON POST，字段为 `message`（最多 4000 字符）、`version` 和 `createdAt`（ISO 8601）。返回 2xx 表示接收成功，其余状态允许重试。请求不附带 Cookie、聊天记录或 API Key；配置后不会自动上传已有本地记录。

**管理员离线改配置**：在解压目录编辑 `extension/policy.json`，保存为 UTF-8 无 BOM，然后在该目录执行 `node configure.mjs`。脚本只依赖 Node 内置模块，重写同目录 `extension/manifest.json` 中的 host 权限和 connect-src。确认文件后加载扩展或点击扩展管理页「刷新」。维护源代码时改 `public/policy.json` 后执行 `npm run build`，不要把仅改过的发行目录覆盖回源码。例子均为占位地址：

```json
{
  "modelOrigins": ["https://llm.corp.example", "https://glm.corp.example:8443"],
  "oa": {
    "clientId": "tiansi-browser-public",
    "authorize": "https://sso.corp.example/oauth2/authorize",
    "token": "https://sso.corp.example/oauth2/token",
    "userinfo": "https://sso.corp.example/oauth2/userinfo",
    "scope": "openid profile"
  }
}
```

- 不使用 OA 时设 `"oa": null`。白名单是完整 origin（协议、主机、非默认端口），不能包含路径、末尾 `/`、通配符、用户名或密钥；0.4.0 版允许指定回环端口和 DeepSeek 官方公网 API，纯内网分发请使用上例中的内部域名替换整个列表并重新生成权限。内部网络并不自动可信，管理员必须核实 DNS、证书和路由。生产版移除不使用的回环端口。仅 localhost/127.0.0.1 可用 HTTP；仅有明文 HTTP 的内网服务应由企业 HTTPS 网关代理。
- 不要把客户秘钥写入扩展。Chrome host 权限不能限定端口，因此还使用 connect-src 和应用层精确 origin 复核。网络白名单不限制被调试网页自身发出的请求，也不等于企业终端防泄漏策略。
- 普通用户在设置里选择协议、Base URL、模型名和 API Key。`https://llm.corp.example` 自动补 `/v1/chat/completions` 或 `/v1/messages`；如果填写 `https://llm.corp.example/team/v1`，只追加 `/chat/completions` 或 `/messages`。也可填相应完整端点。不会自动猜测协议或在两个服务之间转发。请求禁止重定向，不带站点 Cookie。修改地址或协议后需重新输入 Key。
- 模型接口测试发送固定的「只回复 OK」而非业务内容。先验证返回格式，再用脱敏附件。检查 `401/403` 权限、`404` 路径、模型 ID、流式代理缓冲、企业 CA 与已允许的源。当前不支持 OpenAI Responses、云厂商签名、自动模型发现或专用推理字段。

## 2. OA 身份联调

1. 使用企业身份网关的公共客户端，允许授权码模式、PKCE S256 和 UserInfo。仅有 SAML 或 CAS 的系统应在内网网关转换，不要抓取会话 Cookie。
2. 在目标安装中查看「设置 → 模型配置」底部回调，精确注册 `https://<扩展ID>.chromiumapp.org/oa`。开发者模式的路径和安装方式可能改变 ID；规模发布需固定签名与 ID。回调由浏览器 identity API 拦截，需在真实隔离网络验证浏览器策略、重定向和内部证书。
3. 配置上例三个 HTTPS 端点，点击 OA 登录。扩展随机生成 state 和 verifier，检查回调地址与 state，在 token 端点交换短时 access token，再调用 UserInfo 读取 `sub` 与 `name`。不使用或校验 ID Token，不将此展示流程当作完整 OIDC 会话或访问授权。令牌不会写入存储；清除身份只清除面板名称，不会退出浏览器 OA 会话。
4. 正式上线前须由网关验证身份、令牌受众和权限，签发短时模型授权，按站点和数据等级执行策略。目前 OA 不是强制门禁，也不代替模型 API Key。禁止通过面板向模型发送凭据。

## 3. 发布、验收、回滚

- MVP 采用开发者模式。生产版本应由企业签名、受管分发和版本控制，审查 `debugger`、`tabs`、`identity`、`sidePanel`、`storage` 与生成的 host 权限。未受管的用户可自行修改扩展文件，配置不是强制安全边界。记录版本、配置和 SHA-256；保留上一版及对应签名。配置发生变化后重新校验包。
- 确认离线状态无扩展主动公网请求；用测试站点验证同进程、多层跨站、页面刷新、控件重绘、调试器被其他工具占用、拒绝配对和断开。`chrome://`、扩展管理页及部分受保护地址不可操作。调试失败先释放会话，关闭相冲突的调试工具后再读；不修改浏览器安全策略。
- 发生异常时停止本地 Bridge、释放调试会话、禁用扩展，必要时由管理员撤销网关令牌。回滚至已批准包并刷新扩展，重新核对模型和 OA 回调。日志不得包含配对码、API Key、页面原文或文件内容。
