import { chromium } from 'playwright';
import { mkdtemp, cp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';
import assert from 'node:assert/strict';
const server = createServer((req, res) => {
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end('<span>一段用于测试划词的文字</span>');
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const temp = await mkdtemp(path.join(tmpdir(), 'tiansi-settings-'));
const dir = path.join(temp, 'extension');
let ctx;
try {
  await cp('release/extension', dir, { recursive: true });
  await cp('release/configure.mjs', path.join(temp, 'configure.mjs'));
  const policyFile = path.join(dir, 'policy.json');
  const policy = JSON.parse(await readFile(policyFile, 'utf8'));
  const endpoint = 'https://feedback.example.test/issues';
  await writeFile(policyFile, JSON.stringify({ ...policy, feedbackUrl: endpoint }));
  const { pathToFileURL } = await import('node:url');
  await import(pathToFileURL(path.join(temp, 'configure.mjs')).href);
  await writeFile(policyFile, JSON.stringify(policy));
  ctx = await chromium.launchPersistentContext('', {
    channel: process.env.TEST_BROWSER || 'chromium',
    headless: true,
    viewport: { width: 394, height: 790 },
    args: [
      `--disable-extensions-except=${dir}`,
      `--load-extension=${dir}`,
      '--disable-background-networking',
    ],
    ignoreDefaultArgs: ['--disable-extensions'],
  });
  ctx.setDefaultTimeout(6000);
  const page = ctx.pages()[0];
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  const panel = await ctx.newPage();
  await panel.goto(sw.url().replace('worker.js', 'panel.html'));
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.bringToFront();
  const btn = (name) => panel.getByRole('button', { name, exact: typeof name === 'string' });
  await btn('设置').click();
  const command = (await sw.evaluate(() => chrome.commands.getAll())).find(
    (c) => c.name === 'open-panel',
  );
  assert(command);
  await panel.locator('kbd').filter({ hasText: /\S/ }).waitFor();
  assert.equal(await panel.locator('kbd').innerText(), command.shortcut || '点击设置');
  console.log('Browser shortcut registration:', command.shortcut || 'unassigned');
  const toggle = panel.getByRole('switch', { name: '显示划词工具栏' });
  const select = async (visible) => {
    await page.bringToFront();
    await page.mouse.click(2, 2);
    await page.mouse.move(9, 17);
    await page.mouse.down();
    await page.mouse.move(200, 17, { steps: 6 });
    await page.mouse.up();
    assert((await page.evaluate(() => getSelection().toString())).length > 2);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await page.locator('tiansi-selection').waitFor({ state: visible ? 'visible' : 'detached' });
  };
  await select(true);
  await toggle.click();
  await page.locator('tiansi-selection').waitFor({ state: 'detached' });
  await select(false);
  await panel.reload();
  await btn('设置').click();
  await panel.locator('[role=switch][aria-checked=false]').waitFor();
  await toggle.click();
  await panel.locator('[role=switch][aria-checked=true]').waitFor();
  await select(true);
  await btn(/禁用工具栏的网站/).click();
  await btn(/禁用当前网站/).click();
  await page.locator('tiansi-selection').waitFor({ state: 'detached' });
  await select(false);
  const field = panel.getByLabel('网站域名');
  await field.fill('https://Example.org/path?query');
  await btn('添加').click();
  await btn('移除 example.org').waitFor();
  await btn('移除 127.0.0.1').click();
  await btn(/禁用当前网站/).waitFor();
  await select(true);
  await panel.keyboard.press('Escape');
  await btn('反馈问题').scrollIntoViewIfNeeded();
  if (!process.env.TEST_BROWSER) await panel.screenshot({ path: 'docs/quick-settings.png' });
  await btn('反馈问题').click();
  const feedback = panel.getByLabel('反馈内容');
  await feedback.fill('   ');
  assert(await btn('保存到本机').isDisabled());
  await feedback.fill('选文区的建议');
  await btn('保存到本机').click();
  await panel.getByText(/已保存到本机/).waitFor();
  await btn('取消').click();
  await btn('反馈问题').click();
  await btn(/本地记录/).click();
  await panel.getByText(/选文区的建议/).waitFor();
  await btn('删除反馈').click();
  await panel.getByText('已删除。').waitFor();
  await panel.keyboard.press('Escape');
  const [keys] = await Promise.all([ctx.waitForEvent('page'), btn(/唤起侧边栏/).click()]);
  await keys.waitForURL(/extensions\/shortcuts/);
  await keys.close();
  console.log('Live switch, persistence, per-site controls, local feedback and shortcut editor OK');
  await writeFile(policyFile, JSON.stringify({ ...policy, feedbackUrl: endpoint }));
  let attempts = 0;
  await ctx.route(endpoint, (route) => {
    const body = route.request().postDataJSON();
    assert.deepEqual(Object.keys(body).sort(), ['createdAt', 'message', 'version']);
    assert.equal(body.message, '测试反馈');
    return route.fulfill({ status: ++attempts === 1 ? 503 : 201, body: '{}' });
  });
  await panel.reload();
  await btn('设置').click();
  await btn('反馈问题').click();
  await btn('提交').waitFor();
  if (!process.env.TEST_BROWSER) await panel.screenshot({ path: 'docs/feedback.png' });
  assert(await btn('提交').isDisabled());
  await feedback.fill('测试反馈');
  await btn('提交').click();
  await panel.getByText(/提交失败/).waitFor();
  assert.equal(await feedback.inputValue(), '测试反馈');
  await btn('提交').click();
  await panel.getByText(/反馈已提交/).waitFor();
  assert.equal(await feedback.inputValue(), '');
  assert.equal(attempts, 2);
  console.log('Mock feedback error, retry and success OK');
} finally {
  await ctx?.close();
  server.close();
  if (
    path.dirname(temp) === path.resolve(tmpdir()) &&
    path.basename(temp).startsWith('tiansi-settings-')
  )
    await rm(temp, { recursive: true, force: true });
}
