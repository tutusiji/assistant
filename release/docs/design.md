# 天司助手设计说明 · 0.3

## 1. 对标结论与证据边界

主要参考 [Kimi 产品页](https://www.kimi.ai/products/kimi-browser-extension)、[工作原理](https://www.kimi.com/help/kimi-browser-extension/kimi-browser-extension-how-it-works)、[FAQ](https://www.kimi.com/help/kimi-browser-extension/kimi-browser-extension-faq) 以及 [Chrome debugger API](https://developer.chrome.com/docs/extensions/reference/api/debugger)、[Side Panel](https://developer.chrome.com/docs/extensions/reference/api/sidePanel)。这是公开资料分析和天司的独立工程设计，并未取得 Kimi 私有源代码。智谱清言作为随页问答、文件和模型体验的次要产品参照，不推断其底层实现。

|公开信息或参考假设|工程意义|天司决策|
|---|---|---|
|Kimi WebBridge 更名，侧栏登录和已有本地 Agent 调用并存|侧栏能打开不等于本地 Agent 已连，模型可用也不等于浏览器控制可用|以对话为主入口，网页详情按需展示，Agent 移入设置。网页预览无需模型、OA 或 Bridge；外部请求必须经过打开的面板|
|官方介绍本地服务配合扩展，借助 CDP 操作真实浏览器|相较云端浏览器，现有会话可直接使用；缺点是影响真实账户，调试附加也可能与其他扩展冲突|只操作用户手动选择的当前普通页。默认审批；完全授权仅放开用户直接发起的点击、填写和滚动，不读取 Cookie、不导出令牌、不提供原始 CDP、任意脚本或网络抓包工具|
|官方提到导航、提取、点击、填表、截图、录制与技能|从页面感知到动作、验证、流程复用是分层能力，不宜一次授予全部权限|先实现可核对的单步动作和重新快照；没有承诺自动完成流程或录制回放|
|FAQ 把服务离线、连接拒绝、端口冲突、扩展冲突分开排查|服务发现、传输、页面执行应独立诊断|每实例独立随机端口、两个配对角色、超时与拒绝结果。连接状态代表 Bridge 就绪，不代表 Provider 正在运行|
|材料里的固定端口、WS 消息字段、React/Radix、AX 编号、Tab Group、重连与保活细节|公开产品描述不能证明每个实现细节，版本变化也会导致失效|不声称兼容 Kimi 的私有协议。天司的 Node 服务、短期引用和 React 面板均为自主选型|

**本地执行并不等于所有数据留在本地。** 浏览器操作本身可能触发站点请求；模型在其他服务器时会收到问题、最近对话和本轮选定资料；Agent 获批后也能看到选中框架。企业需把模型、Agent 的二次转发和日志纳入同一管理范围。

## 2. 组件与边界

```text
普通网页 / 同进程子帧 / OOPIF
          ↕ chrome.debugger (flat sessions)
MV3 worker: 按面板端口分配 BrowserSession，按 tabId 互斥
          ↕ runtime.Port  (command/id → result/error 或 expired)
React 侧栏: 本地预览、勾选、确认、会话、文件选择器
     ├── HTTPS → 模型适配器 → 内部推理网关或 DeepSeek 公网 API
     ├── chrome.identity + PKCE → OA 身份服务
     └── ws://127.0.0.1:<动态端口>/panel
              ↕ 本地 Bridge，限定工具、关联请求、超时
           /agent ↔ Node Provider ↔ 内部 QwenPaw 主进程（待集成）
```

模型对话、浏览器端口、Agent 配对是三个独立生命周期。聊天直接从扩展页发往允许的模型端点，Bridge 不经手 API Key。最近十个对话仅保存在 chrome.storage.session，关闭侧栏丢弃网页快照，端口断开时释放调试会话；MV3 worker 重启后丢弃引用，下一次操作必须重新读取。没有后台常驻控制和静默重连。

## 3. iframe 机制与元素引用

1. 面板查询本窗口活动页，worker 复核活动状态和 HTTP(S) URL。通过 `chrome.debugger.attach` 建立根连接。`tabs` 用来识别切换后的地址，不等于允许模型枚举标签。
2. 每个目标启用 Page、Runtime、Accessibility，并使用 `Target.setAutoAttach(flatten:true)` 只接收 iframe。收到子目标时对其递归注册；仅对根调用一次无法覆盖孙级 OOPIF。Chrome 125 起提供扁平子会话。`Runtime.executionContextCreated` 以 `auxData.frameId` 收集默认世界，避免把其他扩展的 isolated world 当作文档。
3. 从每个 session 的 `Page.getFrameTree` 取框架关系。**同进程 iframe** 用同一个 session 的不同 frameId 与 contextId；**跨进程 iframe** 走其独立 session。按 frameId 调用 `Accessibility.getFullAXTree`，跳过 ignored 节点，选取 StaticText 与白名单交互角色，排除输入控件子文本，不采集 AX value。文件控件按 `DOM.describeNode` 复核。不会从顶层直接访问跨域 `contentDocument`。
4. 引用如 `@a37b205e_f4_e2`，仅在当前快照内有效。worker 保存 `session + frameId + contextId + backendDOMNodeId + role + name`，不把 CDP 会话交给模型。执行前检查活动标签、当前上下文、角色与名称，再在该上下文解析 DOM 节点。元素替换、导航、frame 销毁或重新读取会使引用失效。页面是动态的，名称复核不等于业务语义验证。
5. 点击使用 DOM `click()`，填写使用原生 value setter 和 input/change，上传使用用户选定的文件与 DataTransfer。均不是系统级可信输入；站点可能拒绝合成事件，不能宣称业务成功。滚动按框架视窗执行。执行后重新读取再决定下一步，不自动重放。

**局限**：每页最多采集 40 个框架，每帧截到 12,000 字符、100 个控件。超限或加载中的框架可能缺失，错误帧可重试。画布、虚拟列表未渲染区域、受保护页、部分沙盒及自绘控件不保证可读。无障碍树不是完整 DOM 或脱敏器；正文、标签、路径可能含个人信息。跨站 iframe 也可能来自第三方，初始仅选一个可读取框架，务必核对来源。

## 4. 模型、文件和风险处理

- 消息统一为 `{role,content}`。OpenAI 使用 system 消息和 Bearer；Anthropic 使用顶层 system、`x-api-key` 与 `anthropic-version`。按真实返回 Content-Type 解码 SSE / JSON，支持分片 UTF-8、取消和 120 秒超时。排除本地操作后的最近 12 条消息加本次提问，`max_tokens` 可选 1024、2048、4096。内网兼容网关需实际验证。
- 本地指令优先匹配，模型操作建议取自回复末行 `click` / `fill` JSON，非原生 function calling。只接受已有引用；用户可预览、拒绝、确认。网页和附件作为不可信材料，提示词不是权限边界；没有自动执行链。用户仍需核对实际目标，尤其提交、删除和审批。
- 文本附件：单文件 UTF-8，128 KiB 上限，正文与网页合计最多 80,000 个 JS 字符，不会由文件名自动读取本地路径。网页上传：单个手选文件 ≤2 MiB，可为二进制，只交给原生 file 控件，不作为模型附件解析。PDF、Word、Excel、OCR、图片理解未实现。
- 原始附件和网页只拼入本轮请求，不直接放进后续历史；回答或用户文字可能再次包含原文。API Key 仅在浏览器 session 中保存，不是操作系统密钥库。策略文件随扩展发布，不是防篡改管理策略。上线前必须接入组织网关、权限审查与签名分发。

## 5. 试点验收与后续

|检查|达标条件|
|---|---|
|`npm test`|类型与构建通过；验证两个协议的 SSE/JSON、端点及错误体隔离|
|`npm run e2e`|加载真实扩展 worker 与面板页，主框架→同进程→跨站→再跨站，检验四帧、两 OOPIF；深层点击、选择性分享、拒绝、填写、文件选择、释放、白名单和模拟模型附件对话|
|人工验收|企业浏览器确认工具栏唤起、面板关闭释放、切页与 SPA 后拒绝旧引用、双模型实测、OA 撤销、QwenPaw 断线、敏感站点限制|

下一阶段优先把 Provider 绑定至真实客户端，并在受管环境确认 OA 授权、按站点/数据等级限制工具、敏感操作二次审批和最小审计（时间、主体、站点代号、工具、决策、耗时、结果码，不含正文、参数和密钥）。随后考虑跨标签任务组、导航、截图脱敏、文档沙箱解析、录制与可审查的 Skill。上述企业控制与扩展功能均不是当前版本已经验收的能力。
