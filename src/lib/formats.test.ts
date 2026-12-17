import { assert, test } from 'orca/testing'
import { findLost, giveUp, restore } from './backup'
import { prepare } from './formats'
import { layer } from './layer'
import { memoryCopy, memoryStorage, type MemoryStorage } from './memory-storage'
import { MODULES, PROMPTS, type Fields, type Module, type Step } from './modules'
import { Pad } from './pad'
import { DATA_1_1_1 } from './released-data'
import { NEW_TASK, readTasks, TaskStore, writeTasks, type TaskRecord } from './tasks'
import { TextStore, timeOf, type Storage } from './text-store'

/* A later version, made up for these tests: format 2 of the tasks has `labels`, and a date that can be null. */

const readNew = async (data: Storage): Promise<TaskRecord[]> => JSON.parse((await new TextStore(data).read('tasks@2'))?.text ?? '[]')
const writeNew = (data: Storage, records: TaskRecord[], now = 5): Promise<void> => new TextStore(data).write('tasks@2', JSON.stringify(records), now)
const toNew = ({ due, ...rest }: TaskRecord): TaskRecord => ({ ...rest, due: due || null, labels: [] }) as unknown as TaskRecord

const toFormat2: Step = {
  upgrade: async (data) => writeNew(data, (await readTasks(data)).map(toNew)),
  async check(data) {
    const [old, made] = [await readTasks(data), await readNew(data)]
    if (JSON.stringify(old.map(toNew)) !== JSON.stringify(made)) throw new Error('a task is missing')
  },
  stamp: async (data) => String(timeOf(await data.get('tasks')) || '')
}
const oldTasks = MODULES.find((module) => module.name === 'tasks')!
const newTasks: Module = {
  ...oldTasks,
  steps: [toFormat2],
  read: async (data, ids) => new Map((await readNew(data)).filter(({ id }) => !ids || ids.includes(id)).map((record) => [record.id, record as Fields])),
  async write(data, records, now) {
    const kept = (await readNew(data)).filter(({ id }) => !records.has(id))
    await writeNew(data, [...kept, ...[...records].map(([id, record]) => ({ ...record, id }))], now)
  }
}
const toFormat3: Step = {
  upgrade: async (data) => data.set('tasks@3', { updatedAt: 1, text: JSON.stringify((await readNew(data)).map((record) => ({ ...record, third: true }))) }),
  check: async () => {},
  stamp: async (data) => String(timeOf(await data.get('tasks@2')) || '')
}
const newestTasks: Module = {
  ...newTasks,
  steps: [toFormat2, toFormat3],
  read: async (data) => new Map((JSON.parse((await new TextStore(data).read('tasks@3'))?.text ?? '[]') as TaskRecord[]).map((record) => [record.id, record as Fields]))
}

const old = (): MemoryStorage => memoryStorage(structuredClone(DATA_1_1_1))
const contents = (storage: MemoryStorage): string => JSON.stringify([...storage.data].sort(([a], [b]) => (a < b ? -1 : 1)))
const titles = (records: readonly TaskRecord[]): unknown[] => records.map(({ title }) => title)
/** The task list of the version that a rollback brings back. */
const oldVersion = (storage: MemoryStorage): TaskStore => new TaskStore(storage, () => 9_999_999_999_999)

test('this version takes over the data of 1.1.1 without a single write', async () => {
  const storage = old()
  const before = contents(storage)
  storage.failAfter(0)
  for (const module of MODULES) assert.deepEqual(await prepare(module, storage, 1), { name: 'ready' })
  const pad = new Pad(storage)
  await pad.open()
  assert.equal(pad.text, 'A draft that is not saved yet')
  assert.deepEqual((await pad.list()).map(({ title }) => title), ['周报', 'Review the diff'])
  const tasks = new TaskStore(storage)
  await tasks.load()
  assert.deepEqual(tasks.tasks.map(({ title, status, priority, due }) => [title, status, priority, due]), [
    ['Write the release notes', 'open', 'high', '2026-12-18'],
    ['整理依赖', 'in-progress', 'none', ''],
    ['Done long ago', 'done', 'low', '']
  ])
  assert.equal(contents(storage), before)
})

test('a new format gets every record, and the old keys stay as they were', async () => {
  const storage = old()
  assert.deepEqual(await prepare(newTasks, storage, 1), { name: 'ready' })
  assert.deepEqual(await readNew(storage), (await readTasks(storage)).map(toNew))
  for (const [key, value] of Object.entries(DATA_1_1_1)) assert.deepEqual(storage.data.get(key), value)
  const after = contents(storage)
  storage.failAfter(0)
  assert.deepEqual(await prepare(newTasks, storage, 2), { name: 'ready' })
  assert.equal(contents(storage), after)
})

test('a version that was skipped does not matter: each step runs, and only the last format is stored', async () => {
  const storage = old()
  assert.deepEqual(await prepare(newestTasks, storage, 1), { name: 'ready' })
  const made = [...(await newestTasks.read(storage)).values()]
  assert.equal(made.length, 3)
  assert.ok(made.every((record) => record['third'] === true && Array.isArray(record['labels'])))
  assert.ok(!storage.data.has('tasks@2'))
})

