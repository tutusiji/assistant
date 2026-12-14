import { onCLS, onINP, onLCP, onFCP, onTTFB, type Metric } from 'web-vitals';
import type { Direction, Measurement } from './page-tools';

// Top document only. Keep numbers, not the page's DOM or resource URLs, in the report.
export function installPageTools() {
  const vitals: Measurement['vitals'] = {};
  const record = ({ name, value, rating }: Metric) => {
    vitals[name] = { value, rating };
  };
  for (const observe of [onFCP, onTTFB, onLCP, onCLS, onINP])
    observe(record, { reportAllChanges: true });
  const sample = (): Measurement => {
    const nav = performance.getEntriesByType('navigation')[0] as
      PerformanceNavigationTiming | undefined;
    const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    const groups: Measurement['groups'] = {};
    for (const r of resources) {
      const kind =
        (
          {
            script: '脚本',
            img: '图片',
            link: '链接资源',
            css: '样式引用',
            fetch: '数据请求',
            xmlhttprequest: '数据请求',
            iframe: '子页面',
            video: '媒体',
            audio: '媒体',
          } as Record<string, string>
        )[r.initiatorType] || '其他';
      const g = (groups[kind] ??= { count: 0, bytes: 0, unknown: 0, slowest: 0 });
      g.count++;
      g.bytes += r.transferSize;
      if (!r.transferSize && !r.decodedBodySize) g.unknown++;
      g.slowest = Math.max(g.slowest, r.duration);
    }
    return {
      host: location.host,
      time: Date.now(),
      vitals,
      groups,
      ready: nav?.domContentLoadedEventEnd || null,
      load: nav?.loadEventEnd || null,
      response: nav?.responseEnd || null,
      count: resources.length,
      type: nav?.type || 'unknown',
    };
  };
  type Item = { node: Text; original: string; translated?: string; index: number };
  let items: Item[] = [];
  let task = '';
  const restore = () => {
    for (const { node, original, translated } of items) {
      if (translated && node.isConnected && node.data === translated) node.data = original;
    }
    items = [];
    task = '';
  };
  function collect(direction: Direction, id: string) {
    restore();
    task = id;
    const unique = new Map<string, number>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const pattern = direction === 'en' ? /\p{Script=Han}/u : /[a-zA-Z]{2}/;
    let chars = 0,
      skipped = 0;
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      const p = node.parentElement;
      const text = node.data.trim();
      if (
        !p ||
        !pattern.test(text) ||
        p.isContentEditable ||
        p.closest(
          'script,style,noscript,template,svg,math,pre,code,kbd,samp,textarea,select,input,[role="textbox"],[hidden],[aria-hidden="true"],[translate="no"],.notranslate,tiansi-selection',
        ) ||
        !p.checkVisibility({ visibilityProperty: true, opacityProperty: true }) ||
        /^(https?:\/\/|www\.)\S+$/i.test(text)
      )
        continue;
      if (items.length >= 1500 || text.length > 2000 || chars + text.length > 40000) {
        skipped++;
        continue;
      }
      if (!unique.has(text)) {
        unique.set(text, unique.size);
        chars += text.length;
      }
      items.push({ node, original: node.data, index: unique.get(text)! });
    }
    return { texts: [...unique.keys()], skipped };
  }
  chrome.runtime.onMessage.addListener((msg, sender, respond) => {
    if (
      sender.id !== chrome.runtime.id ||
      sender.url?.split('#')[0] !== chrome.runtime.getURL('panel.html')
    )
      return;
    if (msg.kind === 'measure' && msg.url === location.href) respond(sample());
    if (msg.kind === 'original' && msg.url === location.href) {
      restore();
      respond(true);
    }
    if (msg.kind === 'collect' && msg.url === location.href)
      respond(collect(msg.direction, msg.id));
    if (msg.kind === 'apply' && task && task === msg.id && msg.url === location.href) {
      let changed = 0;
      for (const item of items) {
        const { node, original, index } = item;
        const text = msg.values[index - msg.start];
        if (
          typeof text !== 'string' ||
          !node.isConnected ||
          node.data !== original ||
          node.parentElement?.isContentEditable ||
          node.parentElement?.closest('script,style,textarea,[translate="no"],.notranslate')
        )
          continue;
        item.translated = original.replace(original.trim(), () => text.trim());
        node.data = item.translated;
        changed++;
      }
      respond({ changed });
    }
    if (msg.kind === 'cancelTranslation') {
      if (task === msg.id) restore();
      respond(true);
    }
  });
}
