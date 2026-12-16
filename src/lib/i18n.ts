// Every fixed text the panel shows, in Chinese and in English.
import { daysBetween, formatDay, type Day, type Month } from './dates'
import type { Priority, SortKey, Status } from './tasks'

export type Lang = 'zh' | 'en'

/** `locale` is a BCP-47 tag such as `zh-CN` or `en-SG`. Every language but Chinese gets English. */
export function resolveLang(locale: string | null | undefined): Lang {
  return /^zh(?:[-_]|$)/i.test(locale ?? '') ? 'zh' : 'en'
}

const zh = {
  htmlLang: 'zh-CN',
  area: '区域',
  prompt: '提示词',
  tasks: '任务',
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

  newTask: '新建任务',
  filter: '筛选',
  list: '列表',
  calendar: '日历',
  cancel: '取消',
  create: '创建',
  deleteTask: '删除任务',
  backToTasks: '返回任务列表或日历',

  taskTitle: '任务标题（必填）',
  titleMissing: '请填写任务标题。',
  dueUnfinished: '截止日期没有填完整。请补全，或清除日期。',
  properties: '属性',
  details: '详细内容',
  detailsPlaceholder: '补充背景、步骤或链接，支持 Markdown。用“- [ ] 步骤”写待办项，在预览里打勾。',
  boxFailed: '原文中没找到这一项，请在编辑里改',
  status: '状态',
  priority: '优先级',
  due: '截止日期',
  clearDue: '清除截止日期',
  statusNames: { open: '待办', 'in-progress': '进行中', done: '已完成' } as Record<Status, string>,
  priorityNames: { high: '高', normal: '普通', low: '低', none: '无' } as Record<Priority, string>,
  priorityLabels: { high: '高优先级', normal: '普通优先级', low: '低优先级', none: '无优先级' } as Record<Priority, string>,
  dueNone: '无截止日期',

  select: '选择',
  selectTitle: '选择多个任务',
  selectAll: '全选',
  selectNone: '全不选',
  selectedCount: (count: number, hidden: number): string => `已选 ${count} 条${hidden ? `，另有 ${hidden} 条未显示` : ''}`,
  deleteSelected: '删除',

  today: '今天',
  tomorrow: '明天',
  yesterday: '昨天',
  overdue: (day: string): string => `${day}（已逾期）`,
  markDone: (title: string): string => `标记为已完成：${title}`,
  markOpen: (title: string): string => `重新设为待办：${title}`,

  all: '全部',
  filterDueNone: '无日期',
  filterDueDay: '指定日期',
  filterDay: '要筛选的日期',
  condition: (name: string, value: string): string => `${name}：${value}`,
  clearFilters: '清除筛选',
  search: '搜索标题和详细内容',
  searchHint: '搜索',
  sortBy: '排序方式',
  sortNames: { priority: '优先级', due: '截止日期', status: '状态', title: '标题', created: '创建时间' } as Record<SortKey, string>,
  reverse: '倒序',

  previousMonth: '上个月',
  nextMonth: '下个月',
  dayCount: (day: string, count: number): string => `${day}，${count} 条任务`,
  monthTasks: (month: string, count: number): string => `${month}到期：${count} 条`,
  dayTasks: (day: string, count: number): string => `${day}到期：${count} 条`,
  clearDay: '显示整月',

  tasksEmpty: '还没有任务。点“新建任务”添加第一条。',
  noMatch: '没有符合搜索或筛选条件的任务。',
  noMatchMonth: '这个月没有符合搜索或筛选条件的任务。',
  noMatchDay: '这一天没有符合搜索或筛选条件的任务。',
  monthEmpty: '这个月没有到期的任务。',
  dayEmpty: '这一天没有到期的任务。',

  confirmDelete: (title: string): string => `删除“${title}”？`,
  confirmDeleteHint: '任务会从列表和日历中移除，无法恢复。',
  confirmDeleteMany: (count: number): string => `删除这 ${count} 条任务？`,
  confirmDeleteManyHint: '这些任务会从列表和日历中移除，无法恢复。',
  deleteMany: (count: number): string => `删除 ${count} 条任务`,

  statusNotCreated: '点“创建”后才会保存',
  statusTitleHeld: '标题为空，保留原标题',
  statusTaskSaved: '已自动保存',
  statusCreated: '任务已创建',
  statusCreatedFiltered: '已创建，但不符合当前搜索或筛选',
  statusCreatedUndated: '已创建，在列表中查看',
  statusDeleted: '任务已删除',
  statusDeletedMany: (count: number): string => `已删除 ${count} 条任务`,

  readFailed: (reason: string): string => `读取失败：${reason}`,
  writeFailed: (reason: string): string => `保存失败：${reason}`,
  deleteFailed: (reason: string): string => `没有删除：${reason}`,
  taskGone: '这个任务已在另一个 Orca 窗口中删除，修改没有保存。',
  copyFailed: '复制失败。请在编辑区全选后手动复制。',
  linkFailed: (reason: string): string => `链接没有打开：${reason}`,
  storageFull: '插件的存储空间已满'
}

