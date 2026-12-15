import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
let visits = 0;
let hold;
const server = createServer(async (req, res) => {
  if (req.url.startsWith('/?private=')) {
    visits++;
    if (hold) await hold.promise;
  }
  if (req.url === '/site.css') {
    res.setHeader('Content-Type', 'text/css');
    res.end('body{color:#222}');
    return;
  }
  res.setHeader('Content-Type', 'text/html;charset=utf-8');
  res.end(
    `<!doctype html><link rel="stylesheet" href="/site.css"><h1>你好世界</h1><p>你好世界</p><button onclick="this.dataset.clicked='yes'">开始</button><div id="english">Hello there</div><textarea>隐私输入</textarea><input value="隐私输入"><div contenteditable>隐私编辑</div><code>隐私代码</code><p hidden>隐私隐藏</p><div translate="no">隐私保留</div>`,
  );
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const dir = path.resolve('release/extension');
const ctx = await chromium.launchPersistentContext('', {
  headless: true,
  channel: process.env.TEST_BROWSER || 'chromium',
  viewport: { width: 380, height: 760 },
  args: [
    `--disable-extensions-except=${dir}`,
    `--load-extension=${dir}`,
    '--disable-background-networking',
  ],
  ignoreDefaultArgs: ['--disable-extensions'],
});
ctx.setDefaultTimeout(6500);
const panel = await ctx.newPage();
const page = ctx.pages()[0];
const btn = (name) => panel.getByRole('button', { name, exact: true });
const go = async (name) => {
  await btn('网页翻译').click();
  await btn(name).click();
};
const errors = [];
panel.on('pageerror', (e) => errors.push(e.message));
page.on('pageerror', (e) => errors.push(e.message));
try {
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  await sw.evaluate(() => chrome.storage.local.set({ index: 0 }));
  await panel.goto(sw.url().replace('worker.js', 'panel.html'));
  await page.goto(`http://127.0.0.1:${server.address().port}/?private=not-in-report`);
  await page.bringToFront();
  await btn('网站评估').waitFor();
  if (!process.env.TEST_BROWSER) await panel.screenshot({ path: 'docs/preview.png' });
  await btn('网页翻译').click();
  const popup = await panel.locator('.language-list').boundingBox(),
    trigger = await btn('网页翻译').boundingBox();
  assert(popup.y + popup.height <= trigger.y);
  if (!process.env.TEST_BROWSER) await panel.screenshot({ path: 'docs/translation.png' });
  await panel.keyboard.press('Escape');
  await panel.locator('.language-list').waitFor({ state: 'hidden' });
  for (const width of [320, 280, 394]) {
    await panel.setViewportSize({ width, height: 690 });
    assert(await panel.locator('.conversation').evaluate((e) => e.scrollWidth <= e.clientWidth));
  }
  await btn('帮我做一个问卷').click();
  assert.match(await panel.getByLabel('消息').inputValue(), /问卷/);
  await panel.getByLabel('消息').fill('');
  let gate = Promise.withResolvers();
  let mode = 'ok';
  const calls = [];
  await ctx.route('http://127.0.0.1:11434/v1/chat/completions', async (route) => {
    const body = route.request().postDataJSON();
    calls.push(body);
    if (mode === 'chat')
      return route.fulfill({ json: { choices: [{ message: { content: '继续对话成功' } }] } });
    const list = JSON.parse(body.messages.at(-1).content);
    const text =
      mode === 'bad'
        ? '[]'
        : JSON.stringify(
            list.map(
              (v) =>
                ({ 你好世界: 'Hello world', 开始: 'Start', 'Hello there': '你好啊' })[v] || 'test',
            ),
          );
    if (mode === 'slow' || (mode === 'switch' && list.length < 24)) await gate.promise;
    else await new Promise((r) => setTimeout(r, 320));
    await route.fulfill({ json: { choices: [{ message: { content: text } }] } }).catch(() => {});
  });
  await go('中文转英文');
  await panel.locator('.tool-progress .spinning').waitFor();
  await page.getByText('Start', { exact: true }).waitFor();
  assert.equal(await page.getByText('Hello world').count(), 2);
  assert.deepEqual(JSON.parse(calls[0].messages.at(-1).content), ['你好世界', '开始']);
  await page.locator('button').click();
  assert.equal(await page.locator('button').getAttribute('data-clicked'), 'yes');
  await go('恢复原文');
  await page.getByText('开始').waitFor();
  await go('英文转中文');
  await page.getByText('你好啊').waitFor();
  await go('恢复原文');
  await page.getByText('Hello there').waitFor();
  console.log('Translation both ways, exclusions, dedup, event bindings, restore and menu OK');
  mode = 'bad';
  await go('中文转英文');
  await panel.getByText(/译文格式不完整/).waitFor();
  assert.equal(await page.locator('h1').innerText(), '你好世界');
  mode = 'slow';
  await go('中文转英文');
  await panel.getByText(/正在翻译/).waitFor();
  await btn('停止').click();
  gate.resolve();
  await panel.getByText(/翻译已停止/).waitFor();
  gate = Promise.withResolvers();
  await go('中文转英文');
  await panel.getByText(/正在翻译/).waitFor();
  await page.locator('h1').evaluate((e) => (e.firstChild.data = '新标题'));
  gate.resolve();
  await page.getByText('Start').waitFor();
  assert.equal(await page.locator('h1').innerText(), '新标题');
  await go('恢复原文');
  await page.getByText('开始').waitFor();
  console.log('Malformed response, cancellation and stale DOM protection OK');
  await page.evaluate(() => {
    for (let i = 0; i < 29; i++) {
      const el = document.createElement('div');
      el.textContent = '测试段落' + i;
      el.className = 'batch';
      document.body.append(el);
    }
  });
  mode = 'switch';
  gate = Promise.withResolvers();
  await go('中文转英文');
  await panel.getByText(/正在翻译 · 24/).waitFor();
  assert.equal(await page.locator('h1').innerText(), 'test');
  const other = await ctx.newPage();
  await other.bringToFront();
  await panel.getByText('翻译已停止').waitFor();
  gate.resolve();
  assert.equal(await page.locator('h1').innerText(), '新标题');
  await other.close();
  await page.bringToFront();
  mode = 'ok';
  await go('中文转英文');
  await panel.getByText('已翻译 32 处').waitFor();
  assert.equal(await page.locator('.batch').last().innerText(), 'test');
  await go('恢复原文');
  await page.getByText('测试段落28', { exact: true }).waitFor();
  console.log('Multi-batch translation, tab switch rollback and restore OK');
  const before = calls.length;
  assert.equal(visits, 1);
  // Keep the navigation pending; an old-page snapshot must never be shown.
  hold = Promise.withResolvers();
  const request = page.waitForRequest((r) => r.isNavigationRequest());
  await btn('网站评估').click();
  await request;
  await panel.getByText('正在重新加载网页…').waitFor();
  assert.equal(await btn('下载报表').count(), 0);
  await btn('停止').click();
  await panel.getByText('评估已停止').waitFor();
  const loaded = page.waitForEvent('load');
  hold.resolve();
  hold = undefined;
  await loaded;
  assert.equal(visits, 2);
  assert.equal(await btn('下载报表').count(), 0);
  console.log('No automatic reload, slow navigation and cancelled assessment OK');
  const oldOrigin = await page.evaluate(() => performance.timeOrigin);
  await btn('网站评估').click();
  await btn('下载报表').waitFor();
  const report = panel.locator('.performance-report');
  const text = await report.innerText();
  console.log(text.slice(0, 360));
  assert.equal(visits, 3);
  assert(
    await page.evaluate(
      (old) =>
        performance.timeOrigin > old &&
        performance.getEntriesByType('navigation')[0].type === 'reload',
      oldOrigin,
    ),
  );
  assert.match(text, /本次重载/);
  assert.match(text, /LCP/);
  assert.match(text, /链接资源/);
  assert.doesNotMatch(text, /not-in-report|隐私|新标题/);
  assert.equal(calls.length, before);
  assert(await panel.locator('.conversation').evaluate((e) => e.scrollWidth <= e.clientWidth));
  await panel.screenshot({ path: path.join(tmpdir(), 'tiansi-report.png') });
  const file = panel.waitForEvent('download');
  await btn('下载报表').click();
  const download = await file;
  assert.match(await readFile(await download.path(), 'utf8'), /网站性能报告/);
  await btn('新对话').click();
  await btn('最近会话').click();
  await panel.locator('.recent button').first().click();
  await btn('下载报表').waitFor();
  assert.equal(visits, 3, 'history must not reload the page');
  mode = 'chat';
  await panel.getByLabel('消息').fill('你好');
  await btn('发送').click();
  await panel.getByText('继续对话成功').waitFor();
  assert.equal(calls.at(-1).messages.length, 2);
  assert(!JSON.stringify(calls.at(-1)).includes('网站性能报告'));
  assert.deepEqual(errors, []);
  console.log('Local performance report, resources, download and history OK');
} catch (e) {
  console.log((await panel.locator('body').innerText()).slice(0, 500), errors);
  throw e;
} finally {
  hold?.resolve();
  await ctx.close();
  server.close();
}
