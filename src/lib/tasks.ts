// The tasks: what one is, which ones a filter lets through, their order, and how they are stored.
// No DOM and no timers: src/tasks-area.ts decides when to save.
import { isDay, type Day } from './dates'
import { reading, ReadError, TextStore, type Storage } from './text-store'

export const STATUSES = ['open', 'in-progress', 'done'] as const
/** From the most to the least urgent. */
export const PRIORITIES = ['high', 'normal', 'low', 'none'] as const
export type Status = (typeof STATUSES)[number]
export type Priority = (typeof PRIORITIES)[number]

/** What the reader can change. `due` is empty for a task without a due date. */
export type TaskFields = { title: string; details: string; status: Status; priority: Priority; due: Day | '' }
export type Task = TaskFields & { id: string; createdAt: number }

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

function asTask(value: unknown): Task {
  const item = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  if (typeof item.id !== 'string') throw new Error('the stored task list is damaged')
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

const TASKS_KEY = 'tasks'

/**
 * All tasks are one stored text, so a change is either stored as a whole or not at all. Every
 * change starts from what storage holds now, because another Orca window can show the panel too.
 */
export class TaskStore {
  /** As last read or written. */
  tasks: readonly Task[] = []
  private queue: Promise<unknown> = Promise.resolve()
  private readonly texts: TextStore

  constructor(
    private readonly storage: Storage,
    private readonly now: () => number = Date.now,
    private readonly newId: () => string = () => crypto.randomUUID()
  ) {
    this.texts = new TextStore(storage)
  }

  get(id: string): Task | undefined {
    return this.tasks.find((task) => task.id === id)
  }

  load(): Promise<void> {
    return this.run(async () => void (this.tasks = await this.read()))
  }

  async create(fields: TaskFields): Promise<Task> {
    const task: Task = { ...fields, id: this.newId(), createdAt: this.now() }
    await this.change((tasks) => [...tasks, task])
    return task
  }

  update(id: string, fields: Partial<TaskFields>): Promise<void> {
    return this.change((tasks) => {
      if (!tasks.some((task) => task.id === id)) throw new TaskGoneError(`task ${id} is gone`)
      return tasks.map((task) => (task.id === id ? { ...task, ...fields } : task))
    })
  }

  /** All of them or, when storage refuses, none. A task that is gone already is no error. */
  remove(ids: readonly string[]): Promise<void> {
    const leaving = new Set(ids)
    return this.change((tasks) => tasks.filter((task) => !leaving.has(task.id)))
  }

  private change(edit: (tasks: readonly Task[]) => Task[]): Promise<void> {
    return this.run(async () => {
      this.tasks = await this.read()
      const next = edit(this.tasks)
      await this.texts.write(TASKS_KEY, JSON.stringify(next), this.now())
      this.tasks = next
    })
  }

  /** Throws for a list it does not understand: an empty list in its place would erase every task. */
  private async read(): Promise<Task[]> {
    const stored = await reading(this.texts.read(TASKS_KEY))
    if (!stored) {
      if ((await reading(this.storage.get(TASKS_KEY))) !== null) throw new ReadError('the stored task list is damaged')
      return []
    }
    try {
      return (JSON.parse(stored.text) as unknown[]).map(asTask)
    } catch {
      throw new ReadError('the stored task list is damaged')
    }
  }

  /** One job at a time: a change that starts during another must see its result. */
  private run<T>(job: () => Promise<T>): Promise<T> {
    const result = this.queue.then(job)
    this.queue = result.catch(() => undefined)
    return result
  }
}
