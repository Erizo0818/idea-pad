// Every fixed text the panel shows, in Chinese and in English.

export type Lang = 'zh' | 'en'

/** `locale` is a BCP-47 tag such as `zh-CN` or `en-SG`. Every language but Chinese gets English. */
export function resolveLang(locale: string | null | undefined): Lang {
  return /^zh(?:[-_]|$)/i.test(locale ?? '') ? 'zh' : 'en'
}

const zh = {
  htmlLang: 'zh-CN',
  area: '区域',
  prompt: '提示词',
  canvas: '画板',
  canvasPlanned: '画板还没有实现，这里是为它预留的区域。',

  history: '历史',
  historyTitle: '查看已保存的提示词',
  back: '返回',
  backTitle: '返回编辑区',
  fresh: '新建提示词',
  edit: '编辑',
  preview: '预览',
  save: '保存',
  saveTitle: '保存到历史',
  copy: '复制',
  copyTitle: '复制 Markdown 源文本',
  retry: '重试',

  placeholder: '在这里写提示词，支持 Markdown。内容会自动保存。',
  previewEmpty: '还没有内容可以预览。',
  historyEmpty: '还没有保存过提示词。',
  opened: '正在编辑',

  statusPending: '正在自动保存…',
  statusDraft: '草稿已自动保存',
  statusSaved: '已保存到历史',
  statusHeld: '内容为空，历史保留原文',
  statusAdded: '上一条草稿已存入历史',
  statusCopied: '已复制 Markdown 源文本',

  readFailed: (reason: string): string => `读取失败：${reason}`,
  writeFailed: (reason: string): string => `保存失败：${reason}`,
  copyFailed: '复制失败。请在编辑区全选后手动复制。',
  linkFailed: (reason: string): string => `链接没有打开：${reason}`,
  storageFull: '插件的存储空间已满'
}

const en: typeof zh = {
  htmlLang: 'en',
  area: 'Area',
  prompt: 'Prompt',
  canvas: 'Canvas',
  canvasPlanned: 'The canvas is not built yet. This area is reserved for it.',

  history: 'History',
  historyTitle: 'Show the saved prompts',
  back: 'Back',
  backTitle: 'Back to the editor',
  fresh: 'New prompt',
  edit: 'Edit',
  preview: 'Preview',
  save: 'Save',
  saveTitle: 'Save to the history',
  copy: 'Copy',
  copyTitle: 'Copy the Markdown source',
  retry: 'Retry',

  placeholder: 'Write a prompt here. Markdown works, and the text is saved as you type.',
  previewEmpty: 'Nothing to preview yet.',
  historyEmpty: 'No saved prompts yet.',
  opened: 'Open',

  statusPending: 'Autosaving…',
  statusDraft: 'Draft autosaved',
  statusSaved: 'Saved to history',
  statusHeld: 'Empty: history keeps the old text',
  statusAdded: 'Your draft is now in the history',
  statusCopied: 'Copied the Markdown source',

  readFailed: (reason) => `Could not read: ${reason}`,
  writeFailed: (reason) => `Could not save: ${reason}`,
  copyFailed: 'Could not copy. Select all in the editor and copy by hand.',
  linkFailed: (reason) => `The link did not open: ${reason}`,
  storageFull: 'the storage of the plugin is full'
}

export type Text = typeof zh
export const TEXT: Record<Lang, Text> = { zh, en }

/** Orca says `storage exceeds …` when the plugin reaches its limit of bytes or of keys. */
export function reasonText(text: Text, error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.includes('storage exceeds') ? text.storageFull : message
}

export function formatTime(lang: Lang, at: number): string {
  return new Intl.DateTimeFormat(TEXT[lang].htmlLang, { dateStyle: 'medium', timeStyle: 'short' }).format(at)
}
