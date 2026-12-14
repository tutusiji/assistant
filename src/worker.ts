import './selection-worker';
import { roles, type Action, type Command, type Frame, type Snapshot } from './shared';

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'open-panel' && tab?.windowId !== undefined) {
    void chrome.sidePanel.open({ windowId: tab.windowId });
  }
});
const dbg = chrome.debugger;
type Session = chrome.debugger.DebuggerSession;
type Target = { session: Session; contexts: Map<string, number> };
type Location = {
  session: Session;
  frameId: string;
  contextId: number;
  node?: number;
  role?: string;
  name?: string;
};
type AX = {
  nodeId: string;
  parentId?: string;
  ignored: boolean;
  backendDOMNodeId?: number;
  role?: { value: string };
  name?: { value: string };
  properties?: { name: string; value: { value: unknown } }[];
};
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
const safeURL = (url: string) => {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? u.origin + u.pathname.slice(0, 180) : u.protocol;
  } catch {
    return '未知来源';
  }
};
// Only fixed functions in an isolated extension bundle are callable. Arguments are data, never source.
function act(this: HTMLElement, a: Action) {
  if (
    !this.isConnected ||
    this.matches(':disabled,[aria-disabled=true]') ||
    !this.getClientRects().length
  )
    throw Error('元素已失效或不可见');
  if (
    this.matches('input[type=password],input[autocomplete*=password],input[autocomplete=one-time-code]')
  )
    throw Error('不支持操作密码和验证码');
  this.scrollIntoView({ block: 'center' });
  if (a.tool === 'click') {
    if (this.matches('input[type=file]')) throw Error('请使用文件按钮');
    this.click();
    return;
  }
  if (a.tool === 'upload' && a.file && this instanceof HTMLInputElement && this.type === 'file') {
    const dt = new DataTransfer();
    dt.items.add(
      new File([Uint8Array.from(atob(a.file.data), (c) => c.charCodeAt(0))], a.file.name, {
        type: a.file.type,
      }),
    );
    this.files = dt.files;
  } else if (
    a.tool === 'fill' &&
    typeof a.value === 'string' &&
    (this instanceof HTMLTextAreaElement ||
      (this instanceof HTMLInputElement &&
        ['text', 'search', 'email', 'tel', 'url', 'number'].includes(this.type)))
  ) {
    this.focus();
    const proto =
      this instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(this, a.value);
  } else throw Error('此控件不支持该操作');
  this.dispatchEvent(new Event('input', { bubbles: true }));
  this.dispatchEvent(new Event('change', { bubbles: true }));
}

