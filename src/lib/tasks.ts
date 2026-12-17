// The tasks: what one is, which ones a filter lets through, their order, and how they are stored.
// No DOM and no timers: src/tasks-area.ts decides when to save.
import type { JsonValue } from 'orca/host'
import { isDay, type Day } from './dates'
import { inTurn } from './lock'
import { reading, ReadError, TextStore, type Storage } from './text-store'

export const STATUSES = ['open', 'in-progress', 'done'] as const
/** From the most to the least urgent. */
export const PRIORITIES = ['high', 'normal', 'low', 'none'] as const
export type Status = (typeof STATUSES)[number]
export type Priority = (typeof PRIORITIES)[number]

/** What the reader can change. `due` is empty for a task without a due date. */
export type TaskFields = { title: string; details: string; status: Status; priority: Priority; due: Day | '' }
export type Task = TaskFields & { id: string; createdAt: number }
/** A task as it is stored. A newer version can have put more fields or other values into it. */
export type TaskRecord = { [field: string]: JsonValue } & { id: string }

export const NEW_TASK: Readonly<TaskFields> = { title: '', details: '', status: 'open', priority: 'none', due: '' }

/** `day` counts only while `due` is `day`. It is empty until the reader gives a whole date. */
export type Filter = { status: Status | 'all'; priority: Priority | 'all'; due: 'all' | 'none' | 'day'; day: Day | '' }
export const NO_FILTER: Readonly<Filter> = { status: 'all', priority: 'all', due: 'all', day: '' }

/** The conditions that leave tasks out now. A task must meet all of them. */
export function conditions(filter: Filter): ('status' | 'priority' | 'due')[] {
  const byDue = filter.due === 'none' || (filter.due === 'day' && filter.day !== '')
  return [
    ...(filter.status === 'all' ? [] : ['status' as const]),
    ...(filter.priority === 'all' ? [] : ['priority' as const]),
    ...(byDue ? ['due' as const] : [])
  ]
}

export function filterTasks(tasks: readonly Task[], filter: Filter): Task[] {
  const active = conditions(filter)
  const due = filter.due === 'day' ? filter.day : ''
  return tasks.filter((task) =>
    active.every((name) => (name === 'due' ? task.due === due : task[name] === filter[name]))
  )
}

/** Every word of the query has to be in the title or in the details. Upper and lower case are the same. */
export function searchTasks(tasks: readonly Task[], query: string): Task[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return tasks.filter((task) => {
    const text = `${task.title}\n${task.details}`.toLowerCase()
    return words.every((word) => text.includes(word))
  })
}

export const SORT_KEYS = ['priority', 'due', 'status', 'title', 'created'] as const
export type SortKey = (typeof SORT_KEYS)[number]
export type Sort = { key: SortKey; reversed: boolean }
export const DEFAULT_SORT: Readonly<Sort> = { key: 'priority', reversed: false }

const STATUS_ORDER: readonly Status[] = ['in-progress', 'open', 'done']
/** Orders Chinese by its sound, Latin letters by the alphabet, and `2` before `10`. */
const byName = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })

const ORDERS: Record<SortKey, (a: Task, b: Task) => number> = {
  priority: (a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority),
  due: (a, b) => (a.due === b.due ? 0 : a.due < b.due ? -1 : 1),
  status: (a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status),
  title: (a, b) => byName.compare(a.title, b.title),
  created: (a, b) => b.createdAt - a.createdAt
}
const doneLast = (a: Task, b: Task): number => Number(a.status === 'done') - Number(b.status === 'done')
const undatedLast = (a: Task, b: Task): number => Number(!a.due) - Number(!b.due)

/**
 * Tasks that are done come last, and tasks without a date come last in the order of dates. The
 * other direction does not change that. Equal tasks go by priority, due date, and the newest first.
 */
