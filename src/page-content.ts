import type { Direction, Measurement } from './page-tools';

// Snapshot buffered entries only when requested. Never leave observers running on the site.
function buffered(type: string) {
  if (!PerformanceObserver.supportedEntryTypes.includes(type)) return undefined;
  const observer = new PerformanceObserver(() => {});
  try {
    observer.observe({ type, buffered: true });
    return observer.takeRecords();
  } finally {
    observer.disconnect();
  }
}

function sample(since: number): Measurement | null {
  const nav = performance.getEntriesByType('navigation')[0] as
    PerformanceNavigationTiming | undefined;
  if (!nav?.loadEventEnd || nav.type !== 'reload' || performance.timeOrigin < since) return null;
  const vitals: Measurement['vitals'] = {};
  if (nav.responseStart) vitals.TTFB = nav.responseStart;
  const paint = performance.getEntriesByName('first-contentful-paint', 'paint')[0];
  if (paint) vitals.FCP = paint.startTime;
  const largest = buffered('largest-contentful-paint')?.at(-1);
  if (largest) vitals.LCP = largest.startTime;
  const shifts = buffered('layout-shift') as
    (PerformanceEntry & { hadRecentInput: boolean; value: number })[] | undefined;
  if (paint && shifts) {
    // CLS uses the worst five-second session with gaps under one second.
    let first = 0,
      last = 0,
      sum = 0;
    vitals.CLS = 0;
    for (const e of shifts) {
      if (e.hadRecentInput) continue;
      if (!sum || e.startTime - last >= 1000 || e.startTime - first >= 5000) {
        first = e.startTime;
        sum = 0;
      }
      last = e.startTime;
      sum += e.value;
      vitals.CLS = Math.max(vitals.CLS, sum);
    }
  }
  const interactions = new Map<number, number>();
  for (const type of ['event', 'first-input']) {
    for (const e of (buffered(type) ?? []) as (PerformanceEventTiming & {
      interactionId: number;
    })[]) {
      if (e.interactionId)
        interactions.set(
          e.interactionId,
          Math.max(interactions.get(e.interactionId) ?? 0, e.duration),
        );
    }
  }
  const durations = [...interactions.values()].sort((a, b) => b - a);
  const count =
    (performance as Performance & { interactionCount?: number }).interactionCount ??
    durations.length;
  if (durations.length)
    vitals.INP = durations[Math.min(durations.length - 1, Math.floor(count / 50))];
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
}

export function installPageTools() {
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
    if (msg.kind === 'measure' && msg.url === location.href) respond(sample(msg.since));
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
