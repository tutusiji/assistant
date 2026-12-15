import type { Measurement } from './page-tools';

import {
  TTFBThresholds,
  FCPThresholds,
  LCPThresholds,
  CLSThresholds,
  INPThresholds,
} from 'web-vitals';
const thresholds = {
  TTFB: TTFBThresholds,
  FCP: FCPThresholds,
  LCP: LCPThresholds,
  CLS: CLSThresholds,
  INP: INPThresholds,
};
const labels = {
  TTFB: ['首字节', '800 ms', '检查服务器处理耗时、重定向和缓存命中情况。'],
  FCP: ['首次内容绘制', '1.8 s', '精简首屏阻塞样式，推迟非关键脚本。'],
  LCP: ['最大内容绘制', '2.5 s', '检查首屏大图和字体，避免延迟加载首屏主图。'],
  CLS: ['布局偏移', '0.1', '为图片和异步区域预留尺寸，避免内容跳动。'],
  INP: ['交互响应', '200 ms', '拆分主线程长任务，减少交互期间的同步计算。'],
};
const ms = (v: number | null) =>
  v == null ? '未采集' : v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${Math.round(v)} ms`;
const size = (v: number) =>
  v >= 1048576 ? `${(v / 1048576).toFixed(2)} MiB` : `${(v / 1024).toFixed(1)} KiB`;

export function formatReport(m: Measurement) {
  const tips: string[] = [];
  const metrics = (Object.keys(labels) as (keyof typeof labels)[]).map((key) => {
    const [name, , tip] = labels[key];
    const item = m.vitals[key];
    const [good, poor] = thresholds[key];
    if (item === undefined) return '| ' + key + ' · ' + name + ' | 未采集 | — |';
    if (item > good) tips.push(key + '：' + tip);
    const value = key === 'CLS' ? Number(item.toFixed(4)) : ms(item);
    const rating = item > poor ? '较差' : item > good ? '待改进' : '良好';
    return '| ' + key + ' · ' + name + ' | ' + value + ' | ' + rating + ' |';
  });
  const groups = Object.entries(m.groups).sort((a, b) => b[1].bytes - a[1].bytes);
  const bytes = groups.reduce((n, [, g]) => n + g.bytes, 0);
  const unknown = groups.reduce((n, [, g]) => n + g.unknown, 0);
  if (groups[0]?.[1].bytes > 0)
    tips.push(
      `已知传输量最大的是${groups[0][0]}（${size(groups[0][1].bytes)}），可优先检查压缩与缓存策略。`,
    );
  if (m.vitals.INP === undefined) tips.push('本次重载期间没有可用的交互记录，未计入 INP。');
  if (!m.load || !m.vitals.LCP) tips.push('保持网页在前台，等待首屏和资源加载完成后再测。');
  return [
    '## 网站性能报告',
    `**${m.host}** · ${new Date(m.time).toLocaleString('zh-CN')} · 本次重载`,
    `打开耗时 **${ms(m.load)}** · 首次绘制内容 **${ms(m.vitals.FCP ?? null)}**`,
    '### 首屏与交互',
    ['| 指标 | 实测 | 评级 |', '|:---|---:|:---|', ...metrics].join('\n'),
    '良好上限：' +
      Object.entries(labels)
        .map(([k, v]) => `${k} ${v[1]}`)
        .join(' · '),
    '### 页面加载',
    `主文档接收完成 ${ms(m.response)} · DOMContentLoaded ${ms(m.ready)} · load 结束 ${ms(m.load)}。以上均从导航开始计时。`,
    `### 资源分析 · ${m.count} 条`,
    `已知传输量 **${size(bytes)}**，${unknown} 条大小不可见或为零。`,
    ...(groups.length
      ? [
          [
            '| 发起类型 | 数量 | 传输量 | 最慢 |',
            '|:---|---:|---:|---:|',
            ...groups.map(
              ([name, g]) =>
                `| ${name} | ${g.count} | ${g.unknown === g.count ? '—' : size(g.bytes)} | ${ms(g.slowest)} |`,
            ),
          ].join('\n'),
        ]
      : []),
    '### 建议',
    (tips.length ? tips : ['已采集指标在良好范围内。建议换用不同设备和网络复测。'])
      .map((t) => `- ${t}`)
      .join('\n'),
    '> 本次重载的主文档快照，仅使用浏览器保留的性能记录，按 Web Vitals 阈值评级，不代表全站用户第 75 百分位或 Lighthouse 分数。资源统计仅含浏览器保留的子资源记录，受缓存、跨域计时权限及缓冲区限制。',
  ].join('\n\n');
}

export function downloadReport(text: string) {
  const a = document.createElement('a');
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  a.download = `tiansi-performance-${Date.now()}.md`;
  a.href = url;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
