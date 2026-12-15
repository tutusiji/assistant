import { activePage, type Measurement } from './page-tools';

// Register before reload: even a cached page can finish before reload() resolves.
export async function assessPage(signal: AbortSignal, progress: (message: string) => void) {
  const page = await activePage();
  const stopped = new Error('评估已停止');
  if (signal.aborted) throw stopped;
  const since = Date.now();
  return new Promise<Measurement>((resolve, reject) => {
    let loading = false;
    let finished = false;
    let settle: number | undefined;
    const deadline = window.setTimeout(() => fail('评估超时，请检查网页能否正常加载后重试'), 45000);
    function cleanup() {
      finished = true;
      clearTimeout(deadline);
      clearTimeout(settle);
      chrome.tabs.onUpdated.removeListener(updated);
      chrome.tabs.onActivated.removeListener(activated);
      chrome.tabs.onRemoved.removeListener(removed);
      signal.removeEventListener('abort', abort);
    }
    function fail(message: string) {
      cleanup();
      reject(new Error(message));
    }
    function abort() {
      fail(stopped.message);
    }
    function removed(id: number) {
      if (id === page.id) abort();
    }
    function activated(info: { tabId: number; windowId: number }) {
      if (info.windowId === page.windowId && info.tabId !== page.id) abort();
    }
    function updated(id: number, change: { url?: string; status?: string }) {
      if (id !== page.id) return;
      if (change.url && change.url !== page.url) return fail('网页已跳转，请在目标页面重新评估');
      if (change.status === 'loading') {
        if (loading) return fail('网页再次加载，请重新评估');
        loading = true;
      }
      if (!loading || change.status !== 'complete' || settle !== undefined) return;
      progress('正在采集本次加载数据…');
      // Give the new document a short paint window, not a delay on ordinary navigation.
      settle = window.setTimeout(async () => {
        try {
          const result = await page.request<Measurement>('measure', { since });
          if (finished) return;
          cleanup();
          resolve(result);
        } catch {
          fail('无法获取本次重载的性能数据，请确认网页允许扩展运行后重试');
        }
      }, 1200);
    }
    signal.addEventListener('abort', abort);
    chrome.tabs.onUpdated.addListener(updated);
    chrome.tabs.onActivated.addListener(activated);
    chrome.tabs.onRemoved.addListener(removed);
    void chrome.tabs.reload(page.id).catch(() => fail('无法重新加载当前网页'));
  });
}
