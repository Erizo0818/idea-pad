import { assert, test } from 'orca/testing'
import { memoryStorage } from './memory-storage'
import { Pad } from './pad'
import { compareTasks, conditions, DEFAULT_SORT, filterTasks, NEW_TASK, NO_FILTER, searchTasks, TaskGoneError, TaskStore, type Sort, type Task } from './tasks'
import { ReadError } from './text-store'

function setup(storage = memoryStorage()) {
  let clock = 1_000
  let ids = 0
  const open = () => new TaskStore(storage, () => (clock += 1), () => `t${(ids += 1)}`)
  return { storage, store: open(), open }
}

const task = (id: string, fields: Partial<Task> = {}): Task => ({ ...NEW_TASK, title: id, id, createdAt: 0, ...fields })
const ids = (tasks: readonly Task[]): string[] => tasks.map((item) => item.id)

test('a new task is open, has no priority and no due date', () => {
  assert.deepEqual({ ...NEW_TASK }, { title: '', details: '', status: 'open', priority: 'none', due: '' })
})

test('tasks and their changes are there after a restart', async () => {
  const { store, open } = setup()
  await store.load()
  assert.deepEqual(store.tasks, [])
  const made = await store.create({ ...NEW_TASK, title: 'Write the notes', details: 'Line 1\nLine 2' })
  await store.update(made.id, { status: 'in-progress', priority: 'high', due: '2026-12-20' })
  const next = open()
  await next.load()
  assert.deepEqual(next.tasks, [{ id: 't1', createdAt: made.createdAt, title: 'Write the notes', details: 'Line 1\nLine 2', status: 'in-progress', priority: 'high', due: '2026-12-20' }])
  assert.deepEqual(next.get('t1'), next.tasks[0])
})

test('done keeps the task; only delete takes it away, also after a restart', async () => {
  const { store, open } = setup()
  const a = await store.create({ ...NEW_TASK, title: 'a' })
  const b = await store.create({ ...NEW_TASK, title: 'b' })
  await store.update(a.id, { status: 'done' })
  assert.deepEqual(ids(store.tasks), [a.id, b.id])
  await store.remove([b.id])
  const next = open()
  await next.load()
  assert.deepEqual(ids(next.tasks), [a.id])
  assert.equal(next.get(a.id)?.status, 'done')
})

test('a write that fails leaves the stored list and the list on screen as they were', async () => {
  const { storage, store, open } = setup()
  const made = await store.create({ ...NEW_TASK, title: 'keep me' })
  storage.failAfter(0)
  await assert.rejects(store.update(made.id, { title: 'lost' }))
  await assert.rejects(store.create({ ...NEW_TASK, title: 'lost' }))
  await assert.rejects(store.remove([made.id]))
  assert.deepEqual(store.tasks.map((item) => item.title), ['keep me'])
  const next = open()
  await next.load()
  assert.deepEqual(next.tasks.map((item) => item.title), ['keep me'])
})

test('several tasks leave in one write; the rest stays as another window left it', async () => {
  const { storage, store, open } = setup()
  for (const title of ['a', 'b', 'c', 'd']) await store.create({ ...NEW_TASK, title })
  const other = open()
  await other.remove(['t2'])
  await other.update('t4', { title: 'd, changed', details: '- [x] kept' })
  let writes = 0
  const { set } = storage
  storage.set = (key, value) => {
    writes += 1
    return set.call(storage, key, value)
  }
  await store.remove(['t1', 't2', 't3', 'never there'])
  assert.equal(writes, 1)
  assert.deepEqual(store.tasks.map((item) => [item.id, item.title, item.details]), [['t4', 'd, changed', '- [x] kept']])
  const next = open()
  await next.load()
  assert.deepEqual(next.tasks, store.tasks)
})

test('when storage refuses, none of several tasks is deleted', async () => {
  const { storage, store, open } = setup()
  for (const title of ['a', 'b', 'c']) await store.create({ ...NEW_TASK, title })
  storage.failAfter(0)
  await assert.rejects(store.remove(['t1', 't2']))
  assert.deepEqual(ids(store.tasks), ['t1', 't2', 't3'])
  const next = open()
  await next.load()
  assert.deepEqual(ids(next.tasks), ['t1', 't2', 't3'])
})

