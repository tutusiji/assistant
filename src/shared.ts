export type ElementRef = { ref: string; role: string; name: string; file?: boolean };
export type Frame = {
  id: string;
  url: string;
  parent?: string;
  remote: boolean;
  text: string;
  elements: ElementRef[];
  error?: string;
};
export type Snapshot = { tabId: number; frames: Frame[] };
export type Action = {
  tool: 'click' | 'fill' | 'upload' | 'scroll';
  ref: string;
  value?: string;
  file?: { name: string; type: string; data: string };
};
export type Command = Action | { tool: 'snapshot' | 'release'; tabId: number };
export const roles = new Set([
  'button',
  'link',
  'textbox',
  'searchbox',
  'checkbox',
  'radio',
  'combobox',
  'menuitem',
  'tab',
  'switch',
  'option',
  'spinbutton',
]);
export function context(frames: Frame[]) {
  return frames
    .map(
      (f) =>
        `[${f.id} ${f.url}]\n${f.text}\n${f.elements.map((e) => `${e.ref} ${e.role} ${e.name}`).join('\n')}`,
    )
    .join('\n\n');
}