export function compareTasks({ key, reversed }: Sort): (a: Task, b: Task) => number {
  const direction = reversed ? -1 : 1
  return (a, b) =>
    (key === 'status' ? 0 : doneLast(a, b)) ||
    (key === 'due' ? undatedLast(a, b) : 0) ||
    ORDERS[key](a, b) * direction ||
    ORDERS.priority(a, b) ||
    undatedLast(a, b) ||
    ORDERS.due(a, b) ||
    ORDERS.created(a, b)
}

const oneOf = <T extends string>(values: readonly T[], value: unknown, other: T): T =>
  values.includes(value as T) ? (value as T) : other

/** Unknown values show as the default. They stay in the record until the reader changes that field. */
function asTask(item: TaskRecord): Task {
  return {
    id: item.id,
    title: typeof item.title === 'string' ? item.title : '',
    details: typeof item.details === 'string' ? item.details : '',
    status: oneOf(STATUSES, item.status, NEW_TASK.status),
    priority: oneOf(PRIORITIES, item.priority, NEW_TASK.priority),
    due: isDay(item.due) ? item.due : '',
    createdAt: typeof item.createdAt === 'number' ? item.createdAt : 0
  }
}

/** The task is not in storage any more: another Orca window deleted it. */
export class TaskGoneError extends Error {}

export const TASKS_KEY = 'tasks'

/** Throws for a list it does not understand: an empty list in its place would erase every task. */
export async function readTasks(data: Storage): Promise<TaskRecord[]> {
  const damaged = (): ReadError => new ReadError('the stored task list is damaged')
  const stored = await reading(new TextStore(data).read(TASKS_KEY))
  if (!stored) {
    if ((await reading(data.get(TASKS_KEY))) !== null) throw damaged()
    return []
  }
  let records: unknown
  try {
    records = JSON.parse(stored.text)
  } catch {
    throw damaged()
  }
  if (!Array.isArray(records) || !records.every((record) => typeof record?.id === 'string')) throw damaged()
  return records
}

export const writeTasks = (data: Storage, records: readonly TaskRecord[], now: number): Promise<void> =>
  new TextStore(data).write(TASKS_KEY, JSON.stringify(records), now)

/**
 * All tasks are one stored text, so a change is either stored as a whole or not at all. Every
 * change starts from what storage holds now, because another Orca window can show the panel too.
 */
export class TaskStore {
  /** As last read or written. */
  tasks: readonly Task[] = []
  private queue: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly storage: Storage,
    private readonly now: () => number = Date.now,
    private readonly newId: () => string = () => crypto.randomUUID()
  ) {}

  get(id: string): Task | undefined {
    return this.tasks.find((task) => task.id === id)
  }

  load(): Promise<void> {
    return this.run(async () => void (this.tasks = (await readTasks(this.storage)).map(asTask)))
  }

  async create(fields: TaskFields): Promise<Task> {
    const task: Task = { ...fields, id: this.newId(), createdAt: this.now() }
    await this.change((records) => [...records, task])
    return task
  }

  update(id: string, fields: Partial<TaskFields>): Promise<void> {
    return this.change((records) => {
      if (!records.some((record) => record.id === id)) throw new TaskGoneError(`task ${id} is gone`)
      return records.map((record) => (record.id === id ? { ...record, ...fields } : record))
    })
  }

  /** All of them or, when storage refuses, none. A task that is gone already is no error. */
  remove(ids: readonly string[]): Promise<void> {
    const leaving = new Set(ids)
    return this.change((records) => records.filter((record) => !leaving.has(record.id)))
  }

  private change(edit: (records: readonly TaskRecord[]) => TaskRecord[]): Promise<void> {
    return this.run(async () => {
      const records = await readTasks(this.storage)
      this.tasks = records.map(asTask)
      const next = edit(records)
      await writeTasks(this.storage, next, this.now())
      this.tasks = next.map(asTask)
    })
  }

  /** One job at a time: a change that starts during another must see its result. */
  private run<T>(job: () => Promise<T>): Promise<T> {
    const result = this.queue.then(() => inTurn(TASKS_KEY, job))
    this.queue = result.catch(() => undefined)
    return result
  }
}
