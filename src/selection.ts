export const selectionPrompts = {
  ask: '',
  explain: '请用通俗的语言解释这段选文，必要时举例。',
  summarize: '请总结这段选文，列出核心要点。',
  translate: '请翻译这段选文。非中文译为中文，中文译为英文，保留原文格式。',
};
export type SelectionRequest = { action: keyof typeof selectionPrompts; text: string };
export const selectionLimit = 75000;
