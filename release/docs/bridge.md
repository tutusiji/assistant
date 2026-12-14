# 本地 Agent 与 QwenPaw 对接

## 运行方式

这是天司自定义的本机协议，不是兼容 Kimi 的安装脚本，也不是已安装进 QwenPaw 的插件。内网环境不需要远程下载脚本。Node.js 22+ 在发行目录执行 `node bridge.mjs`，或在源码根目录构建后 `npm run bridge`。默认只监听 `127.0.0.1` 随机空闲端口，可通过环境变量 `TIANSI_PORT` 指定。Ctrl+C 停止，重启生成新的随机配对码。

启动后 stdout 首行 JSON 含 `address` 和 `secret`。**这是敏感启动信息**，应由受信任的客户端直接通过管道读取，不要贴给模型、写入日志或聊天。手动测试时仅在本机侧栏「设置 → 本地 Agent 远程控制 → 连接地址」输入两项并连接。面板「已连接」仅表示本地服务配对成功。复制指令中的路径是当前工程默认位置，离线包移动后需改成实际路径。

## 推荐集成到企业客户端

在 QwenPaw 的受信主进程或独立 Node sidecar 启动 `bridge.mjs`，不要把 Node 权限暴露给网页或渲染进程。用进程管道读取首行 JSON，内部受信 UI 展示配对信息。将下列接口包装为客户端实际的 Browser Provider 工具；不要把 `secret` 放入模型工具参数。内嵌 Electron 的 Node 版本或环境不支持原生 WebSocket 时使用独立 Node 22+。

```js
import { connectBrowser } from './provider.mjs';

// pairInfo 由本机子进程 stdout 首行解析而来，非模型输入。
export async function withBrowser(pairInfo, register) {
  const browser = await connectBrowser(pairInfo);
  register('browser_snapshot', () => browser.call('snapshot'));
  register('browser_click', ({ref}) => browser.call('click', {ref}));
  register('browser_fill', ({ref, value}) => browser.call('fill', {ref, value}));
  register('browser_scroll', ({ref, value}) => browser.call('scroll', {ref, value}));
  return () => browser.close();
}
```

示例 `register` 为适配占位符，不是对你们内部 SDK 的假设。请在真实客户端提供生命周期、工具注册签名、取消与身份策略后进行集成；退出时关闭 Provider 并停止自有子进程。连接能力与 CDP 不交给远端服务，外发策略仍需由 QwenPaw 自身强制实施。

## 协议与状态机

- `/panel` 只接受 Chrome 扩展来源；`/agent` 只接受无浏览器 Origin 的本地客户端。每角色最多一个连接，5 秒内首帧 `{type:"pair",secret}`，成功返回 `{type:"ready"}`。随机共享码在进程期内有效，不是设备认证，若泄露请立即重启。本机进程不完全可信时建议升级为企业签名 Native Messaging 或受 ACL 限制的本地 IPC。
- Provider 发 `{type:"call",id,tool,ref?,value?}`，Bridge 关联独立请求号并转发 `{type:"request",id,tool,ref?,value?}`。面板返回 `{type:"result",id,data?}` 或 `{type:"result",id,error?}`；Bridge 校验请求号并映射回 Provider 的原始 id。单次最多 512 KiB，值 ≤4,000 字符，单在途请求，90 秒超时。超时或断开不能证明页面动作未执行，禁止自动重试写操作。
- `snapshot` 返回用户勾选并批准的 Frame 数组，每项有 `id,url,parent?,remote,text,elements[]`；控件有 `ref,role,name,file?`。若尚未读取，用户先在网页详情中读取并核对再分享。`click` / `fill` 使用元素 ref，`scroll` 使用框架 id 和 `up` / `down`。动作获批并执行后返回 `{executed:true}`，应重新读取核验。拒绝返回 `denied`，其他可能有 `timeout`、`busy`、`panel_disconnected`、`invalid_tool`、`invalid_ref`、`invalid_value`、`stale_ref`、`action_failed`。
- 仅接受上述四个远程工具，不接受原始脚本、调试命令、网页上传或本地文件路径。截图、网络监听、多标签接管、后台无人值守、自动发现和断线自动恢复不在本版范围内。

## 验证

`tests/browser.mjs` 是可执行的端到端集成样例：自动启动临时本地 Bridge，真实 Node Provider 配对，先拒绝一次快照，再仅批准选中的两个框架，之后确认在深层框架内填写。无需真实企业数据。此测试不代表内部 QwenPaw 已联调。