test('a change of the format can stop at any write: nothing is lost, and the next start finishes it', async () => {
  const whole = old()
  await prepare(newTasks, whole, 1)
  let stops = 0
  for (let writes = 0; ; writes += 1) {
    const storage = old()
    storage.failAfter(writes)
    const state = await prepare(newTasks, storage, 1)
    storage.failAfter(Infinity)
    for (const [key, value] of Object.entries(DATA_1_1_1)) assert.deepEqual(storage.data.get(key), value, `${key} after ${writes} writes`)
    if (state.name === 'ready') break
    stops += 1
    assert.equal(state.name, 'failed')
    assert.ok(!storage.data.has('formats'), `after ${writes} writes`)
    assert.deepEqual(await prepare(newTasks, storage, 1), { name: 'ready' })
    assert.equal(contents(storage), contents(whole), `after ${writes} writes`)
  }
  assert.ok(stops >= 3)
})

test('a panel that closes in the middle leaves parts behind, and the next start replaces them', async () => {
  const storage = old()
  storage.data.set('tasks@2', { updatedAt: 1, text: '[{"id":"half"}]' })
  storage.data.set('tasks@2/a/7', 'left over')
  assert.deepEqual(await prepare(newTasks, storage, 1), { name: 'ready' })
  assert.deepEqual(await readNew(storage), (await readTasks(storage)).map(toNew))
  assert.ok(!storage.data.has('tasks@2/a/7'))
})

test('data that does not pass the check is not used', async () => {
  const losing: Module = { ...newTasks, steps: [{ ...toFormat2, upgrade: async (data) => writeNew(data, (await readTasks(data)).slice(1).map(toNew)) }] }
  const storage = old()
  const before = contents(storage)
  const state = await prepare(losing, storage, 1)
  assert.equal(state.name, 'failed')
  assert.equal(contents(storage), before)
})

test('a step that would change an old key is refused', async () => {
  const careless: Module = { ...newTasks, steps: [{ ...toFormat2, upgrade: (data) => writeTasks(data, [], 1) , check: async () => {} }] }
  const storage = old()
  const before = contents(storage)
  assert.equal((await prepare(careless, storage, 1)).name, 'failed')
  assert.equal(contents(storage), before)
})

test('damaged data stops the change and stays as it is', async () => {
  const storage = old()
  storage.data.set('tasks', { updatedAt: 1, text: '[{"id":"t1"' })
  const before = contents(storage)
  assert.equal((await prepare(newTasks, storage, 1)).name, 'failed')
  assert.equal(contents(storage), before)
})

test('after a rollback this version sees that the data is newer, and other modules still work', async () => {
  const storage = old()
  await prepare(newTasks, storage, 1)
  const before = contents(storage)
  assert.deepEqual(await prepare(oldTasks, storage, 2), { name: 'newer', hasOld: true })
  assert.deepEqual(await prepare(MODULES[0]!, storage, 2), { name: 'ready' })
  assert.equal(contents(storage), before)
  for (const key of Object.keys(DATA_1_1_1)) if (key === 'tasks') storage.data.delete(key)
  assert.deepEqual(await prepare(oldTasks, storage, 2), { name: 'newer', hasOld: false })
})

test('rollback and update again: the changes of both versions are there', async () => {
  const storage = old()
  await prepare(newTasks, storage, 1)
  // The new version changes one task, and adds one.
  const made = await readNew(storage)
  await writeNew(storage, [{ ...made[0]!, title: 'Notes, changed in the new version', labels: ['x'] }, made[1]!, made[2]!, toNew({ ...NEW_TASK, id: 'n1', title: 'Made in the new version', createdAt: 1 })], 6)
  // The old version comes back. It changes two tasks, deletes one and adds one.
  const back = oldVersion(storage)
  await back.load()
  assert.equal(back.tasks.length, 3)
  await back.update('id-4', { title: 'Notes, changed in the old version' })
  await back.update('id-5', { status: 'done' })
  await back.remove(['id-6'])
  await back.create({ ...NEW_TASK, title: 'Made in the old version' })

  assert.deepEqual(await prepare(newTasks, storage, 7), { name: 'ready' })
  const now = await readNew(storage)
  assert.deepEqual(titles(now).sort(), [
    'Done long ago',
    'Made in the new version',
    'Made in the old version',
    'Notes, changed in the new version',
    'Notes, changed in the old version',
    '整理依赖'
  ])
  // Only the old version changed this one: it is one task, with that change.
  assert.equal(now.find(({ id }) => id === 'id-5')!['status'], 'done')
  assert.deepEqual(now.find(({ id }) => id === 'id-4')!['labels'], ['x'])

  const settled = contents(storage)
  storage.failAfter(0)
  assert.deepEqual(await prepare(newTasks, storage, 8), { name: 'ready' })
  assert.equal(contents(storage), settled)
})

