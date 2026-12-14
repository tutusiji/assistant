import { randomBytes, randomUUID } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { createServer } from 'node:http';

// One bridge process belongs to a single desktop agent and a single panel.
const secret = randomBytes(32).toString('base64url');
const server = createServer((_, res) => res.writeHead(404).end());
const wss = new WebSocketServer({ noServer: true, maxPayload: 512 * 1024, perMessageDeflate: false });
let panel, agent, pending;
const send = (s, m) => {
  if (s?.readyState === 1) s.send(JSON.stringify(m));
};
const finish = (body) => {
  if (!pending) return;
  clearTimeout(pending.timer);
  send(agent, { type: 'result', id: pending.id, ...body });
  pending = null;
};
server.on('upgrade', (req, socket, head) => {
  const origin = req.headers.origin;
  const role =
    req.url === '/panel' && /^chrome-extension:\/\/[a-p]{32}$/.test(origin)
      ? 'panel'
      : req.url === '/agent' && !origin
        ? 'agent'
        : null;
  if (!role || req.headers.host !== `127.0.0.1:${server.address().port}`) return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => {
    let paired = false;
    const timer = setTimeout(() => ws.terminate(), 5000);
    ws.on('error', () => ws.terminate());
    ws.on('close', () => {
      clearTimeout(timer);
      if (ws === panel) {
        panel = null;
        finish({ error: 'panel_disconnected' });
      }
      if (ws === agent) {
        agent = null;
        if (pending) send(panel, { type: 'cancel', id: pending.callId });
        finish({ error: 'agent_disconnected' });
      }
    });
    ws.on('message', (data) => {
      let m;
      try {
        m = JSON.parse(data.toString());
      } catch {
        return ws.close(1008);
      }
      if (!m || typeof m !== 'object') return ws.close(1008);
      if (!paired) {
        if (m.type !== 'pair' || m.secret !== secret || (role === 'panel' ? panel : agent))
          return ws.close(1008);
        if (role === 'panel') panel = ws;
        else agent = ws;
        clearTimeout(timer);
        paired = true;
        return send(ws, { type: 'ready' });
      }
      if (role === 'panel') {
        if (m.type === 'result' && pending && m.id === pending.callId)
          finish({ data: m.data, error: m.error });
        return;
      }
      const fail = (error) => send(ws, { type: 'result', id: m.id, error });
      if (
        m.type !== 'call' ||
        typeof m.id !== 'string' ||
        m.id.length > 64 ||
        !['snapshot', 'click', 'fill', 'scroll'].includes(m.tool)
      )
        return fail('invalid_tool');
      if (!panel) return fail('panel_disconnected');
      if (pending) return fail('busy');
      if (m.tool !== 'snapshot' && (typeof m.ref !== 'string' || m.ref.length > 64))
        return fail('invalid_ref');
      if (
        (m.tool === 'fill' && typeof m.value !== 'string') ||
        (m.value != null && (typeof m.value !== 'string' || m.value.length > 4000))
      )
        return fail('invalid_value');
      const callId = randomUUID();
      pending = {
        id: m.id,
        callId,
        timer: setTimeout(() => {
          send(panel, { type: 'cancel', id: callId });
          finish({ error: 'timeout' });
        }, 90000),
      };
      send(panel, { type: 'request', id: callId, tool: m.tool, ref: m.ref, value: m.value });
    });
  });
});
server.listen(Number(process.env.TIANSI_PORT || 0), '127.0.0.1', () => {
  console.log(JSON.stringify({ address: `ws://127.0.0.1:${server.address().port}/panel`, secret }));
});
