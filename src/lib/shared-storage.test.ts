import { assert, test } from 'orca/testing'
import { bringIn, collect, findLost } from './backup'
import type { Copy } from './copy'
import { memoryCopy, memoryStorage, type MemoryStorage } from './memory-storage'
import { Pad } from './pad'
import { DATA_1_1_1 } from './released-data'
import { patient, SharedStorage } from './shared-storage'
import { NEW_TASK, TaskStore } from './tasks'
import type { Storage } from './text-store'

const old = (): MemoryStorage => memoryStorage(structuredClone(DATA_1_1_1))
const history = async (storage: Storage): Promise<string[]> => (await new Pad(storage).list()).map(({ title }) => title)
const taskTitles = async (storage: Storage): Promise<string[]> => {
  const tasks = new TaskStore(storage)
  await tasks.load()
  return tasks.tasks.map(({ title }) => title)
}
function opened(orca: Storage, copy: Copy = memoryCopy()): SharedStorage {
  const storage = new SharedStorage(orca, copy)
  storage.release()
  return storage
}

test('nothing is read or written before the storage is released', async () => {
  const orca = old()
  const storage = new SharedStorage(orca, memoryCopy())
  const tasks = new TaskStore(storage)
  await assert.rejects(tasks.load(), /stored data is missing/)
  await assert.rejects(tasks.create({ ...NEW_TASK, title: 'too early' }))
  await assert.rejects(storage.set('open', { id: 'x' }))
  await assert.rejects(storage.delete('tasks'))
  assert.deepEqual(Object.fromEntries(orca.data), DATA_1_1_1)
  storage.release()
  await tasks.load()
  assert.equal(tasks.tasks.length, 3)
})

test('data that gets lost while the panel is open stops every write, until the reader has answered', async () => {
  const orca = old()
  const storage = opened(orca)
  let alarms = 0
  storage.onLost(() => (alarms += 1))
  const [pad, tasks] = [new Pad(storage), new TaskStore(storage)]
  await pad.open()
  await tasks.load()
  await storage.refreshCopy(new Map())

  // Orca reads a damaged file as an empty one.
  orca.data.clear()
  await assert.rejects(tasks.create({ ...NEW_TASK, title: 'the only one' }), /stored data is missing/)
  pad.text = 'typed after the loss'
  await assert.rejects(pad.flush())
  await assert.rejects(pad.save())
  assert.deepEqual([alarms, orca.data.size, pad.pending], [1, 0, true])

  const lost = await findLost(storage.beneath, storage.copy)
  await bringIn(lost!.data, storage.beneath, 1)
  storage.release()
  await pad.flush()
  await tasks.create({ ...NEW_TASK, title: 'new' })
  assert.deepEqual(await taskTitles(orca), ['Write the release notes', '整理依赖', 'Done long ago', 'new'])
  const again = new Pad(orca)
  await again.open()
  assert.equal(again.text, 'typed after the loss')
})

test('a write that reads nothing first notices the loss too', async () => {
  const orca = memoryStorage()
  const storage = new SharedStorage(orca, memoryCopy(), 0)
  storage.release()
  const pad = new Pad(storage)
  await pad.open()
  pad.text = 'a draft'
  await pad.flush()
  orca.data.clear()
  await assert.rejects(pad.save())
  assert.equal(orca.data.size, 0)
})

test('a deleted key never looks lost, also when the panel closes in between', async () => {
  const orca = old()
  const copy = memoryCopy()
  const storage = opened(orca, copy)
  await storage.refreshCopy(new Map())
  orca.delete = async () => {
    throw new Error('the panel is closed')
  }
  await assert.rejects(storage.delete('prompt:id-1'))
  orca.data.delete('prompt:id-1')
  assert.equal(await findLost(storage.beneath, copy), null)
})

test('a key that another window deletes is not lost', async () => {
  const orca = old()
  let tell = (_: { key: string }): void => {}
  const storage = opened({ ...orca, onDidChange: (listener: typeof tell) => ((tell = listener), { dispose() {} }) } as Storage)
  storage.onOthers(() => {})
  assert.ok(await storage.get('draft'))
  await orca.delete('draft')
  tell({ key: 'draft' })
  assert.equal(await storage.get('draft'), null)
  await storage.set('open', { id: 'still works' })
})

test('a long job waits when Orca is busy, and gives up on any other error', async () => {
  const orca = old()
  let refusals = 3
  const waits: number[] = []
  const { get } = orca
  orca.get = async (key) => {
    if (refusals > 0) throw Object.assign(new Error('busy'), { retryable: true, ...(refusals-- > 1 && { retryAfterMs: 50 }) })
    return get(key)
  }
  const slow = patient(orca, async (ms) => void waits.push(ms))
  assert.deepEqual(await slow.get('open'), { id: 'id-3' })
  assert.deepEqual(waits, [50, 50, 1_000])
  refusals = Infinity
  await assert.rejects(slow.get('open'))
  assert.equal(waits.length, 14)
  orca.failAfter(0)
  await assert.rejects(slow.set('open', 1))
  assert.equal(waits.length, 14)
})

