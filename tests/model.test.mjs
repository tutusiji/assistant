import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
const file = await build({ entryPoints: ['src/model.ts'], bundle: true, format: 'esm', write: false });
const { endpoint, chat } = await import(
  `data:text/javascript;base64,${Buffer.from(file.outputFiles[0].contents).toString('base64')}`
);
const policy = {
  modelOrigins: ['https://gateway.test', 'http://127.0.0.1:8000', 'http://gateway.test'],
};
const p = {
  model: 'qwen3.8',
  base: 'https://gateway.test/v1/',
  key: 'test-only',
  protocol: 'OpenAI',
  stream: true,
};
const msgs = [{ role: 'user', content: '测试' }];
test('origin pinning and endpoint paths', () => {
  for (const base of [
    'https://gateway.test.invalid',
    'https://gateway.test@other.test',
    'https://gateway.test/?key=x',
    'http://gateway.test',
    'https://gateway.test:8080',
  ])
    assert.throws(() => endpoint({ ...p, base }, policy));
  assert.equal(endpoint(p, policy), 'https://gateway.test/v1/chat/completions');
  assert.equal(
    endpoint({ ...p, protocol: 'Anthropic', base: 'http://127.0.0.1:8000' }, policy),
    'http://127.0.0.1:8000/v1/messages',
  );
});
for (const protocol of ['Anthropic', 'OpenAI'])
  for (const stream of [true, false])
    test(`${protocol} ${stream ? 'SSE' : 'JSON'}`, async (t) => {
      const anth = protocol === 'Anthropic';
      t.mock.method(globalThis, 'fetch', async (url, options) => {
        const body = JSON.parse(options.body);
        assert.equal(url, `https://gateway.test/v1/${anth ? 'messages' : 'chat/completions'}`);
        assert.equal(options.credentials, 'omit');
        assert.equal(options.redirect, 'error');
        assert.equal(body.stream, stream);
        assert.equal(
          options.headers[anth ? 'x-api-key' : 'Authorization'],
          anth ? 'test-only' : 'Bearer test-only',
        );
        assert.equal(body.messages.at(-1).content, '测试');
        assert.equal(body.messages.length, anth ? 1 : 2);
        if (!stream)
          return Response.json(
            anth ? { content: [{ text: '你好' }] } : { choices: [{ message: { content: '你好' } }] },
          );
        const chunks = ['你', '好'].map((text) =>
          JSON.stringify(anth ? { delta: { text } } : { choices: [{ delta: { content: text } }] }),
        );
        const raw = new TextEncoder().encode(
          chunks.map((s) => 'data: ' + s + '\r\n\r\n').join('') + 'data: [DONE]',
        );
        return new Response(
          new ReadableStream({
            start(c) {
              for (const b of raw) c.enqueue(Uint8Array.of(b));
              c.close();
            },
          }),
          { headers: { 'Content-Type': 'text/event-stream' } },
        );
      });
      let output = '';
      await chat(
        { ...p, protocol, stream },
        policy,
        msgs,
        new AbortController().signal,
        (s) => (output += s),
      );
      assert.equal(output, '你好');
    });
test('do not echo remote error bodies', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('sensitive text', { status: 401 }));
  await assert.rejects(
    chat(p, policy, msgs, new AbortController().signal, () => {}),
    (e) => e.message.includes('401') && !e.message.includes('sensitive'),
  );
});
test('DeepSeek official origin, required key and offline policy', () => {
  const base = 'https://api.deepseek.com';
  const online = { modelOrigins: [base] };
  const profile = { ...p, base, model: 'deepseek-flash' };
  assert.equal(endpoint(profile, online), base + '/chat/completions');
  assert.equal(
    endpoint({ ...profile, protocol: 'Anthropic', base: base + '/anthropic' }, online),
    base + '/anthropic/v1/messages',
  );
  assert.throws(() => endpoint({ ...profile, key: '' }, online), /API Key/);
  assert.throws(() => endpoint(profile, policy), /白名单/);
});
