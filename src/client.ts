import type { Command, Snapshot, Action } from './shared';
let connection: chrome.runtime.Port | undefined;
const jobs = new Map<string, { resolve: (v: Snapshot) => void; reject: (e: Error) => void }>();
export const events = new EventTarget();
export function run(command: Command) {
  if (!connection) {
    connection = chrome.runtime.connect({ name: 'panel' });
    connection.onDisconnect.addListener(() => {
      connection = undefined;
      for (const job of jobs.values()) job.reject(Error('连接已释放，请重试'));
      jobs.clear();
      events.dispatchEvent(new Event('expired'));
    });
    connection.onMessage.addListener((m) => {
      if (m.expired) {
        events.dispatchEvent(new Event('expired'));
        return;
      }
      const job = jobs.get(m.id);
      jobs.delete(m.id);
      if (m.error) job?.reject(Error(m.error));
      else job?.resolve(m.result);
    });
  }
  return new Promise<Snapshot>((resolve, reject) => {
    const id = crypto.randomUUID();
    jobs.set(id, { resolve, reject });
    connection!.postMessage({ command, id });
  });
}
export function suggestion(text: string): Action | undefined {
  try {
    const a = JSON.parse(text.trim().split('\n').at(-1)!);
    if (
      typeof a.ref === 'string' &&
      (a.tool === 'click' || (a.tool === 'fill' && typeof a.value === 'string'))
    )
      return { tool: a.tool, ref: a.ref, value: a.value };
  } catch {
    /* standard prose */
  }
}
export function pick(upload = false): Promise<File | undefined> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    if (!upload) input.accept = '.txt,.md,.csv,.json,.log,.xml,.ts,.js,.py,.html,.yaml,.yml';
    input.onchange = () => resolve(input.files?.[0]);
    input.oncancel = () => resolve(undefined);
    input.click();
  });
}
export async function encodeFile(file: File) {
  if (file.size > 2 * 1024 * 1024) throw Error('网页上传上限为 2 MB');
  const bytes = new Uint8Array(await file.arrayBuffer());
  let str = '';
  for (let i = 0; i < bytes.length; i += 8192)
    str += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return { name: file.name, type: file.type, data: btoa(str) };
}
