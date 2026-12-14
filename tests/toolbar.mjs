import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import path from 'node:path';
const text = '点击查看详情，了解如何使用浏览器插件。';
const server = createServer((req, res) => {
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end(
    `<style>body{margin:56px 32px;font:18px/2 'Microsoft YaHei',sans-serif;color:#20262e}span{display:inline-block}</style><span>${text}</span><p style="margin-top:60px">其他未选中正文</p><div contenteditable>编辑区域不可划词</div>`,
  );
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const dir = path.resolve('release/extension');
const ctx = await chromium.launchPersistentContext('', {
  channel: process.env.TEST_BROWSER || 'chromium',
  headless: true,
  viewport: { width: 600, height: 400 },
  args: [
    `--disable-extensions-except=${dir}`,
    `--load-extension=${dir}`,
    '--disable-background-networking',
  ],
  ignoreDefaultArgs: ['--disable-extensions'],
});
ctx.setDefaultTimeout(4500);
try {
  const page = ctx.pages()[0];
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  const url = sw.url().replace('worker.js', 'panel.html');
  const posts = [];
  await sw.evaluate(() => chrome.storage.local.set({ index: 0 }));
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  const host = page.locator('tiansi-selection');
  async function select(selector = 'span') {
    await page.bringToFront();
    await page.mouse.click(10, 14);
    const r = await page.locator(selector).boundingBox();
    await page.mouse.move(r.x + 1, r.y + r.height / 2);
    await page.mouse.down();
    await page.mouse.move(r.x + r.width - 1, r.y + r.height / 2, { steps: 12 });
    await page.mouse.up();
    if (selector === 'span') {
      assert.equal(await page.evaluate(() => getSelection().toString()), text);
      await host.waitFor();
      return await host.boundingBox();
    }
  }
  await select('div');
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  assert.equal(await host.count(), 0);
  const start = await select();
  if (!process.env.TEST_BROWSER)
    await page.screenshot({ path: 'docs/toolbar.png', clip: { x: 0, y: 25, width: 460, height: 145 } });
  await page.mouse.move(start.x + 11, start.y + 17);
  await page.mouse.down();
  await page.mouse.move(start.x + 71, start.y + 105, { steps: 6 });
  await page.mouse.up();
  const moved = await host.boundingBox();
  assert(Math.abs(moved.x - start.x - 60) < 2 && Math.abs(moved.y - start.y - 88) < 2);
  const click = async (r, offset) => {
    await page.mouse.click(r.x + r.width - offset, r.y + r.height / 2);
    await host.waitFor({ state: 'detached' });
  };
  await click(moved, 40);
  console.log('Toolbar drag, editable suppression, sidePanel.open resolved');
  assert.equal(
    (await sw.evaluate(() => chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] }))).length,
    1,
  );
  // Playwright doesn't expose the native Chrome side panel as a Page. Use a static extension
  // document as the observer so we don't create a second panel or consume its selection.
  const observer = await ctx.newPage();
  await observer.goto(url.replace('panel.html', 'manifest.json'));
  await observer.evaluate(() => {
    window.getPanel = () =>
      chrome.extension.getViews().find((w) => w.location.pathname === '/panel.html')?.document;
    window.setDraft = (value) => {
      const input = getPanel().querySelector('textarea');
      const view = input.ownerDocument.defaultView;
      Object.getOwnPropertyDescriptor(view.HTMLTextAreaElement.prototype, 'value').set.call(
        input,
        value,
      );
      input.dispatchEvent(new view.Event('input', { bubbles: true }));
    };
  });
  const waitQuote = () => observer.waitForFunction(() => getPanel()?.querySelector('.selection-chip'));
  await waitQuote();
  await observer.exposeFunction('record', (content) => posts.push(content));
  await observer.evaluate(() => {
    const view = getPanel().defaultView;
    view.fetch = async (url, opts) => {
      if (url !== 'http://127.0.0.1:11434/v1/chat/completions') throw Error('Unexpected request');
      await window.record(JSON.parse(opts.body).messages.at(-1).content);
      return view.Response.json({ choices: [{ message: { content: '**已处理选文**' } }] });
    };
  });
  assert.equal(await observer.evaluate(() => getPanel().querySelector('.selection-chip').title), text);
  assert.equal(posts.length, 0);
  await observer.evaluate(() => getPanel().querySelector('.selection-chip').click());
  await observer.waitForFunction(() => !getPanel().querySelector('.selection-chip'));
  await observer.evaluate(() => setDraft('保留已有草稿'));
  await click(await select(), 40);
  await waitQuote();
  assert.equal(
    await observer.evaluate(() => getPanel().querySelector('textarea').value),
    '保留已有草稿',
  );
  await observer.evaluate(() => setDraft('这句话是什么意思？'));
  await observer.evaluate(() => getPanel().querySelector('.send').click());
  const waitReply = (n) =>
    observer
      .waitForFunction((n) => getPanel()?.querySelectorAll('article.assistant strong').length === n, n)
      .catch(async (e) => {
        console.log(
          'failed reply',
          posts.length,
          await observer.evaluate(() => getPanel().body.innerText),
        );
        throw e;
      });
  await waitReply(1);
  assert(posts[0].includes(text) && !posts[0].includes('其他未选中正文'));
  const unit = (start.width - 137) / 3;
  for (const [i, label] of ['解释', '总结', '翻译'].entries()) {
    const r = await select();
    await click(r, r.width - 47 - (i + 0.5) * unit);
    await waitReply(i + 2);
    assert(
      posts[i + 1].includes(label) &&
        posts[i + 1].includes(text) &&
        !posts[i + 1].includes('其他未选中正文'),
    );
  }
  assert.equal(posts.length, 4);
  console.log(
    'Selection cold/warm delivery, quote removal, draft preservation and all quick actions OK',
  );
} finally {
  await ctx.close();
  server.close();
}
