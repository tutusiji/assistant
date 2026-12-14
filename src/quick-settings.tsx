import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, Copy, Globe2, Keyboard, Mail, MessageCircleMore, Trash2, X } from 'lucide-react';
import './quick-settings.css';

function Modal({
  title,
  children,
  close,
  busy = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('textarea,input')?.focus();
    return () => dialog.close();
  }, []);
  return createPortal(
    <dialog
      ref={ref}
      className="settings-modal"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="row">
        <h2 className="space">{title}</h2>
        <button aria-label="关闭弹窗" disabled={busy} onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>,
    document.body,
  );
}

function hostName(value: string) {
  const raw = value.trim();
  if (!raw || /[\s*\\]/.test(raw)) return '';
  const address = /^[a-z]+:\/\//i.test(raw) ? raw : 'https://' + raw;
  if (!URL.canParse(address)) return '';
  const url = new URL(address);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.hostname.includes('..')
  )
    return '';
  return url.hostname;
}

export function QuickSettings() {
  const [shortcut, setShortcut] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [sites, setSites] = useState<string[]>([]);
  const [manage, setManage] = useState(false);
  const [current, setCurrent] = useState('');
  const [entry, setEntry] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    const refresh = async () => {
      const commands = await chrome.commands.getAll();
      setShortcut(commands.find((c) => c.name === 'open-panel')?.shortcut || '点击设置');
    };
    const sync = async () => {
      const data = await chrome.storage.local.get(['toolbarEnabled', 'disabledSites']);
      setEnabled(data.toolbarEnabled !== false);
      setSites(
        Array.isArray(data.disabledSites)
          ? data.disabledSites.filter((site) => typeof site === 'string')
          : [],
      );
    };
    const changed = (changes: Record<string, unknown>) => {
      if (changes.toolbarEnabled || changes.disabledSites) void sync();
    };
    void refresh();
    void sync();
    chrome.storage.local.onChanged.addListener(changed);
    window.addEventListener('focus', refresh);
    return () => {
      chrome.storage.local.onChanged.removeListener(changed);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  async function save(data: { toolbarEnabled?: boolean; disabledSites?: string[] }) {
    try {
      await chrome.storage.local.set(data);
      setError('');
      setEntry('');
    } catch {
      setError('保存失败，请重试。');
    }
  }
  async function openSites() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    setCurrent(hostName(tab?.url || ''));
    setEntry('');
    setError('');
    setManage(true);
  }
  function add(input: string) {
    const host = hostName(input);
    if (!host) return setError('请输入有效的域名或 HTTP(S) 网址。');
    if (sites.includes(host)) return setError('此网站已在列表中。');
    void save({ disabledSites: [host, ...sites] });
  }
  function shortcuts() {
    const scheme = navigator.userAgent.includes('Edg/') ? 'edge' : 'chrome';
    void chrome.tabs
      .create({ url: `${scheme}://extensions/shortcuts` })
      .catch(() => setError('请在浏览器的扩展程序 → 键盘快捷键中设置。'));
  }
  return (
    <>
      <h3>快捷操作</h3>
      <div className="group">
        <button onClick={shortcuts} title="在浏览器中修改快捷键">
          <Keyboard />
          唤起侧边栏
          <span className="space" />
          <kbd>{shortcut}</kbd>
        </button>
        <button role="switch" aria-checked={enabled} onClick={() => save({ toolbarEnabled: !enabled })}>
          <MessageCircleMore />
          显示划词工具栏
          <span className="space" />
          <span className="switch-track" />
        </button>
        <button onClick={openSites}>
          <Globe2 />
          禁用工具栏的网站
          <span className="space" />
          {sites.length > 0 && <small>{sites.length}</small>}
          <ChevronRight />
        </button>
      </div>
      {!manage && error && <p role="alert">{error}</p>}
      {manage && (
        <Modal
          title="禁用工具栏的网站"
          close={() => {
            setManage(false);
            setError('');
          }}
        >
          <p>按完整域名匹配，包含网页中的嵌套内容。移除后恢复显示。</p>
          {current && !sites.includes(current) && (
            <button className="soft wide" onClick={() => add(current)}>
              禁用当前网站：<span className="cut">{current}</span>
            </button>
          )}
          <form
            className="row site-input"
            onSubmit={(e) => {
              e.preventDefault();
              add(entry);
            }}
          >
            <input
              className="space"
              aria-label="网站域名"
              placeholder="输入域名或网址"
              value={entry}
              onChange={(e) => {
                setEntry(e.target.value);
                setError('');
              }}
            />
            <button className="primary" disabled={!entry.trim()}>
              添加
            </button>
          </form>
          {error && <p role="alert">{error}</p>}
          {sites.length === 0 && <small>暂未禁用任何网站</small>}
          {sites.map((host) => (
            <div className="row site-item" key={host}>
              <span className="space">{host}</span>
              <button
                aria-label={`移除 ${host}`}
                onClick={() => save({ disabledSites: sites.filter((s) => s !== host) })}
              >
                <Trash2 />
              </button>
            </div>
          ))}
        </Modal>
      )}
    </>
  );
}

