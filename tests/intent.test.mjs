import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
const file = await build({ entryPoints: ['src/intent.ts'], bundle: true, format: 'esm', write: false });
const { intent, matches } = await import(
  `data:text/javascript;base64,${Buffer.from(file.outputFiles[0].contents).toString('base64')}`
);
test('ordinary chat and negation are not page commands', () => {
  for (const text of [
    '明天星期几',
    '不要读取当前页面',
    '如何点击网页上的按钮',
    '请不要点击提交',
    '总结文档',
    '帮我写一篇文章',
  ])
    assert.equal(intent(text).kind, 'chat', text);
});
test('route page requests and explicit actions', () => {
  for (const text of [
    '总结当前页',
    '翻译这个网页',
    '当前标签页说了什么',
    '看看当前页面和里面的 iframe',
    '分析这篇文章',
  ])
    assert.equal(intent(text).kind, 'page', text);
  assert.deepEqual(intent('帮我在当前页面点击“查看详情”按钮'), { kind: 'click', name: '查看详情' });
  assert.deepEqual(intent('在项目名称中填写「天司」'), {
    kind: 'fill',
    name: '项目名称',
    value: '天司',
  });
  assert.deepEqual(intent('请往下滚动一下'), { kind: 'scroll', value: 'down' });
});
test('exact match before substring; duplicates remain ambiguous; file controls excluded', () => {
  const elements = ['查看', '查看详情', '查看详情'].map((name, i) => ({
    name,
    role: 'button',
    ref: String(i),
  }));
  const frames = [
    { url: 'local', elements: [...elements, { name: '查看', file: true, role: 'button', ref: 'file' }] },
  ];
  assert.equal(matches(intent('点击查看'), frames).length, 1);
  assert.equal(matches(intent('点击查看详情'), frames).length, 2);
  assert.equal(matches(intent('在查看中输入值'), frames).length, 0);
});