test('a list that cannot be read is never replaced', async () => {
  for (const damaged of [{ text: '[{"id":"t1"', updatedAt: 1 }, { text: '{}', updatedAt: 1 }, { text: '[null]', updatedAt: 1 }, 'not a text']) {
    const storage = memoryStorage({ tasks: damaged })
    const { store } = setup(storage)
    await assert.rejects(store.load(), (error) => error instanceof ReadError)
    await assert.rejects(store.create({ ...NEW_TASK, title: 'new' }), (error) => error instanceof ReadError)
    assert.deepEqual(storage.data.get('tasks'), damaged)
  }
})

test('a wrong value in one field does not hide the task', async () => {
  const stored = [{ id: 't1', title: 'a', status: 'later', priority: 7, due: '2026-02-30' }]
  const { store } = setup(memoryStorage({ tasks: { text: JSON.stringify(stored), updatedAt: 1 } }))
  await store.load()
  assert.deepEqual(store.tasks, [{ ...NEW_TASK, id: 't1', title: 'a', createdAt: 0 }])
})

test('two windows: each change keeps the changes of the other, and a deleted task stays deleted', async () => {
  const { store, open } = setup()
  const a = await store.create({ ...NEW_TASK, title: 'a' })
  const other = open()
  const b = await other.create({ ...NEW_TASK, title: 'b' })
  await store.update(a.id, { status: 'done' })
  assert.deepEqual(ids(store.tasks), [a.id, b.id])
  await store.remove([a.id])
  await assert.rejects(other.update(a.id, { title: 'late' }), (error) => error instanceof TaskGoneError)
  assert.deepEqual(ids(other.tasks), [b.id])
})

test('changes that start together are all stored', async () => {
  const { store } = setup()
  await Promise.all(['a', 'b', 'c'].map((title) => store.create({ ...NEW_TASK, title })))
  await Promise.all([store.update('t1', { status: 'done' }), store.remove(['t2']), store.update('t3', { priority: 'low' })])
  assert.deepEqual(store.tasks.map((item) => [item.title, item.status, item.priority]), [['a', 'done', 'none'], ['c', 'open', 'low']])
})

test('details over the limit of one message are stored whole', async () => {
  const { store, open } = setup()
  const details = '很长的内容 💡\n'.repeat(12_000)
  await store.create({ ...NEW_TASK, title: 'long', details })
  await store.create({ ...NEW_TASK, title: 'short' })
  const next = open()
  await next.load()
  assert.equal(next.tasks[0]?.details, details)
})

test('tasks and prompts do not touch each other', async () => {
  const { storage, store } = setup()
  const pad = new Pad(storage, () => 5, () => 'p1')
  await pad.open()
  pad.text = 'A prompt'
  await pad.save()
  const prompts = JSON.stringify([...storage.data])
  const made = await store.create({ ...NEW_TASK, title: 'x', details: '任务'.repeat(40_000) })
  assert.deepEqual((await pad.list()).map((entry) => entry.title), ['A prompt'])
  await store.remove([made.id])
  storage.data.delete('tasks')
  assert.equal(JSON.stringify([...storage.data]), prompts)
})

const sample = [
  task('a', { status: 'open', priority: 'high', due: '2026-12-20' }),
  task('b', { status: 'open', priority: 'none' }),
  task('c', { status: 'in-progress', priority: 'high', due: '2026-12-20' }),
  task('d', { status: 'done', priority: 'high' }),
  task('e', { status: 'open', priority: 'high', due: '2026-12-21' })
]

test('every condition narrows the list; together they all have to be met', () => {
  const by = (filter: Partial<typeof NO_FILTER>): string => ids(filterTasks(sample, { ...NO_FILTER, ...filter })).join('')
  assert.equal(by({}), 'abcde')
  assert.equal(by({ status: 'open' }), 'abe')
  assert.equal(by({ status: 'done' }), 'd')
  assert.equal(by({ priority: 'none' }), 'b')
  assert.equal(by({ due: 'none' }), 'bd')
  assert.equal(by({ due: 'day', day: '2026-12-20' }), 'ac')
  assert.equal(by({ status: 'open', priority: 'high' }), 'ae')
  assert.equal(by({ status: 'open', priority: 'high', due: 'day', day: '2026-12-20' }), 'a')
  assert.equal(by({ status: 'done', due: 'day', day: '2026-12-20' }), '')
})