type Feedback = { message: string; version: string; createdAt: string };
export function FeedbackSettings({ endpoint }: { endpoint?: string | null }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [items, setItems] = useState<Feedback[]>([]);
  const [expanded, setExpanded] = useState(false);
  async function show() {
    setStatus('');
    setExpanded(false);
    setOpen(true);
    const data = await chrome.storage.local.get('localFeedback');
    setItems(
      Array.isArray(data.localFeedback)
        ? data.localFeedback.filter(
            (item) => typeof item?.message === 'string' && typeof item?.createdAt === 'string',
          )
        : [],
    );
  }
  async function store(next: Feedback[]) {
    await chrome.storage.local.set({ localFeedback: next });
    setItems(next);
  }
  async function submit() {
    if (busy || !message.trim()) return;
    const item = {
      message: message.trim(),
      version: chrome.runtime.getManifest().version,
      createdAt: new Date().toISOString(),
    };
    setBusy(true);
    setStatus('');
    try {
      if (endpoint) {
        const url = new URL(endpoint);
        if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.search)
          throw Error();
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(item),
          credentials: 'omit',
          redirect: 'error',
          referrerPolicy: 'no-referrer',
          signal: AbortSignal.timeout(12000),
        });
        if (!res.ok) throw Error();
        setStatus('反馈已提交，谢谢你的建议。');
      } else {
        await store([item, ...items].slice(0, 30));
        setStatus('已保存到本机，尚未发送。可在本地记录中复制。');
      }
      setMessage('');
    } catch {
      setStatus(endpoint ? '提交失败，请稍后重试。' : '保存失败，请稍后重试。');
    } finally {
      setBusy(false);
    }
  }
  const close = () => {
    setOpen(false);
    setMessage('');
  };
  return (
    <>
      <button onClick={show}>
        <Mail />
        反馈问题
        <span className="space" />
        <ChevronRight />
      </button>
      {open && (
        <Modal title="反馈问题" close={close} busy={busy}>
          <p>
            描述你遇到的问题或建议。
            {endpoint ? '只提交反馈内容、扩展版本和时间。' : '暂未配置接收地址，反馈仅保存在本机。'}
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <textarea
              aria-label="反馈内容"
              placeholder="写下你的反馈…"
              maxLength={4000}
              value={message}
              disabled={busy}
              onChange={(e) => {
                setMessage(e.target.value);
                setStatus('');
              }}
            />
            {status && <p role="status">{status}</p>}
            <div className="row modal-actions">
              {items.length > 0 && (
                <button
                  type="button"
                  className="history-link"
                  aria-expanded={expanded}
                  onClick={() => setExpanded(!expanded)}
                >
                  本地记录 ({items.length})
                </button>
              )}
              <div className="space" />
              <button type="button" className="soft" onClick={close} disabled={busy}>
                取消
              </button>
              <button className="primary" disabled={!message.trim() || busy}>
                {busy ? '处理中…' : endpoint ? '提交' : '保存到本机'}
              </button>
            </div>
          </form>
          {expanded &&
            items.map((item) => (
              <div className="saved-feedback" key={item.createdAt}>
                <div className="row">
                  <small className="space">{new Date(item.createdAt).toLocaleString()}</small>
                  <button
                    aria-label="复制反馈"
                    onClick={() =>
                      navigator.clipboard.writeText(item.message).then(
                        () => setStatus('已复制。'),
                        () => setStatus('请手动复制。'),
                      )
                    }
                  >
                    <Copy />
                  </button>
                  <button
                    aria-label="删除反馈"
                    disabled={busy}
                    onClick={() =>
                      store(items.filter((i) => i !== item)).then(
                        () => setStatus('已删除。'),
                        () => setStatus('删除失败，请重试。'),
                      )
                    }
                  >
                    <Trash2 />
                  </button>
                </div>
                {item.message}
              </div>
            ))}
        </Modal>
      )}
    </>
  );
}