class BrowserSession {
  targets = new Map<string, Target>();
  refs = new Map<string, Location>();
  pending = new Set<Promise<void>>();
  errors: string[] = [];
  constructor(
    readonly tabId: number,
    readonly invalidate: () => void,
  ) {}
  send(s: Session, method: string, params: Record<string, unknown> = {}): Promise<any> {
    return dbg.sendCommand(s, method, params);
  }
  register(session: Session) {
    this.targets.set(session.sessionId ?? '', { session, contexts: new Map() });
    const ready = Promise.all([
      this.send(session, 'Target.setAutoAttach', {
        autoAttach: true,
        waitForDebuggerOnStart: false,
        flatten: true,
        filter: [{ type: 'iframe', exclude: false }, { exclude: true }],
      }),
      this.send(session, 'Runtime.enable'),
      this.send(session, 'Page.enable'),
      this.send(session, 'Accessibility.enable'),
    ])
      .then(() => {})
      .catch((e) => {
        this.errors.push(String(e));
      })
      .finally(() => this.pending.delete(ready));
    this.pending.add(ready);
  }
  event(s: Session, method: string, p: any) {
    const t = this.targets.get(s.sessionId ?? '');
    if (!t) return;
    if (method === 'Target.attachedToTarget' && p.targetInfo.type === 'iframe')
      this.register({ tabId: this.tabId, sessionId: p.sessionId });
    if (method === 'Runtime.executionContextCreated') {
      const c = p.context;
      if (c.auxData?.isDefault && c.auxData.frameId) t.contexts.set(c.auxData.frameId, c.id);
    }
    if (method === 'Runtime.executionContextDestroyed') {
      for (const [id, c] of t.contexts)
        if (c === p.executionContextId) {
          t.contexts.delete(id);
          this.expire();
        }
    }
    if (method === 'Runtime.executionContextsCleared') {
      t.contexts.clear();
      this.expire();
    }
    if (method === 'Target.detachedFromTarget') {
      this.targets.delete(p.sessionId);
      this.expire();
    }
    if (
      method === 'Page.frameNavigated' ||
      method === 'Page.frameDetached' ||
      method === 'Page.navigatedWithinDocument'
    )
      this.expire();
  }
  expire() {
    if (this.refs.size) {
      this.refs.clear();
      this.invalidate();
    }
  }
  async snapshot(): Promise<Snapshot> {
    this.refs.clear();
    for (let i = 0; i < 10; i++) {
      await Promise.all([...this.pending]);
      await delay(55);
      if (!this.pending.size) break;
    }
    const frames: Frame[] = [];
    const ids = new Map<string, string>();
    const nonce = crypto.randomUUID().slice(0, 8);
    const label = (id: string) => {
      if (!ids.has(id)) ids.set(id, `@${nonce}_f${ids.size + 1}`);
      return ids.get(id)!;
    };
    for (const { session, contexts } of [...this.targets.values()]) {
      let tree;
      try {
        tree = (await this.send(session, 'Page.getFrameTree')).frameTree;
      } catch {
        continue;
      }
      const visit = async (branch: any) => {
        const { id, url, parentId } = branch.frame,
          contextId = contexts.get(id);
        if (contextId !== undefined && frames.length < 40) {
          const f: Frame = {
            id: label(id),
            url: safeURL(url),
            parent: parentId ? label(parentId) : undefined,
            remote: !!session.sessionId,
            text: '',
            elements: [],
          };
          frames.push(f);
          const where = { session, frameId: id, contextId };
          try {
            const { nodes }: { nodes: AX[] } = await this.send(session, 'Accessibility.getFullAXTree', {
              frameId: id,
            });
            this.refs.set(f.id, where);
            const byId = new Map(nodes.map((n) => [n.nodeId, n]));
            const insideField = (node: AX) => {
              let parent = node.parentId;
              while (parent) {
                const ancestor = byId.get(parent);
                if (!ancestor) break;
                if (
                  ['textbox', 'searchbox', 'combobox', 'spinbutton'].includes(ancestor.role?.value || '')
                )
                  return true;
                parent = ancestor.parentId;
              }
              return false;
            };
            for (const n of nodes) {
              if (n.ignored) continue;
              const role = n.role?.value || '',
                name = String(n.name?.value || '').trim();
              if (role === 'StaticText' && !insideField(n) && name && f.text.length < 12000)
                f.text += (name + '\n').slice(0, 12000 - f.text.length);
              if (
                !roles.has(role) ||
                !n.backendDOMNodeId ||
                f.elements.length >= 100 ||
                n.properties?.some((p) => p.name === 'disabled' && p.value.value)
              )
                continue;
              const ref = `${f.id}_e${f.elements.length + 1}`;
              this.refs.set(ref, { ...where, node: n.backendDOMNodeId, role, name });
              f.elements.push({ ref, role, name: name.slice(0, 120) });
            }
            // Chromium reports native file choosers as buttons. Never offer a file to a generic button.
            await Promise.all(
              f.elements
                .filter((e) => e.role === 'button')
                .map(async (el) => {
                  const backendNodeId = this.refs.get(el.ref)?.node;
                  if (!backendNodeId) return;
                  const details = await this.send(session, 'DOM.describeNode', {
                    backendNodeId,
                    depth: 0,
                  }).catch(() => null);
                  const node = details?.node;
                  if (
                    node?.localName === 'input' &&
                    node.attributes?.some(
                      (key: string, i: number, list: string[]) =>
                        i % 2 === 0 && key === 'type' && list[i + 1].toLowerCase() === 'file',
                    )
                  )
                    el.file = true;
                }),
            );
          } catch {
            f.error = '未能读取此框架，请等页面加载后重试';
          }
        }
        for (const child of branch.childFrames ?? []) await visit(child);
      };
      await visit(tree);
    }
    if (!frames.length) throw Error(this.errors[0] || '没有可读取的页面，请等待加载后重试');
    if (!frames.some((f) => this.refs.has(f.id))) throw Error('页面发生变化，请重新读取');
    return { tabId: this.tabId, frames };
  }
  async execute(a: Action) {
    const loc = this.refs.get(a.ref);
    const stale = '页面或目标已变化，请重新读取';
    if (!loc) throw Error(stale);
    const { session: s, frameId, contextId, node } = loc;
    if (this.targets.get(s.sessionId ?? '')?.contexts.get(frameId) !== contextId) throw Error(stale);
    if (a.tool === 'scroll' && !node) {
      await this.send(s, 'Runtime.evaluate', {
        contextId,
        expression:
          a.value === 'up' ? 'window.scrollBy(0,-innerHeight*.8)' : 'window.scrollBy(0,innerHeight*.8)',
      });
    } else {
      if (!node) throw Error(stale);
      const { nodes } = await this.send(s, 'Accessibility.getPartialAXTree', {
        backendNodeId: node,
        fetchRelatives: false,
      });
      const ax = nodes[0];
      if (
        !ax ||
        ax.ignored ||
        ax.role?.value !== loc.role ||
        String(ax.name?.value || '').trim() !== loc.name
      )
        throw Error(stale);
      const { object } = await this.send(s, 'DOM.resolveNode', {
        backendNodeId: node,
        executionContextId: contextId,
      });
      try {
        if (!this.refs.has(a.ref)) throw Error(stale);
        const r = await this.send(s, 'Runtime.callFunctionOn', {
          objectId: object.objectId,
          functionDeclaration: act.toString(),
          arguments: [{ value: a }],
          userGesture: true,
        });
        if (r.exceptionDetails)
          throw Error(r.exceptionDetails.exception?.description?.split('\n')[0] || '操作失败');
      } finally {
        await this.send(s, 'Runtime.releaseObject', { objectId: object.objectId }).catch(() => {});
      }
    }
    this.refs.clear();
  }
}
const sessions = new Map<number, BrowserSession>();
dbg.onEvent.addListener((s, m, p) => {
  if (s.tabId != null) sessions.get(s.tabId)?.event(s, m, p);
});
dbg.onDetach.addListener((s) => {
  if (s.tabId != null) {
    sessions.get(s.tabId)?.expire();
    sessions.delete(s.tabId);
  }
});
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'panel' || port.sender?.url?.split('#')[0] !== chrome.runtime.getURL('panel.html'))
    return;
  let current: BrowserSession | undefined,
    closed = false,
    busy = false;
  const release = async () => {
    const old = current;
    current = undefined;
    if (old && sessions.get(old.tabId) === old) {
      sessions.delete(old.tabId);
      await dbg.detach({ tabId: old.tabId }).catch(() => {});
    }
  };
  const run = async (a: Command) => {
    if (a.tool === 'release') return release();
    if (a.tool === 'snapshot') {
      if (current?.tabId !== a.tabId || sessions.get(a.tabId) !== current) {
        await release();
        const tab = await chrome.tabs.get(a.tabId);
        if (!tab.active || !/^https?:/.test(tab.url ?? ''))
          throw Error('请先切换到普通 HTTP / HTTPS 网页');
        if (sessions.has(a.tabId)) throw Error('其他面板正在使用此网页');
        const s = { tabId: a.tabId };
        await dbg.attach(s, '1.3');
        current = new BrowserSession(a.tabId, () => {
          if (!closed) port.postMessage({ expired: true });
        });
        sessions.set(a.tabId, current);
        if (closed) return release();
        current.register(s);
      }
      return current.snapshot();
    }
    if (
      !current ||
      sessions.get(current.tabId) !== current ||
      !(await chrome.tabs.get(current.tabId)).active
    )
      throw Error('请重新读取当前标签页');
    return current.execute(a as Action);
  };
  port.onMessage.addListener(async ({ id, command }) => {
    if (busy && command.tool === 'release') {
      await release();
      if (!closed) port.postMessage({ id });
      return;
    }
    if (busy) {
      port.postMessage({ id, error: '请等待当前操作完成' });
      return;
    }
    busy = true;
    try {
      const result = await run(command);
      if (!closed) port.postMessage({ id, result });
    } catch (e) {
      if (!closed) port.postMessage({ id, error: String(e) });
    } finally {
      busy = false;
      if (closed) await release();
    }
  });
  port.onDisconnect.addListener(() => {
    closed = true;
    void release();
  });
});
