import { useEffect, useState } from 'react';

// Share one renderer across the conversation. Each request has its own reply port.
let renderer: Promise<Window> | undefined;
function loadRenderer() {
  return (renderer ??= new Promise<Window>((resolve) => {
    const frame = document.createElement('iframe');
    frame.src = 'diagram.html';
    frame.title = 'Mermaid 绘图';
    frame.style.cssText = 'position:fixed;left:-2000px;width:1024px;height:768px;visibility:hidden';
    frame.onload = () => resolve(frame.contentWindow!);
    document.body.append(frame);
  }));
}

export function useDiagram(source: string | null) {
  const [result, setResult] = useState<{ source: string; url: string | null }>();
  useEffect(() => {
    if (source === null) return;
    if (!source.trim() || source.length > 30000) {
      setResult({ source, url: null });
      return;
    }
    const { port1, port2 } = new MessageChannel();
    let active = true;
    let url: string | null = null;
    const finish = (svg?: string) => {
      active = false;
      clearTimeout(timeout);
      port1.close();
      // Use an image, never insert model-generated markup into the extension DOM.
      if (typeof svg === 'string')
        url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      setResult({ source, url });
    };
    const timeout = window.setTimeout(finish, 15000);
    port1.onmessage = ({ data }) => finish(data);
    void loadRenderer().then((frame) => {
      if (active) frame.postMessage(source, '*', [port2]);
    });
    return () => {
      active = false;
      clearTimeout(timeout);
      port1.close();
      if (url) URL.revokeObjectURL(url);
    };
  }, [source]);
  return result?.source === source ? result?.url : undefined;
}

export function DiagramImage({ url, onError }: { url: string; onError: () => void }) {
  const [zoom, setZoom] = useState(false);
  return (
    <div className="md-diagram" tabIndex={0}>
      <button
        className={zoom ? 'zoom' : ''}
        title={zoom ? '适应宽度' : '放大图表'}
        onClick={() => setZoom(!zoom)}
      >
        <img src={url} alt="Mermaid 图表" onError={onError} />
      </button>
    </div>
  );
}