test('a date filter without a whole date is no condition yet', () => {
  assert.deepEqual(conditions({ ...NO_FILTER, due: 'day' }), [])
  assert.equal(filterTasks(sample, { ...NO_FILTER, due: 'day' }).length, 5)
  assert.deepEqual(conditions({ status: 'open', priority: 'low', due: 'none', day: '' }), ['status', 'priority', 'due'])
  // Left from an earlier choice.
  assert.deepEqual(conditions({ ...NO_FILTER, day: '2026-12-20' }), [])
})

test('done tasks come last; then priority, due date, and the newest first', () => {
  const list = [
    task('done', { status: 'done', priority: 'high', due: '2026-01-01' }),
    task('none-old', { createdAt: 1 }),
    task('none-new', { createdAt: 2 }),
    task('low', { priority: 'low', due: '2026-01-01' }),
    task('high-undated', { priority: 'high' }),
    task('high-late', { priority: 'high', due: '2026-12-21' }),
    task('high-soon', { priority: 'high', due: '2026-12-20', status: 'in-progress' })
  ]
  assert.deepEqual(ids([...list].sort(compareTasks(DEFAULT_SORT))), ['high-soon', 'high-late', 'high-undated', 'low', 'none-new', 'none-old', 'done'])
})

test('each order, and its other direction, keeps done and undated tasks at the end', () => {
  const list = [
    task('b10', { title: '任务 10', priority: 'low', due: '2026-12-20', createdAt: 1 }),
    task('a2', { title: '任务 2', priority: 'high', due: '2026-12-25', createdAt: 2, status: 'in-progress' }),
    task('zh', { title: '按拼音', createdAt: 3 }),
    task('done', { title: 'Aaa', priority: 'high', due: '2026-12-01', createdAt: 4, status: 'done' })
  ]
  const by = (key: Sort['key'], reversed = false): string => ids([...list].sort(compareTasks({ key, reversed }))).join(' ')
  assert.equal(by('priority'), 'a2 b10 zh done')
  assert.equal(by('priority', true), 'zh b10 a2 done')
  assert.equal(by('due'), 'b10 a2 zh done')
  assert.equal(by('due', true), 'a2 b10 zh done')
  assert.equal(by('title'), 'zh a2 b10 done')
  assert.equal(by('title', true), 'b10 a2 zh done')
  assert.equal(by('created'), 'zh a2 b10 done')
  assert.equal(by('created', true), 'b10 a2 zh done')
  assert.equal(by('status'), 'a2 b10 zh done')
  assert.equal(by('status', true), 'done b10 zh a2')
})

test('a search finds every word in the title or the details, whatever the case', () => {
  const list = [task('a', { title: 'Fix the Login page', details: '- [ ] 看日志' }), task('b', { title: '修复登录', details: 'login flicker' }), task('c', { title: 'Other' })]
  const found = (query: string): string => ids(searchTasks(list, query)).join('')
  assert.equal(found(''), 'abc')
  assert.equal(found('   '), 'abc')
  assert.equal(found('LOGIN'), 'ab')
  assert.equal(found('login 日志'), 'a')
  assert.equal(found('登录'), 'b')
  assert.equal(found('login nothing'), '')
  assert.equal(found('[ ]'), 'a')
})

test('fields and values of a newer version stay in the record', async () => {
  const record = { id: 't', title: 'later', details: '', status: 'waiting', priority: 'none', due: '', createdAt: 1, repeat: { every: 'week' } }
  const storage = memoryStorage({ tasks: { updatedAt: 1, text: JSON.stringify([record]) } })
  const store = new TaskStore(storage)
  await store.load()
  assert.equal(store.get('t')!.status, 'open')
  await store.update('t', { title: 'changed' })
  await store.create({ ...NEW_TASK, title: 'another' })
  const [first] = JSON.parse((storage.data.get('tasks') as { text: string }).text)
  assert.deepEqual(first, { ...record, title: 'changed' })
  await store.update('t', { status: 'done' })
  assert.equal(JSON.parse((storage.data.get('tasks') as { text: string }).text)[0].status, 'done')
})