test('when Orca loses the file, the copy has the data and brings it back', async () => {
  const orca = memoryStorage()
  const copy = memoryCopy()
  const storage = new SharedStorage(orca, copy)
  const { beneath } = storage
  assert.equal(await findLost(beneath, copy), null)
  await bringIn(await collect(old()), beneath, 1)
  assert.equal(await findLost(beneath, copy), null)

  orca.data.clear()
  const lost = await findLost(beneath, copy)
  assert.deepEqual(lost!.counts, { prompt: 3, tasks: 3 })
  assert.equal(orca.data.size, 0)
  await bringIn(lost!.data, beneath, 2)
  assert.deepEqual(await history(orca), ['周报', 'Review the diff'])
  assert.equal((await taskTitles(orca)).length, 3)
  assert.equal(await findLost(beneath, copy), null)
})

test('only what is missing counts as lost; a deleted task and an empty pad do not', async () => {
  const orca = memoryStorage()
  const copy = memoryCopy()
  const storage = opened(orca, copy)
  await bringIn(await collect(old()), storage, 1)
  await new TaskStore(storage).remove(['id-4', 'id-5', 'id-6'])
  assert.equal(await findLost(storage, copy), null)
  orca.data.delete('prompt:id-1')
  assert.deepEqual((await findLost(storage, copy))!.counts, { prompt: 1, tasks: 0 })

  const fresh = memoryCopy()
  fresh.held['open'] = { id: 'p' }
  fresh.held['draft'] = { updatedAt: 1, text: ' ' }
  assert.equal(await findLost(memoryStorage(), fresh), null)
  // The copy lacks a part of a long text: it cannot bring that one back.
  fresh.held['prompt:p'] = { updatedAt: 1, slot: 'a', parts: 1 }
  assert.equal(await findLost(memoryStorage(), fresh), null)
})

test('the copy follows what a version without one wrote, and reads no prompt twice', async () => {
  const orca = old()
  const copy = memoryCopy()
  const storage = new SharedStorage(orca, copy)
  await storage.refreshCopy(new Map())
  assert.deepEqual(copy.held, Object.fromEntries(orca.data))

  const pad = new Pad(orca)
  await pad.select('id-1')
  pad.text = 'changed without the copy'
  await pad.flush()
  const asked: string[] = []
  const { get } = orca
  orca.get = (key) => (asked.push(key), get(key))
  const times = new Map((await new Pad(orca).list()).map(({ id, updatedAt }) => [`prompt:${id}`, updatedAt]))
  asked.length = 0
  await storage.refreshCopy(times)
  assert.deepEqual(copy.held, Object.fromEntries(orca.data))
  assert.ok(asked.includes('prompt:id-1') && !asked.includes('prompt:id-2'))
})

test('the panel hears the changes of other windows, and not its own', async () => {
  const orca = memoryStorage()
  const listeners: ((change: { key: string }) => void)[] = []
  const tell = (key: string): void => listeners.forEach((listener) => listener({ key }))
  const window_ = (): { storage: SharedStorage; heard: string[] } => {
    const storage = new SharedStorage(
      {
        ...orca,
        set: async (key, value) => (await orca.set(key, value), tell(key)),
        delete: async (key) => (await orca.delete(key), tell(key)),
        onDidChange: (listener) => (listeners.push(listener as (change: { key: string }) => void), { dispose() {} })
      },
      memoryCopy()
    )
    const heard: string[] = []
    storage.onOthers((key) => heard.push(key))
    storage.release()
    return { storage, heard }
  }
  const [a, b] = [window_(), window_()]
  await new TaskStore(a.storage).create({ ...NEW_TASK, title: 'a' })
  assert.deepEqual([a.heard, b.heard], [[], ['tasks']])
  await new TaskStore(b.storage).create({ ...NEW_TASK, title: 'b', details: 'x'.repeat(70_000) })
  assert.deepEqual([a.heard, b.heard], [['tasks'], ['tasks']])
  assert.deepEqual(await taskTitles(orca), ['a', 'b'])
  orca.failAfter(0)
  await assert.rejects(new TaskStore(a.storage).create({ ...NEW_TASK, title: 'c' }))
  orca.failAfter(Infinity)
  await new TaskStore(b.storage).create({ ...NEW_TASK, title: 'd' })
  assert.deepEqual(a.heard, ['tasks', 'tasks'])
})
