import type { Action, Frame } from './shared';

export type Intent =
  | { kind: 'chat' | 'page' | 'preview' }
  | { kind: 'click'; name: string }
  | { kind: 'fill'; name: string; value: string }
  | { kind: 'scroll'; value: 'up' | 'down' };
const tidy = (s: string) =>
  s
    .trim()
    .replace(/^[“「『"'‘]|[”」』"'’]$/g, '')
    .trim();
export function intent(input: string): Intent {
  const text = input
    .trim()
    .replace(/^(?:请|麻烦|帮我|帮忙|你能|能否|给我|直接|一下|再)+\s*/, '')
    .replace(/[。！!？?]+$/, '');
  if (/^(?:不要|别|无需|不需要|禁止|怎么|如何|为什么)/.test(text)) return { kind: 'chat' };
  if (/^(?:预览|查看|读取)(?:一下)?(?:本页|当前页(?:面)?|当前网页|网页|页面)$/.test(text))
    return { kind: 'preview' };
  const instruction = text.replace(
    /^(?:在)?(?:当前页(?:面)?|当前网页|这个页面|网页|页面)(?:上|中|里)?[，,\s]*/,
    '',
  );
  const scroll = instruction.match(
    /^(?:(?:页面|网页)?(?:向|往)?(上|下)(?:翻|滑|滚动?|拉)(?:一页|一下|一点)?|scroll (up|down))$/i,
  );
  if (scroll) return { kind: 'scroll', value: /上|up/i.test(text) ? 'up' : 'down' };
  const click = instruction.match(
    /^(?:点击|点开|点一下|按下|单击|click\s+)(?:一下)?\s*(?:(?:当前页(?:面)?|网页|页面)(?:上|中|里)?的?)?(.+?)(?:按钮|链接)?$/i,
  );
  if (click) return { kind: 'click', name: tidy(click[1]) };
  const fill =
    instruction.match(
      /^(?:在|往|向)(.+?)(?:输入框|文本框|搜索框|栏位)?(?:中|内|里)?(?:填写|填入|输入)\s*(.+)$/,
    ) ||
    instruction.match(
      /^(?:把|将|填写|填入|输入)(.+?)(?:填写为|填为|改为|设置为|设为|为|[:：=])\s*(.+)$/,
    );
  if (fill) return { kind: 'fill', name: tidy(fill[1]), value: tidy(fill[2]) };
  if (/(?:不要|无需|别|禁止)(?:访问|读|操作|查看|使用|参考|总结|调取)/.test(text))
    return { kind: 'chat' };
  if (
    /当前(?:的)?(?:网?页|标签|网站|文章|屏幕|表单|内容|链接)|本页|这(?:个|篇|张|份)?(?:网?页|网站|文章|表单|页面|表格|新闻|链接)|页面(?:上|中|里|的|内容)|网页(?:上|中|里|的|内容)|(?:看一下|看看|读一下|获取|检查|解析)(?:这|该|此)?(?:个)?(?:网页|页面|文章|网站|iframe)|(?:总结|概括|分析|翻译|提取|阅读|查看|识别|操作|读取|梳理|解读)(?:一下)?(?:此|该|这个)?(?:网页|页面|网站|文章|表单|iframe)|(?:this|current) (?:web)?page/i.test(
      text,
    )
  )
    return { kind: 'page' };
  return { kind: 'chat' };
}
export type Match = { action: Action; name: string; url: string };
export function matches(plan: Intent, frames: Frame[]): Match[] {
  const first = frames[0];
  if (plan.kind === 'scroll' && first)
    return [
      {
        action: { tool: 'scroll', ref: first.id, value: plan.value },
        name: plan.value === 'up' ? '向上滚动' : '向下滚动',
        url: first.url,
      },
    ];
  if (plan.kind !== 'click' && plan.kind !== 'fill') return [];
  const norm = (s: string) => s.toLowerCase().replace(/\s/g, '');
  const wanted = norm(plan.name);
  if (!wanted) return [];
  const options: Match[] = [];
  for (const f of frames)
    for (const el of f.elements) {
      if (el.file || !norm(el.name).includes(wanted)) continue;
      if (plan.kind === 'fill' && !['textbox', 'searchbox', 'spinbutton', 'combobox'].includes(el.role))
        continue;
      options.push({
        name: el.name,
        url: f.url,
        action: { tool: plan.kind, ref: el.ref, ...(plan.kind === 'fill' ? { value: plan.value } : {}) },
      });
    }
  const exact = options.filter((o) => norm(o.name) === wanted);
  return exact.length ? exact : options;
}
export const skills = [
  { title: '总结当前页面', prompt: '总结当前页面，列出核心观点和关键数据。' },
  { title: '提取待办事项', prompt: '提取当前页面中的待办事项、负责人和截止时间，整理成表格。' },
  { title: '翻译当前网页', prompt: '把当前网页的正文翻译成中文，保留原文结构。' },
  { title: '预览网页与框架', prompt: '预览当前网页' },
  { title: '整理会话要点', prompt: '将我们的对话整理成简明摘要，保留结论、待办和未决问题。' },
];
