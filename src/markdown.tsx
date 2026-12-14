import {
  Component,
  createContext,
  memo,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkBreaks from 'remark-breaks';
import rehypeKatex from 'rehype-katex';
import rehypeHighlight from 'rehype-highlight';
import GithubSlugger from 'github-slugger';
import { toString } from 'hast-util-to-string';
import { visit } from 'unist-util-visit';
import type { Root } from 'hast';
import { Check, Copy, Image as ImageIcon } from 'lucide-react';
import 'katex/dist/katex.min.css';
import './markdown.css';
import { DiagramImage, useDiagram } from './diagram-view';

const Streaming = createContext(false);

// Each reply is a separate document, including when two answers use the same footnote.
function scopeAnchors(prefix: string) {
  return (tree: Root) => {
    const slugger = new GithubSlugger();
    visit(tree, 'element', (el) => {
      const p = el.properties;
      if (/^h[1-6]$/.test(el.tagName) && !p.id) p.id = slugger.slug(toString(el));
      if (p.id) p.id = prefix + p.id;
      if (p.ariaDescribedBy) p.ariaDescribedBy = [prefix + 'footnote-label'];
      if (typeof p.href === 'string' && p.href.startsWith('#')) {
        const hash = p.href.slice(1);
        // remark encodes non-ASCII footnote IDs, whereas heading IDs contain literal text.
        p.href =
          '#' + prefix + (hash.startsWith('user-content-fn') ? encodeURIComponent(hash) : hash);
      }
    });
  };
}

const CodeBlock: Components['pre'] = ({ node, children }) => {
  const code = useRef<HTMLPreElement>(null);
  const [status, setStatus] = useState('复制代码');
  const timer = useRef<number>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const child = node?.children[0];
  const classes = child?.type === 'element' ? child.properties.className : [];
  const language = String(classes).match(/language-([^,\s]+)/)?.[1] || 'text';
  const streaming = useContext(Streaming);
  const mermaid = language.toLowerCase() === 'mermaid';
  const source = mermaid && child ? toString(child).replace(/\n$/, '') : '';
  const url = useDiagram(mermaid && !streaming ? source : null);
  const [showSource, setShowSource] = useState(false);
  const [failedUrl, setFailedUrl] = useState<string>();
  const failed = url === null || (url && failedUrl === url);
  async function copy() {
    try {
      await navigator.clipboard.writeText(
        mermaid ? source : (code.current?.textContent || '').replace(/\n$/, ''),
      );
      setStatus('已复制');
    } catch {
      setStatus('请手动复制');
    }
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setStatus('复制代码'), 1800);
  }
  return (
    <div className="md-code">
      <div className="md-toolbar">
        <span className="cut">{language}</span>
        {url && !failed && (
          <button onClick={() => setShowSource(!showSource)}>{showSource ? '图表' : '源码'}</button>
        )}
        <button onClick={copy} aria-live="polite">
          {status === '已复制' ? <Check /> : <Copy />}
          {status}
        </button>
      </div>
      {failed && <div className="md-diagram-note">无法绘制图表，已显示源码</div>}
      {!mermaid || failed || showSource || streaming ? (
        <pre ref={code} tabIndex={0}>
          {children}
        </pre>
      ) : url ? (
        <DiagramImage url={url} onError={() => setFailedUrl(url)} />
      ) : (
        <div className="md-diagram-note" role="status">
          正在绘制图表…
        </div>
      )}
    </div>
  );
};

function RemoteImage({ url, alt }: { url: string; alt: string }) {
  const [state, setState] = useState<'idle' | 'load' | 'failed'>('idle');
  if (state === 'load')
    return (
      <img src={url} alt={alt} referrerPolicy="no-referrer" onError={() => setState('failed')} />
    );
  return (
    <button className="md-image" onClick={() => setState('load')} title={url}>
      <ImageIcon />
      {state === 'failed' ? '重试' : '加载图片'} · {alt || new URL(url).hostname}
    </button>
  );
}

const components: Components = {
  pre: CodeBlock,
  table: ({ children }) => (
    <div className="md-table" tabIndex={0}>
      <table>{children}</table>
    </div>
  ),
  img: ({ src, alt }) =>
    typeof src === 'string' && /^https?:\/\//i.test(src) && URL.canParse(src) ? (
      <RemoteImage key={src} url={src} alt={alt || ''} />
    ) : (
      <span>{alt}</span>
    ),
  a: ({ node, href, children, ...attrs }) => {
    if (href?.startsWith('#'))
      return (
        <a {...attrs} href={href}>
          {children}
        </a>
      );
    if (!href || !/^(https?:\/\/|mailto:)/i.test(href) || !URL.canParse(href))
      return <span>{children}</span>;
    return (
      <a href={href} title={attrs.title || href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  },
};

// Malformed model output should never take the composer or the rest of the history down.
class MarkdownBoundary extends Component<{ text: string; children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.text : this.props.children;
  }
}

export const MarkdownReply = memo(function MarkdownReply({
  text,
  streaming,
}: {
  text: string;
  streaming: boolean;
}) {
  const prefix = `reply-${useId()}-`;
  return (
    <Streaming.Provider value={streaming}>
      <MarkdownBoundary text={text}>
        <div className="markdown">
          <Markdown
            components={components}
            remarkPlugins={[remarkGfm, remarkMath, remarkBreaks]}
            remarkRehypeOptions={{ footnoteLabel: '注释', footnoteBackLabel: '返回正文' }}
            rehypePlugins={[
              [scopeAnchors, prefix],
              [rehypeKatex, { trust: false, maxSize: 20, maxExpand: 500 }],
              rehypeHighlight,
            ]}
          >
            {text}
          </Markdown>
        </div>
      </MarkdownBoundary>
    </Streaming.Provider>
  );
});
