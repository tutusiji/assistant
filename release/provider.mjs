// Node 22+; no dependency on an Electron renderer or a public registry.
export async function connectBrowser({ address, secret }) {
  if (!/^ws:\/\/127\.0\.0\.1:\d+\/panel$/.test(address)) throw Error('Invalid bridge address');
  const ws = new WebSocket(address.replace(/panel$/, 'agent'));
  const pending = new Map();
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(Error('pair_timeout'));
      ws.close();
    }, 6000);
    ws.onopen = () => ws.send(JSON.stringify({ type: 'pair', secret }));
    ws.onerror = () => reject(Error('bridge_unavailable'));
    ws.onclose = () => {
      clearTimeout(timer);
      reject(Error('pair_failed'));
      for (const job of pending.values()) job.reject(Error('disconnected'));
      pending.clear();
    };
    ws.onmessage = ({ data }) => {
      const m = JSON.parse(data);
      if (m.type === 'ready') {
        clearTimeout(timer);
        resolve();
        return;
      }
      const job = pending.get(m.id);
      if (!job) return;
      pending.delete(m.id);
      if (m.error) job.reject(Error(m.error));
      else job.resolve(m.data);
    };
  });
  await ready;
  return {
    call(tool, { ref, value } = {}) {
      return new Promise((resolve, reject) => {
        if (ws.readyState !== 1) return reject(Error('disconnected'));
        const id = crypto.randomUUID();
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ type: 'call', id, tool, ref, value }));
      });
    },
    close: () => ws.close(),
  };
}