const en: typeof zh = {
  htmlLang: 'en',
  area: 'Area',
  prompt: 'Prompt',
  tasks: 'Tasks',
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

  newTask: 'New task',
  filter: 'Filter',
  list: 'List',
  calendar: 'Calendar',
  cancel: 'Cancel',
  create: 'Create',
  deleteTask: 'Delete task',
  backToTasks: 'Back to the list or the calendar',

  taskTitle: 'Task title (required)',
  titleMissing: 'Give the task a title.',
  dueUnfinished: 'The due date is not complete. Finish it, or clear the date.',
  properties: 'Properties',
  details: 'Details',
  detailsPlaceholder: 'Background, steps or links. Markdown works. Write “- [ ] a step”, and check it in the preview.',
  boxFailed: 'Not found in the source. Change it in Edit',
  status: 'Status',
  priority: 'Priority',
  due: 'Due date',
  clearDue: 'Clear the due date',
  statusNames: { open: 'Open', 'in-progress': 'In progress', done: 'Done' },
  priorityNames: { high: 'High', normal: 'Normal', low: 'Low', none: 'None' },
  priorityLabels: { high: 'High priority', normal: 'Normal priority', low: 'Low priority', none: 'No priority' },
  dueNone: 'No due date',

  select: 'Select',
  selectTitle: 'Select several tasks',
  selectAll: 'Select all',
  selectNone: 'Clear',
  selectedCount: (count, hidden) => `${count} selected${hidden ? `, ${hidden} more hidden` : ''}`,
  deleteSelected: 'Delete',

  today: 'Today',
  tomorrow: 'Tomorrow',
  yesterday: 'Yesterday',
  overdue: (day) => `${day}, overdue`,
  markDone: (title) => `Mark as done: ${title}`,
  markOpen: (title) => `Open again: ${title}`,

  all: 'All',
  filterDueNone: 'No date',
  filterDueDay: 'On a date',
  filterDay: 'The date to filter by',
  condition: (name, value) => `${name}: ${value}`,
  clearFilters: 'Clear filters',
  search: 'Search titles and details',
  searchHint: 'Search',
  sortBy: 'Sort by',
  sortNames: { priority: 'Priority', due: 'Due date', status: 'Status', title: 'Title', created: 'Created' },
  reverse: 'Reverse the order',

  previousMonth: 'Previous month',
  nextMonth: 'Next month',
  dayCount: (day, count) => `${day}, ${count} ${count === 1 ? 'task' : 'tasks'}`,
  monthTasks: (month, count) => `Due in ${month}: ${count}`,
  dayTasks: (day, count) => `Due ${day}: ${count}`,
  clearDay: 'Clear day',

  tasksEmpty: 'No tasks yet. Click New task to add the first one.',
  noMatch: 'No task matches the search or the filters.',
  noMatchMonth: 'No task of this month matches the search or the filters.',
  noMatchDay: 'No task of this day matches the search or the filters.',
  monthEmpty: 'No task is due this month.',
  dayEmpty: 'No task is due on this day.',

  confirmDelete: (title) => `Delete “${title}”?`,
  confirmDeleteHint: 'The task leaves the list and the calendar. You cannot get it back.',
  confirmDeleteMany: (count) => `Delete these ${count} tasks?`,
  confirmDeleteManyHint: 'The tasks leave the list and the calendar. You cannot get them back.',
  deleteMany: (count) => `Delete ${count} tasks`,

  statusNotCreated: 'Not saved until you click Create',
  statusTitleHeld: 'Empty title: the old one stays',
  statusTaskSaved: 'Autosaved',
  statusCreated: 'Task created',
  statusCreatedFiltered: 'Created, but the search or the filters hide it',
  statusCreatedUndated: 'Created. See it in the list',
  statusDeleted: 'Task deleted',
  statusDeletedMany: (count) => `${count} tasks deleted`,

  readFailed: (reason) => `Could not read: ${reason}`,
  writeFailed: (reason) => `Could not save: ${reason}`,
  deleteFailed: (reason) => `Not deleted: ${reason}`,
  taskGone: 'This task was deleted in another Orca window. The change is not saved.',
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

/** A day as the calendar names it, with its weekday. */
export function fullDay(lang: Lang, day: Day): string {
  return formatDay(TEXT[lang].htmlLang, day, { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' })
}

/** The year is left out when it is the year of `now`. */
export function shortDay(lang: Lang, day: Day, now: Day): string {
  const year = day.slice(0, 4) === now.slice(0, 4) ? undefined : 'numeric'
  return formatDay(TEXT[lang].htmlLang, day, { year, month: 'short', day: 'numeric' })
}

/** One letter, or one character in Chinese. */
export function weekdayName(lang: Lang, day: Day): string {
  return formatDay(TEXT[lang].htmlLang, day, { weekday: 'narrow' })
}

export function monthName(lang: Lang, month: Month): string {
  return formatDay(TEXT[lang].htmlLang, `${month}-01`, { year: 'numeric', month: 'long' })
}

/** The due date of a task in a list: near days by name, and a word for a date that is missed. */
export function dueText(lang: Lang, due: Day, now: Day, done: boolean): string {
  const text = TEXT[lang]
  const away = daysBetween(now, due)
  const day = away === 0 ? text.today : away === 1 ? text.tomorrow : away === -1 ? text.yesterday : shortDay(lang, due, now)
  return away < 0 && !done ? text.overdue(day) : day
}

/** For a narrow panel. English names the month, because 3/5 is in March for some readers and in May for others. */
export function tinyDay(lang: Lang, day: Day, now: Day): string {
  const otherYear = day.slice(0, 4) !== now.slice(0, 4)
  if (lang === 'zh') return formatDay(TEXT.zh.htmlLang, day, { year: otherYear ? '2-digit' : undefined, month: 'numeric', day: 'numeric' })
  const name = formatDay(TEXT.en.htmlLang, day, { month: 'short', day: 'numeric' })
  return otherYear ? `${name} ’${day.slice(2, 4)}` : name
}
