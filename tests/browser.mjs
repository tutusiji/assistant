import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { connectBrowser } from '../release/provider.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';
const server = createServer((req, res) => {
  const pages = {
    '/': `主页面正文<iframe src="/same"></iframe>`,
    '/same': `同站正文<iframe src="http://localhost:${server.address().port}/child"></iframe>`,
    '/child': `跨站正文<iframe src="http://127.0.0.1:${server.address().port}/deep"></iframe>`,
    '/deep': `深层正文<button onclick="this.textContent='点击完成'">查看详情</button><input aria-label="项目名称"><input type="file" aria-label="选择附件"><input type="password" value="do-not-share">`,
  };
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end(pages[req.url] || '');
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const dir = path.resolve('release/extension');
const ctx = await chromium.launchPersistentContext('', {
  channel: process.env.TEST_BROWSER || 'chromium',
  headless: true,
  viewport: { width: 394, height: 790 },
  args: [
    `--disable-extensions-except=${dir}`,
    `--load-extension=${dir}`,
    '--site-per-process',
    '--disable-background-networking',
  ],
  ignoreDefaultArgs: ['--disable-extensions'],
});
let bridge, agent;
const page = ctx.pages()[0];
const panel = await ctx.newPage();
panel.setDefaultTimeout(5500);
panel.on('pageerror', (e) => console.log('panel error', e));
try {
  const sw =
    ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker', { timeout: 7000 }));
  console.log(
    process.env.TEST_BROWSER || 'Chrome for Testing',
    await sw.evaluate(() => chrome.runtime.getManifest().name),
  );
  await panel.goto(sw.url().replace('worker.js', 'panel.html'));
  await panel.getByText('推荐工具').waitFor();
  const starters = await panel.locator('.starters button').evaluateAll((buttons) =>
    buttons.map((b) => {
      const r = b.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left };
    }),
  );
  assert.equal(starters.length, 5);
  assert(
    starters.every((r, i) => r.top === starters[0].top && (!i || r.left > starters[i - 1].left)),
  );
  if (!process.env.TEST_BROWSER) await panel.screenshot({ path: 'docs/preview.png' });
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.bringToFront();
  const deep = page.frames().find((f) => f.url().endsWith('/deep'));
  assert(deep);
  const btn = (name) => panel.getByRole('button', { name, exact: true });
  const refresh = async () => {
    await panel.getByRole('button', { name: /^(重新读取|读取网页)$/ }).click();
    await panel.getByText(/深层正文/).waitFor();
  };
  const input = panel.getByLabel('消息');
  const say = async (text) => {
    await input.fill(text);
    await btn('发送').click();
  };
  const preview = async () => {
    await btn('选择标签页').click();
    await btn('预览网页与框架').click();
    await panel.getByText(/深层正文/).waitFor();
  };
  assert.equal(await panel.locator('nav').count(), 0);
  await say('请帮我点击查看详情');
  await panel.getByRole('dialog').waitFor();
  assert.equal(await deep.getByRole('button', { name: '查看详情' }).textContent(), '查看详情');
  await btn('确认执行').click();
  await deep.getByText('点击完成').waitFor({ timeout: 4000 });
  await panel.getByText(/已执行点击/).waitFor();
  await btn('新对话').click();
  await btn('最近会话').click();
  if (!process.env.TEST_BROWSER) await panel.screenshot({ path: 'docs/history.png' });
  await btn('请帮我点击查看详情').click();
  await panel.getByText(/已执行点击/).waitFor();
  await say('在项目名称中填写「对话填写」');
  await btn('确认执行').click();
  await panel.getByText(/已执行填写/).waitFor();
  assert.equal(await deep.getByLabel('项目名称').inputValue(), '对话填写');
  console.log('single chat, history, local click and fill OK');
  await btn('新对话').click();
  await btn('操作权限').click();
  await panel.getByRole('button', { name: /完全授权/ }).click();
  await btn('操作权限').click();
  await panel.locator('.access .chosen').getByText('完全授权').waitFor();
  if (!process.env.TEST_BROWSER) await panel.screenshot({ path: 'docs/permissions.png' });
  await panel.keyboard.press('Escape');
  await say('点击点击完成');
  await panel.getByText(/已执行点击/).waitFor();
  await say('在项目名称中填写「无需审批」');
  await panel.getByText(/已执行填写/).waitFor();
  assert.equal(await deep.getByLabel('项目名称').inputValue(), '无需审批');
  await say('向下滚动');
  await panel.getByText(/已执行滚动/).waitFor();
  assert.equal(await panel.getByRole('dialog').count(), 0);
  console.log('full mode click, fill and scroll OK');
  await preview();
  assert.equal(await panel.locator('.card').count(), 4);
  assert.equal(await panel.getByText('跨进程').count(), 2);
  const card = panel.locator('.card').filter({ hasText: '深层正文' });
  console.log('same-process and two nested out-of-process frames OK');
  await refresh();
  bridge = spawn(process.execPath, ['release/bridge.mjs'], {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const info = JSON.parse((await once(bridge.stdout, 'data'))[0].toString());
  agent = await connectBrowser(info);
  await btn('返回').click();
  await btn('设置').click();
  if (!process.env.TEST_BROWSER) await panel.screenshot({ path: 'docs/settings.png' });
  await btn('连接地址').click();
  await panel.getByLabel('连接地址').fill(info.address);
  await panel.getByLabel('配对码').fill(info.secret);
  await btn('连接').click();
  await panel.getByText('已连接', { exact: true }).waitFor();
  const denied = assert.rejects(agent.call('snapshot'), /denied/);
  await btn('拒绝').click();
  await denied;
  await btn('返回').click();
  await btn('关闭设置').click();
  await btn('网页详情').click();
  await card.getByRole('checkbox').check();
  const share = agent.call('snapshot');
  await btn('分享选中内容').click();
  const frames = await share;
  assert.equal(frames.length, 2);
  assert(!JSON.stringify(frames).includes('do-not-share'));
  const ref = frames[1].elements.find((e) => e.name === '项目名称').ref;
  const fill = agent.call('fill', { ref, value: '天司测试' });
  await btn('核对操作').click();
  await btn('确认执行').click();
  await fill;
  assert.equal(await deep.getByLabel('项目名称').inputValue(), '天司测试');
  console.log('pair, deny, selective share, fill OK');
  await refresh();
  await card.locator('summary').click();
  const chooser = panel.waitForEvent('filechooser');
  await card
    .locator('.control')
    .filter({ hasText: '选择附件' })
    .getByTitle('向文件控件上传')
    .click();
  await (
    await chooser
  ).setFiles({ name: 'sample.txt', mimeType: 'text/plain', buffer: Buffer.from('test') });
  await btn('确认执行').click();
  await panel.getByText(/操作已执行/).waitFor();
  assert.equal(await deep.getByLabel('选择附件').evaluate((e) => e.files[0].name), 'sample.txt');
  console.log('file selection OK');
  await btn('释放').click();
  await panel.getByText('先在本地预览').waitFor();
  await btn('返回').click();
  await btn('设置').click();
  await panel.getByRole('button', { name: /模型配置/ }).click();
  await panel.getByLabel('Base URL').fill('https://not-approved.invalid/v1');
  await btn('保存').click();
  await panel.getByText(/白名单/).waitFor();
  console.log('release & origin policy OK');
  let posted;
  const flow =
    'flowchart LR\n  A[提交申请] --> B{审核通过?}\n  B -->|是| C[完成]\n  B -->|否| D[退回]';
  const rich = [
    '## 页面总结',
    '',
    '**页面性质**：这是一个个人技术博客，主要记录前端开发和工程实践。',
    '',
    '### 技术主题',
    '- **前端**：Vue、React、TypeScript',
    '- **工程化**：Vite、Git、自动化测试',
    '',
    '| 编号 | 文章标题 | 主题 |',
    '| ---: | :--- | :--- |',
    '| 61 | 从零搭建组件库 | Vue |',
    '| 60 | 提升构建速度 | Vite |',
    '',
    '> 最近两篇文章都提供了示例代码。',
    '',
    '```js',
    'const posts = [61, 60];',
    '```',
    '',
    '```mermaid',
    flow,
    '```',
    '',
    '```Mermaid',
    'sequenceDiagram',
    '  客户->>服务端: 提交申请',
    '  服务端-->>客户: 返回结果',
    '```',
    '',
    '```mermaid',
    'flowchart TD\nA --> [',
    '```',
  ].join('\n');
  const extra = [
    '## 细节',
    '',
    '行内公式 $E=mc^2$，`inline`，*斜体*，~~旧版~~。[^1]',
    '',
    '$$',
    '\\frac{a}{b} + \\sqrt{x}',
    '$$',
    '',
    '1. 计划',
    '   - [x] 已完成',
    '   - [ ] 待办',
    '',
    '|列一|列二|列三|列四|列五|列六|',
    '|---|---|---|---|---|---|',
    '|甲|乙|丙|丁|戊|己|',
    '',
    '```python',
    'print("' + 'hello'.repeat(20) + '")',
    '```',
    '',
    '[文档](https://example.org) [无效链接](javascript:void) ![图例](https://example.org/a.png)',
    '',
    '<script>bad()</script>',
    '',
    '[^1]: 来源',
  ].join('\n');
  let imageRequests = 0;
  await ctx.route('https://example.org/**', (route) => {
    imageRequests++;
    return route.abort();
  });
  await ctx.route('http://127.0.0.1:11434/v1/chat/completions', (route) => {
    posted = route.request().postDataJSON();
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        choices: [
          {
            message: {
              content: posted.messages.at(-1).content.startsWith('格式测试')
                ? extra
                : '测试回复成功',
            },
          },
        ],
      }),
    });
  });
  await btn('返回').click();
  await btn('关闭设置').click();
  await btn('操作权限').click();
  await panel.getByRole('button', { name: /需要审批/ }).click();
  if ((await btn('选择模型').innerText()).includes('Flash')) {
    let hits = 0;
    let lastPrompt = '';
    await ctx.route('https://api.deepseek.com/**', (route) => {
      const req = route.request();
      assert.equal(req.url(), 'https://api.deepseek.com/chat/completions');
      assert.equal(req.headers().authorization, 'Bearer mock-deepseek-key');
      assert.equal(req.postDataJSON().model, 'deepseek-flash');
      lastPrompt = req.postDataJSON().messages.at(-1).content;
      hits++;
      return route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body:
          (hits === 4
            ? [rich.slice(0, 13), rich.slice(13, -50), rich.slice(-50)]
            : ['流式对话成功']
          )
            .map(
              (content) =>
                'data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\n',
            )
            .join('') + 'data: [DONE]\n\n',
      });
    });
    await panel.getByLabel('消息').fill('你好');
    await btn('发送').click();
    await panel.getByLabel('API Key').fill('mock-deepseek-key');
    await btn('测试连接').click();
    await panel.getByText(/测试成功/).waitFor();
    await btn('保存').click();
    assert(
      !JSON.stringify(await panel.evaluate(() => chrome.storage.local.get(null))).includes(
        'mock-deepseek-key',
      ),
    );
    await btn('发送').click();
    await panel.getByText(/流式对话成功/).waitFor();
    assert.equal(hits, 2);
    await btn('新对话').click();
    const dialogs = [];
    const trackDialog = async (dialog) => {
      dialogs.push(dialog.type());
      await dialog.dismiss();
    };
    panel.on('dialog', trackDialog);
    await btn('总结当前页面').click();
    await panel.getByText(/流式对话成功/).waitFor();
    panel.off('dialog', trackDialog);
    assert.deepEqual(dialogs, []);
    assert.equal(hits, 3);
    assert(lastPrompt.includes('主页面正文'));
    assert(!lastPrompt.includes('深层正文'));
    console.log('Five icon starters and direct page summary without confirmation OK');
    await btn('新对话').click();
    await btn('总结当前页面').click();
    const md = panel.locator('.markdown');
    await md.locator('pre .hljs-keyword').waitFor();
    assert.equal(await md.locator('h2').innerText(), '页面总结');
    assert.equal(await md.locator('li strong').count(), 2);
    assert.equal(await md.locator('tbody tr').count(), 2);
    assert.equal(await md.locator('blockquote').count(), 1);
    await panel.locator('.conversation').evaluate((el) => (el.scrollTop = 0));
    if (!process.env.TEST_BROWSER) await panel.screenshot({ path: 'docs/markdown.png' });
    await panel.evaluate(() =>
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async (text) => (window.copied = text) },
      }),
    );
    const blocks = md.locator('.md-code');
    await blocks.first().getByText('复制代码').click();
    await btn('已复制').waitFor();
    assert.equal(await panel.evaluate(() => window.copied), 'const posts = [61, 60];');
    const diagrams = md.getByAltText('Mermaid 图表');
    await diagrams.nth(1).waitFor();
    await diagrams.evaluateAll((imgs) => Promise.all(imgs.map((img) => img.decode())));
    await blocks
      .last()
      .getByText(/无法绘制图表/)
      .waitFor();
    assert.equal(await blocks.last().locator('pre').innerText(), 'flowchart TD\nA --> [\n');
    await panel.setViewportSize({ width: 320, height: 650 });
    const chart = blocks.nth(1);
    await chart.scrollIntoViewIfNeeded();
    await chart.getByText('复制代码').click();
    assert.equal(await panel.evaluate(() => window.copied), flow);
    await chart.getByText('源码').click();
    assert.equal(await chart.locator('pre').innerText(), flow + '\n');
    await chart.getByText('图表').click();
    await chart.getByTitle('放大图表').click();
    assert(await chart.locator('.md-diagram').evaluate((e) => e.scrollWidth > e.clientWidth));
    assert(await panel.locator('.conversation').evaluate((e) => e.scrollWidth <= e.clientWidth));
    await chart.getByTitle('适应宽度').click();
    await panel.setViewportSize({ width: 394, height: 790 });
    await btn('新对话').click();
    await btn('最近会话').click();
    await panel.locator('.recent button').first().click();
    await md.locator('pre .hljs-keyword').waitFor();
    await diagrams.nth(1).waitFor();
    console.log('Markdown streaming, Mermaid images, fallback, zoom, copy and history OK');
    await btn('选择模型').click();
    await panel.getByRole('button', { name: /qwen3.8/ }).click();
    console.log('DeepSeek preset, session-only key, connection & streaming OK (mock)');
  }
  const local = panel.waitForEvent('filechooser');
  await btn('添加文件').click();
  await (
    await local
  ).setFiles({ name: 'doc.md', mimeType: 'text/markdown', buffer: Buffer.from('文档测试内容') });
  await panel.getByText('doc.md').waitFor();
  await panel.getByLabel('消息').fill('总结文档');
  await btn('发送').click();
  await panel.getByText('测试回复成功', { exact: false }).waitFor();
  assert(posted.messages.at(-1).content.includes('文档测试内容'));
  assert(!JSON.stringify(posted).includes('主页面正文'));
  console.log('mock chat with user-selected file OK');
  await say('点击点击完成');
  await btn('取消').click();
  await panel.getByText('已取消操作。').waitFor();
  await say('在项目名称中填写「仅在本地」');
  await btn('确认执行').click();
  await panel.getByText(/已执行填写/).waitFor();
  await say('你好');
  await panel.locator('article.assistant').last().getByText('天司助手').waitFor();
  await panel
    .getByText(/测试回复成功/)
    .nth(1)
    .waitFor();
  assert(!JSON.stringify(posted).includes('仅在本地'));
  assert(!JSON.stringify(posted).includes('主页面正文'));
  await say('总结当前页');
  await panel
    .getByText(/测试回复成功/)
    .nth(2)
    .waitFor();
  assert(posted.messages.at(-1).content.includes('主页面正文'));
  assert(!JSON.stringify(posted).includes('深层正文'));
  await input.fill('@');
  await panel.locator('.pop .hostname').first().waitFor();
  await input.press('Enter');
  await panel.locator('.chips').waitFor();
  await say('请列出重点');
  await panel
    .getByText(/测试回复成功/)
    .nth(3)
    .waitFor();
  assert(posted.messages.at(-1).content.includes('主页面正文'));
  await input.fill('/翻译');
  await input.press('Enter');
  await panel
    .getByText(/测试回复成功/)
    .nth(4)
    .waitFor();
  assert(posted.messages.at(-1).content.includes('翻译成中文'));
  await say('总结当前页面和嵌套 iframe');
  await panel
    .getByText(/测试回复成功/)
    .nth(5)
    .waitFor();
  assert(posted.messages.at(-1).content.includes('深层正文'));
  await btn('新对话').click();
  await say('格式测试 **原文**');
  const md = panel.locator('.markdown').first();
  await md.locator('.katex-display').waitFor();
  assert.equal(await md.locator('.katex').count(), 2);
  assert.equal(await md.locator('ol ul input:checked').count(), 1);
  assert.equal(await md.locator('del,em,p > code').count(), 3);
  assert.equal(await panel.locator('article.user strong').count(), 0);
  assert.equal(await md.locator('script,img,a[href^="javascript:"]').count(), 0);
  assert.equal(
    await md.getByText('文档', { exact: true }).getAttribute('rel'),
    'noopener noreferrer',
  );
  await say('格式测试二');
  await panel.locator('.markdown').nth(1).locator('sup a').waitFor();
  assert.equal(posted.messages.at(-2).content, extra);
  const ids = await panel.locator('.markdown [id]').evaluateAll((els) => els.map((e) => e.id));
  assert.equal(new Set(ids).size, ids.length);
  await md.locator('sup a').click();
  await md.locator('.footnotes li:target').waitFor();
  await panel.setViewportSize({ width: 320, height: 650 });
  assert(await panel.locator('.conversation').evaluate((e) => e.scrollWidth <= e.clientWidth));
  for (const sel of ['.md-table', 'pre'])
    assert(await md.locator(sel).evaluate((e) => e.scrollWidth > e.clientWidth));
  assert.equal(imageRequests, 0);
  await md.getByRole('button', { name: /加载图片/ }).click();
  await md.getByRole('button', { name: /重试/ }).waitFor();
  assert.equal(imageRequests, 1);
  await panel.setViewportSize({ width: 394, height: 790 });
  console.log('Markdown math, lists, scoped footnotes, image consent, links and narrow layout OK');
  await btn('新对话').click();
  await btn('选择模型').click();
  if (!process.env.TEST_BROWSER) await panel.screenshot({ path: 'docs/models.png' });
  await panel.setViewportSize({ width: 320, height: 650 });
  await panel.keyboard.press('Escape');
  await btn('技能与命令').click();
  assert(await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  console.log(
    'cancel, ordinary chat isolation, page routing, @, /, iframe context, narrow layout OK',
  );
} catch (e) {
  console.log((await panel.locator('body').innerText()).slice(0, 1000));
  throw e;
} finally {
  agent?.close();
  bridge?.kill();
  await ctx.close();
  server.close();
}
