import { selectionPrompts, selectionLimit, type SelectionRequest } from './selection';

// A side panel may mount after open() resolves. Deliver only once, to the requesting window.
const pendingSelections = new Map<number, SelectionRequest>();
chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return;
  if (
    msg?.type === 'takeSelection' &&
    sender.url?.split('#')[0] === chrome.runtime.getURL('panel.html')
  ) {
    const request = pendingSelections.get(msg.windowId);
    pendingSelections.delete(msg.windowId);
    respond(request || null);
    return;
  }
  const tab = sender.tab;
  if (
    msg?.type !== 'selection' ||
    !tab?.active ||
    !/^https?:/.test(sender.url || '') ||
    !Object.hasOwn(selectionPrompts, msg.action) ||
    typeof msg.text !== 'string' ||
    !msg.text.trim() ||
    msg.text.length > selectionLimit
  )
    return;
  const windowId = tab.windowId;
  // Do not await any other API before open(): it requires the click's user activation.
  chrome.sidePanel.open({ windowId }).then(
    () => {
      const item = { action: msg.action, text: msg.text };
      pendingSelections.set(windowId, item);
      setTimeout(() => {
        if (pendingSelections.get(windowId) === item) pendingSelections.delete(windowId);
      }, 15000);
      void chrome.runtime.sendMessage({ type: 'selectionReady', windowId }).catch(() => {});
      respond(true);
    },
    () => respond(false),
  );
  return true;
});
