import mermaid from 'mermaid';

// Runs only in the network-restricted extension sandbox, never in the panel.
mermaid.initialize({
  startOnLoad: false,
  securityLevel: 'strict',
  suppressErrorRendering: true,
  htmlLabels: false,
  maxTextSize: 30000,
  maxEdges: 500,
  flowchart: { padding: 8, nodeSpacing: 24, rankSpacing: 28 },
  fontFamily: 'Segoe UI, Microsoft YaHei, sans-serif',
});

let sequence = 0;
window.addEventListener('message', async ({ source, data, ports }) => {
  const port = ports[0];
  if (source !== parent || !port || typeof data !== 'string') return;
  try {
    const { svg } = await mermaid.render(`diagram-${++sequence}`, data);
    port.postMessage(svg);
  } catch {
    port.postMessage(null);
  } finally {
    port.close();
  }
});
