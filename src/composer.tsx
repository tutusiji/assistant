import { useEffect, useState } from 'react';
import {
  AtSign,
  BookOpenText,
  Check,
  ChevronDown,
  FileText,
  Globe2,
  Layers3,
  ListChecks,
  Languages,
  MessageSquareText,
  Paperclip,
  ShieldCheck,
  ShieldQuestion,
  ArrowUp,
  Square,
  X,
} from 'lucide-react';
import { skills } from './intent';
import { isDeepSeek, type Profile } from './model';
export type Menu = 'translate' | 'history' | 'pages' | 'skills' | 'access' | 'models' | null;
export type PageChoice = { id: number; title: string; url: string };
export type Permission = 'ask' | 'full';
const icons = [FileText, ListChecks, Languages, Layers3, MessageSquareText];
export function Composer({
  input,
  change,
  menu,
  setMenu,
  reference,
  removeRef,
  quote,
  removeQuote,
  choose,
  preview,
  file,
  removeFile,
  pickFile,
  permission,
  setPermission,
  model,
  profiles,
  selectModel,
  settings,
  send,
  busy,
  stop,
  replyLength,
  setLength,
  attached,
  release,
}: {
  input: string;
  change: (value: string) => void;
  menu: Menu;
  setMenu: (m: Menu) => void;
  reference: string;
  removeRef: () => void;
  quote: string;
  removeQuote: () => void;
  choose: (tab: PageChoice) => void;
  preview: () => void;
  file?: string;
  removeFile: () => void;
  pickFile: () => void;
  permission: Permission;
  setPermission: (p: Permission) => void;
  model: Profile;
  profiles: Profile[];
  selectModel: (i: number) => void;
  settings: () => void;
  send: (text: string) => void;
  busy: boolean;
  stop: () => void;
  replyLength: number;
  setLength: (n: number) => void;
  attached: boolean;
  release: () => void;
}) {
  const [pages, setPages] = useState<PageChoice[]>([]);
  const trigger = input.match(/(?:^|(?<=[\s\u4e00-\u9fff]))([@/])([^\s/@]*)$/);
  const query = trigger?.[2].toLowerCase() || '';
  const strip = () => {
    if (trigger) change(input.slice(0, trigger.index).trimEnd());
  };
  useEffect(() => {
    if (menu !== 'pages') return;
    void chrome.tabs
      .query({ currentWindow: true })
      .then((rows) =>
        setPages(
          rows
            .filter((t) => t.id && /^https?:/.test(t.url || ''))
            .map((t) => ({ id: t.id!, title: t.title || '未命名网页', url: t.url! })),
        ),
      );
  }, [menu]);
  const options = pages.filter((t) =>
    (t.title + ' ' + new URL(t.url).hostname).toLowerCase().includes(query),
  );
  const filtered = skills.filter((s) => s.title.includes(query));
  const toggle = (m: Menu) => setMenu(menu === m ? null : m);
  const select = (p: PageChoice) => {
    strip();
    setMenu(null);
    choose(p);
  };
  function command(prompt: string) {
    setMenu(null);
    const suffix = trigger ? input.slice(0, trigger.index).trim() : input.trim();
    change('');
    send(suffix && prompt !== '预览当前网页' ? `${prompt} ${suffix}` : prompt);
  }
  function submit() {
    if (menu === 'pages' && trigger) {
      if (options[0]) select(options[0]);
      return;
    }
    if (menu === 'skills' && trigger) {
      if (filtered[0]) command(filtered[0].prompt);
      return;
    }
    setMenu(null);
    send(input);
  }
  return (
    <footer>
      {attached && (
        <div className="attached">
          <button onClick={preview}>
            <Globe2 />
            网页详情
          </button>
          <button onClick={release} disabled={busy}>
            释放
          </button>
        </div>
      )}
      <div className="composer" data-pop>
        {menu === 'pages' && (
          <div className="pop above">
            <small>标签页</small>
            {options.map((t) => (
              <button key={t.id} onClick={() => select(t)}>
                <Globe2 />
                <span className="cut space">{t.title}</span>
                <small className="cut hostname">{new URL(t.url).hostname}</small>
              </button>
            ))}
            {!options.length && <p>没有可选的普通网页</p>}
            <hr />
            <button
              onClick={() => {
                strip();
                setMenu(null);
                preview();
              }}
            >
              <Layers3 />
              预览网页与框架
            </button>
          </div>
        )}
        {menu === 'skills' && (
          <div className="pop above">
            <small>技能与命令</small>
            {filtered.map((s) => {
              const Icon = icons[skills.indexOf(s)];
              return (
                <button key={s.title} onClick={() => command(s.prompt)}>
                  <Icon />
                  {s.title}
                  <small className="cut space">{s.prompt}</small>
                </button>
              );
            })}
            {!filtered.length && <p>没有匹配的命令</p>}
          </div>
        )}
        {menu === 'access' && (
          <div className="pop above compact access">
            {(['ask', 'full'] as const).map((p) => (
              <button
                key={p}
                onClick={() => {
                  setPermission(p);
                  setMenu(null);
                }}
                className={permission === p ? 'chosen' : ''}
              >
                {p === 'ask' ? <ShieldQuestion /> : <ShieldCheck />}
                <span className="space">
                  {p === 'ask' ? '需要审批' : '完全授权'}
                  <small>
                    {p === 'ask'
                      ? '潜在风险操作需先征求你的同意'
                      : '不再询问，直接执行你发起的点击、填写和滚动'}
                  </small>
                </span>
                {permission === p && <Check />}
              </button>
            ))}
          </div>
        )}
        {menu === 'models' && (
          <div className="pop above compact models">
            {profiles.map((p, i) => (
              <button
                key={i}
                className={p === model ? 'chosen' : ''}
                onClick={() => {
                  selectModel(i);
                  setMenu(null);
                }}
              >
                <span className="space">
                  {p.model}
                  <small>
                    {p.protocol} · {isDeepSeek(p.base) ? 'DeepSeek 公网' : new URL(p.base).host}
                  </small>
                </span>
                {p === model && <Check />}
              </button>
            ))}
            <hr />
            <label className="row">
              回复长度
              <select value={replyLength} onChange={(e) => setLength(+e.target.value)}>
                <option value={1024}>精简</option>
                <option value={2048}>标准</option>
                <option value={4096}>详细</option>
              </select>
            </label>
            <button onClick={settings}>模型设置</button>
          </div>
        )}
        {(reference || file || quote) && (
          <div className="row chips">
            {quote && (
              <button
                className="selection-chip"
                aria-label="移除选文"
                title={quote.slice(0, 500)}
                onClick={removeQuote}
              >
                <img src="icon32.png" width="17" height="17" alt="" />
                <span className="cut">“{quote.slice(0, 120)}”</span>
                <X />
              </button>
            )}
            {reference && (
              <button onClick={removeRef}>
                <Globe2 />
                <span className="cut">{reference}</span>
                <X />
              </button>
            )}
            {file && (
              <button onClick={removeFile}>
                <FileText />
                <span className="cut">{file}</span>
                <X />
              </button>
            )}
          </div>
        )}
        <textarea
          aria-label="消息"
          readOnly={busy}
          rows={2}
          placeholder="输入消息，按 @ 选择标签页，或按 / 调用技能"
          value={input}
          onChange={(e) => {
            const v = e.target.value;
            change(v);
            const key = v.match(/(?:^|(?<=[\s\u4e00-\u9fff]))([@/])[^\s/@]*$/)?.[1];
            setMenu(key === '@' ? 'pages' : key === '/' ? 'skills' : null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (!busy) submit();
            }
          }}
        />
        <div className="row tools">
          <button title="选择标签页" disabled={busy} onClick={() => toggle('pages')}>
            <AtSign />
          </button>
          <button title="技能与命令" disabled={busy} onClick={() => toggle('skills')}>
            <BookOpenText />
          </button>
          <button title="添加文件" disabled={busy} onClick={pickFile}>
            <Paperclip />
          </button>
          <button
            title="操作权限"
            aria-label="操作权限"
            disabled={busy}
            className={permission === 'full' ? 'shield full' : 'shield'}
            onClick={() => toggle('access')}
          >
            {permission === 'ask' ? (
              <ShieldQuestion />
            ) : (
              <>
                <ShieldCheck />
                <span>完全授权</span>
                <ChevronDown />
              </>
            )}
          </button>
          <div className="space" />
          <button
            className="model"
            disabled={busy}
            aria-label="选择模型"
            title={model.model + ' · ' + new URL(model.base).host}
            onClick={() => toggle('models')}
          >
            <i className={isDeepSeek(model.base) ? 'public' : ''} />
            <span className="cut">{model.model === 'deepseek-flash' ? 'Flash' : model.model}</span>
            <ChevronDown />
          </button>
          {busy ? (
            <button title="停止" className="send" onClick={stop}>
              <Square />
            </button>
          ) : (
            <button title="发送" className="send" disabled={!input.trim()} onClick={submit}>
              <ArrowUp />
            </button>
          )}
        </div>
      </div>
    </footer>
  );
}
