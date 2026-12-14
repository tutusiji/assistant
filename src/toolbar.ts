import { installPageTools } from './page-content';
import { selectionLimit, type SelectionRequest } from './selection';

if (window === window.top) installPageTools();

// Isolated world, with a closed shadow root so page styles cannot alter the controls.
const host = document.createElement('tiansi-selection');
host.style.cssText =
  'all:initial!important;position:fixed!important;display:block!important;z-index:2147483647!important;max-width:calc(100vw - 12px)!important;width:max-content!important;';
const shadow = host.attachShadow({ mode: 'closed' });
const style = document.createElement('style');
style.textContent = `
  .bar {display:flex;align-items:center;gap:1px;box-sizing:border-box;padding:4px 5px 4px 2px;border:1px solid #e6e7eb;border-radius:11px;background:#fff;color:#18191c;box-shadow:0 4px 18px #172d511f,0 1px 4px #172d510d;user-select:none;font:13px/1.45 'Segoe UI','Microsoft YaHei',sans-serif;white-space:nowrap;overflow-x:auto;scrollbar-width:thin;direction:ltr}
  button {font:inherit;cursor:pointer;border:none;background:none;color:inherit;border-radius:6px;height:28px;padding:0 8px;flex:none;display:inline-flex;align-items:center;gap:5px}
  button:hover {background:#f0f4ff;color:#1266e7} button:focus-visible{outline:2px solid #2174eb;outline-offset:-2px}
  .grip{cursor:grab;touch-action:none;padding:0 5px;color:#abb0ba}.grip:active{cursor:grabbing}
  .grip:before {content:'';width:10px;height:15px;background:radial-gradient(circle,#9da3ae 1.2px,transparent 1.4px) 0 0 / 5px 5px}
  .orb{flex:none;margin:0 4px 0 2px;display:flex;align-items:center;justify-content:center;gap:2px;width:17px;height:17px;border-radius:50%;background:radial-gradient(ellipse at 65% 25%,#2871ff,#338aff 40%,#64b5ff);transform:rotate(-12deg);box-shadow:0 0 0 1px #dcecff}
  .orb:before,.orb:after{content:'';height:4px;width:2px;border-radius:3px;background:white;transform:translate(1px,-1px)}
  .ask {font-weight:500} .ask:before {content:'';height:13px;width:1px;background:#e2e4e9;margin:0 4px 0 -6px}
  svg {height:15px;width:15px;stroke:currentColor;stroke-width:1.65;stroke-linecap:round;stroke-linejoin:round;fill:none}
  @media(max-width:360px){button{padding:0 6px}svg{display:none}}
`;
const bar = document.createElement('div');
bar.className = 'bar';
bar.setAttribute('role', 'toolbar');
bar.setAttribute('aria-label', '天司助手划词工具条');
shadow.append(style, bar);
function button(label: string, cls: string, path?: string) {
  const b = document.createElement('button');
  b.className = cls;
  b.title = label;
  b.setAttribute('aria-label', label);
  if (path) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    const shape = document.createElementNS(svg.namespaceURI, 'path');
    shape.setAttribute('d', path);
    svg.append(shape);
    b.append(svg);
  }
  bar.append(b);
  return b;
}
const grip = button('拖动工具条', 'grip');
let selectionText = '';
let dragging: { x: number; y: number; id: number } | undefined;
function hide() {
  host.remove();
  selectionText = '';
  dragging = undefined;
}
function place(x: number, y: number) {
  const { width, height } = host.getBoundingClientRect();
  host.style.setProperty('left', `${Math.max(6, Math.min(x, innerWidth - width - 6))}px`, 'important');
  host.style.setProperty('top', `${Math.max(6, Math.min(y, innerHeight - height - 6))}px`, 'important');
}
function action(key: SelectionRequest['action'], label: string, path?: string) {
  const b = button(label, key, path);
  b.append(label);
  b.addEventListener('click', async (e) => {
    if (!e.isTrusted || !selectionText || !chrome.runtime?.id) return;
    const text = selectionText;
    try {
      if (text.length > selectionLimit) throw Error('选文过长，请缩短至 75000 字以内');
      const ok = await chrome.runtime.sendMessage({ type: 'selection', action: key, text });
      if (!ok) throw Error('请先打开天司助手，再试一次');
      if (text === selectionText) hide();
    } catch (err) {
      const msg = document.createElement('span');
      msg.textContent = err instanceof Error ? err.message : '请刷新页面重试';
      bar.append(msg);
      setTimeout(() => msg.remove(), 3000);
    }
  });
  return b;
}
action('explain', '解释', 'M12 6Q7 3 2 5V19Q7 17 12 20Q17 17 22 19V5Q17 3 12 6V20');
action('summarize', '总结', 'M14 2H5V22H19V7ZM14 2V7H19M8 11H16M8 15H14');
action('translate', '翻译', 'M2 5H14M8 2V5M5 8L11 15M12 5Q11 12 3 17M12 22L17 10L22 22M14 18H20');
const logo = document.createElement('span');
logo.className = 'orb';
logo.title = '天司助手';
grip.after(logo);
action('ask', '问问 Tiansi');
bar.addEventListener('mousedown', (e) => e.preventDefault());
grip.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  e.preventDefault();
  const r = host.getBoundingClientRect();
  grip.setPointerCapture(e.pointerId);
  dragging = { x: e.clientX - r.left, y: e.clientY - r.top, id: e.pointerId };
});
grip.addEventListener('pointermove', (e) => {
  if (dragging?.id === e.pointerId) place(e.clientX - dragging.x, e.clientY - dragging.y);
});
grip.addEventListener('lostpointercapture', () => {
  dragging = undefined;
});
// In a cross-origin frame, ancestorOrigins exposes the top origin without reading its DOM.
const ancestors = location.ancestorOrigins;
const topOrigin = ancestors[ancestors.length - 1];
const sites = [location.hostname, URL.canParse(topOrigin) ? new URL(topOrigin).hostname : ''];
let enabled = false;
let revision = 0;
async function syncToolbar() {
  const current = ++revision;
  const { toolbarEnabled, disabledSites = [] } = await chrome.storage.local.get([
    'toolbarEnabled',
    'disabledSites',
  ]);
  if (current !== revision) return;
  enabled =
    toolbarEnabled !== false &&
    !(Array.isArray(disabledSites) && sites.some((site) => disabledSites.includes(site)));
  if (!enabled) hide();
}
chrome.storage.local.onChanged.addListener((changes) => {
  if (changes.toolbarEnabled || changes.disabledSites) void syncToolbar();
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted) void syncToolbar();
});
void syncToolbar();
function show() {
  if (!enabled || dragging || !chrome.runtime?.id) return;
  const sel = getSelection();
  if (!sel?.rangeCount || sel.isCollapsed || document.designMode === 'on') return hide();
  for (const node of [sel.anchorNode, sel.focusNode, document.activeElement]) {
    const el = node instanceof Element ? node : node?.parentElement;
    if (
      el?.closest('input,textarea,select,[role=textbox]') ||
      (el instanceof HTMLElement && el.isContentEditable)
    )
      return hide();
  }
  const range = sel.getRangeAt(0);
  const rects = range.getClientRects();
  const rect = rects[rects.length - 1];
  if (!rect || !rect.height || rect.bottom < 0 || rect.top > innerHeight) return hide();
  const text = sel.toString().trim();
  if (!text) return hide();
  selectionText = text;
  document.documentElement.append(host);
  const { width, height } = host.getBoundingClientRect();
  const y =
    rect.bottom + 8 + height > innerHeight - 6
      ? range.getBoundingClientRect().top - height - 8
      : rect.bottom + 8;
  place(rect.left + (rect.width - width) / 2, y);
}
document.addEventListener(
  'pointerdown',
  (e) => {
    if (e.target !== host) hide();
  },
  true,
);
document.addEventListener(
  'pointerup',
  (e) => {
    if (e.isTrusted && e.target !== host && e.button === 0) requestAnimationFrame(show);
  },
  true,
);
document.addEventListener(
  'keyup',
  (e) => {
    if (e.key === 'Escape') hide();
    else if (e.isTrusted && (e.shiftKey || ((e.ctrlKey || e.metaKey) && e.key === 'a'))) show();
  },
  true,
);
document.addEventListener('selectionchange', () => {
  if (host.isConnected && !dragging && getSelection()?.toString().trim() !== selectionText) hide();
});
window.addEventListener(
  'scroll',
  () => {
    if (!dragging && host.isConnected) hide();
  },
  true,
);
window.addEventListener('resize', hide);
window.addEventListener('pagehide', hide);