test('taking over the changes of a rollback can stop at any write', async () => {
  const start = old()
  await prepare(newTasks, start, 1)
  const back = oldVersion(start)
  await back.update('id-5', { status: 'done' })
  await back.create({ ...NEW_TASK, title: 'Made in the old version' })
  for (let writes = 0; ; writes += 1) {
    const storage = memoryStorage(Object.fromEntries(start.data))
    storage.failAfter(writes)
    const state = await prepare(newTasks, storage, 2)
    storage.failAfter(Infinity)
    if (state.name === 'ready') break
    assert.deepEqual(await prepare(newTasks, storage, 2), { name: 'ready' })
    const now = await readNew(storage)
    assert.equal(now.length, 4, `after ${writes} writes`)
    assert.equal(now.find(({ id }) => id === 'id-5')!['status'], 'done')
  }
})

test('a module that is new starts empty, and the old modules do not change', async () => {
  const canvas: Module = {
    name: 'canvas',
    owns: (key) => key.startsWith('canvas'),
    read: async (data) => new Map(Object.entries(((await data.get('canvas')) ?? {}) as Record<string, Fields>)),
    write: async (data, records) => data.set('canvas', Object.fromEntries(records)),
    content: (record) => JSON.stringify(record),
    steps: []
  }
  const storage = old()
  const before = contents(storage)
  assert.deepEqual(await prepare(canvas, storage, 1), { name: 'ready' })
  assert.equal((await canvas.read(storage)).size, 0)
  assert.equal(contents(storage), before)
})

test('a layer never changes the storage under it', async () => {
  const storage = old()
  const before = contents(storage)
  const over = layer({}, storage, (key) => key === 'open')
  assert.equal(await over.get('open'), null)
  await over.set('tasks', 'x')
  await over.delete('draft')
  assert.deepEqual([await over.get('tasks'), await over.get('draft')], ['x', null])
  assert.deepEqual((await over.keys()).sort(), ['index', 'prompt:id-1', 'prompt:id-2', 'tasks'])
  assert.equal(contents(storage), before)
})

test('lost data of a new format comes back, also when that is cut off at any write', async () => {
  const modules = [PROMPTS, newTasks]
  const before = old()
  for (const module of modules) await prepare(module, before, 1)
  const long = 'x'.repeat(130_000)
  await newTasks.write(before, new Map([['later', { title: 'only in the new format', labels: ['a'], details: long }]]), 2)
  // The version after a rollback can read the prompts only. It puts everything back all the same.
  for (const version of [modules, MODULES]) {
    for (let writes = 0, stopped = true; stopped; writes += 1) {
      const [storage, copy] = [memoryStorage(), memoryCopy()]
      Object.assign(copy.held, Object.fromEntries(before.data))
      const lost = await findLost(storage, copy, version)
      assert.deepEqual(lost!.counts, { prompt: 3, tasks: version === modules ? 4 : 0 })
      storage.failAfter(writes)
      stopped = await restore(lost!, storage, copy, 3).then(() => false, () => true)
      storage.failAfter(Infinity)
      assert.deepEqual(copy.held, Object.fromEntries(before.data))
      const rest = await findLost(storage, copy, version)
      assert.ok(!stopped || rest, `after ${writes} writes`)
      if (rest) await restore(rest, storage, copy, 4)
      assert.equal(contents(storage), contents(before), `after ${writes} writes`)
      assert.equal(await findLost(storage, copy, version), null)
    }
  }
})

test('lost data of a module that this version does not know comes back too', async () => {
  const [storage, copy] = [memoryStorage(), memoryCopy()]
  copy.held['canvas:1'] = { shapes: [1] }
  await restore((await findLost(storage, copy))!, storage, copy, 1)
  assert.deepEqual(storage.data.get('canvas:1'), { shapes: [1] })
})

test('giving up deletes only what is lost, and only in the copy', async () => {
  const [storage, copy] = [old(), memoryCopy()]
  Object.assign(copy.held, structuredClone(DATA_1_1_1))
  storage.data.delete('tasks')
  const lost = await findLost(storage, copy)
  assert.deepEqual(lost!.counts, { prompt: 0, tasks: 3 })
  const before = contents(storage)
  storage.failAfter(0)
  await giveUp(lost!, copy)
  assert.equal(contents(storage), before)
  assert.equal(await findLost(storage, copy), null)
  assert.deepEqual(['tasks', 'draft', 'index', 'prompt:id-1', 'prompt:id-2'].filter((key) => key in copy.held), ['draft', 'index', 'prompt:id-1', 'prompt:id-2'])
})

test('a lost draft goes into the history when the pad was used since', async () => {
  const [storage, copy] = [memoryStorage({ open: { id: 'new' }, 'prompt:new': { updatedAt: 9, text: 'saved after the loss' } }), memoryCopy()]
  Object.assign(copy.held, structuredClone(DATA_1_1_1))
  await restore((await findLost(storage, copy))!, storage, copy, 10)
  const pad = new Pad(storage)
  await pad.open()
  assert.equal(pad.text, 'saved after the loss')
  assert.deepEqual((await pad.list()).map(({ title }) => title), ['A draft that is not saved yet', '周报', 'Review the diff', 'saved after the loss'])
  assert.equal(await findLost(storage, copy), null)
})
