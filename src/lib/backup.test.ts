import { assert, test } from 'orca/testing'
import { BadFileError, bringIn, collect, fromFile, NewerFileError, toFile } from './backup'
import { DATA_1_1_1 } from './released-data'
import { layer, type Data } from './layer'
import { memoryStorage, type MemoryStorage } from './memory-storage'
import { Pad } from './pad'
import { NEW_TASK, readTasks, TaskStore } from './tasks'
import { ReadError } from './text-store'

const old = (): MemoryStorage => memoryStorage(structuredClone(DATA_1_1_1))
const contents = (storage: MemoryStorage): string => JSON.stringify([...storage.data].sort(([a], [b]) => (a < b ? -1 : 1)))
const history = async (storage: MemoryStorage): Promise<string[]> => (await new Pad(storage).list()).map(({ title }) => title)
const taskTitles = async (storage: MemoryStorage): Promise<string[]> => {
  const tasks = new TaskStore(storage)
  await tasks.load()
  return tasks.tasks.map(({ title }) => title)
}
const none = { prompt: 0, tasks: 0 }
const all = { prompt: 3, tasks: 3 }

test('a file brings everything to an empty place: prompts with their times, the draft, and tasks', async () => {
  const file = toFile(await collect(old()), new Date(0))
  const storage = memoryStorage()
  assert.deepEqual(await bringIn(fromFile(file), storage, 1), { added: all, both: 0 })
  const pad = new Pad(storage)
  await pad.open()
  assert.deepEqual([pad.text, pad.saved, pad.id], ['A draft that is not saved yet', false, 'id-3'])
  assert.deepEqual((await pad.list()).map(({ id, title, updatedAt }) => [id, title, updatedAt]), [
    ['id-2', '周报', 1796115840000],
    ['id-1', 'Review the diff', 1796115660000]
  ])
  assert.deepEqual(JSON.parse((storage.data.get('tasks') as { text: string }).text), JSON.parse(DATA_1_1_1.tasks.text))
})

test('the same file again changes nothing', async () => {
  const storage = old()
  const before = contents(storage)
  storage.failAfter(0)
  assert.deepEqual(await bringIn(await collect(storage), storage, 1), { added: none, both: 0 })
  assert.equal(contents(storage), before)
})

test('what is here already stays: a record that differs comes in next to it, and only once', async () => {
  const data = await collect(old())
  const storage = old()
  const pad = new Pad(storage)
  await pad.open()
  await pad.select('id-1')
  pad.text = '# Review, changed here'
  await pad.flush()
  const tasks = new TaskStore(storage)
  await tasks.update('id-4', { title: 'Notes, changed here' })
  await tasks.remove(['id-6'])
  const before = { texts: await history(storage), tasks: await taskTitles(storage) }

  assert.deepEqual(await bringIn(data, storage, 1), { added: { prompt: 0, tasks: 1 }, both: 2 })
  assert.deepEqual((await history(storage)).sort(), [...before.texts, 'Review the diff'].sort())
  assert.deepEqual((await taskTitles(storage)).sort(), [...before.tasks, 'Done long ago', 'Write the release notes'].sort())
  assert.deepEqual(await bringIn(data, storage, 2), { added: none, both: 0 })
})

test('a draft that is open here is not replaced: the other draft goes into the history', async () => {
  const storage = memoryStorage()
  const pad = new Pad(storage)
  await pad.open()
  pad.text = 'typed here'
  await pad.flush()
  await bringIn(await collect(old()), storage, 1)
  const again = new Pad(storage)
  await again.open()
  assert.equal(again.text, 'typed here')
  assert.ok((await history(storage)).includes('A draft that is not saved yet'))
  // A pad that never saved a prompt has a draft without an id. Its own file does not double it.
  assert.deepEqual(await bringIn(await collect(storage), storage, 2), { added: none, both: 0 })
})

test('fields that this version does not know come along', async () => {
  const data = structuredClone(DATA_1_1_1) as unknown as Data
  data['tasks'] = { updatedAt: 1, text: JSON.stringify([{ id: 'x', title: 'From later', status: 'blocked', labels: ['a'], createdAt: 1 }]) }
  const storage = memoryStorage()
  await bringIn(data, storage, 1)
  const tasks = new TaskStore(storage)
  await tasks.update('x', { title: 'Renamed' })
  assert.equal(tasks.get('x')!.status, 'open')
  assert.deepEqual(JSON.parse((storage.data.get('tasks') as { text: string }).text), [{ id: 'x', title: 'Renamed', status: 'blocked', labels: ['a'], createdAt: 1 }])
})

test('long texts and many records survive the way out and back in', async () => {
  const storage = memoryStorage()
  const pad = new Pad(storage)
  await pad.open()
  const long = `# Long\n${'很长的提示词。💡'.repeat(20_000)}`
  pad.text = long
  await pad.save()
  const { id } = pad
  for (let count = 0; count < 300; count += 1) {
    await pad.fresh()
    pad.text = `Prompt ${count}`
    await pad.save()
  }
  const tasks = new TaskStore(storage)
  await tasks.create({ ...NEW_TASK, title: 'long', details: long })
  const other = memoryStorage()
  assert.deepEqual(await bringIn(fromFile(toFile(await collect(storage), new Date())), other, 1), { added: { prompt: 301, tasks: 1 }, both: 0 })
  const again = new Pad(other)
  await again.select(id)
  assert.equal(again.text, long)
  assert.equal((await again.list()).length, 301)
  const there = new TaskStore(other)
  await there.load()
  assert.equal(there.tasks[0]!.details, long)
})

test('a file that is wrong, damaged or too new changes nothing', async () => {
  for (const text of ['', '{', 'null', '[]', '{"app":"other","file":1,"data":{}}', '{"app":"idea-pad","file":1,"data":[]}']) {
    assert.throws(() => fromFile(text), (error) => error instanceof BadFileError)
  }
  assert.throws(() => fromFile('{"app":"idea-pad","file":2,"data":{}}'), (error) => error instanceof NewerFileError)
  const storage = old()
  const before = contents(storage)
  const { tasks, ...rest } = structuredClone(DATA_1_1_1)
  await assert.rejects(bringIn({ ...rest, tasks: { updatedAt: 1, text: '[{"id"' } }, storage, 1), (error) => error instanceof ReadError)
  await assert.rejects(bringIn({ ...rest, 'prompt:z': { updatedAt: 1, slot: 'a', parts: 2 } }, storage, 1), (error) => error instanceof ReadError)
  await assert.rejects(bringIn({ ...rest, tasks, canvas: {} }, storage, 1), (error) => error instanceof NewerFileError)
  await assert.rejects(bringIn({ ...rest, formats: { tasks: { format: 2, stamps: {} } } }, storage, 1), (error) => error instanceof NewerFileError)
  assert.equal(contents(storage), before)
})

test('an import can stop at any write: what was here stays, and the same file finishes it', async () => {
  const data = await collect(old())
  for (let writes = 0; ; writes += 1) {
    const storage = memoryStorage()
    await new TaskStore(storage).create({ ...NEW_TASK, title: 'was here' })
    storage.failAfter(writes)
    const stopped = await bringIn(data, storage, 1).then(() => false, () => true)
    storage.failAfter(Infinity)
    assert.ok((await taskTitles(storage)).includes('was here'), `after ${writes} writes`)
    if (!stopped) break
    await bringIn(data, storage, 1)
    const pad = new Pad(storage)
    await pad.open()
    assert.equal(pad.text, 'A draft that is not saved yet', `after ${writes} writes`)
    assert.deepEqual(await history(storage), ['周报', 'Review the diff'], `after ${writes} writes`)
    assert.equal((await taskTitles(storage)).length, 4, `after ${writes} writes`)
  }
})

test('data in memory is not shared with what it was made from', async () => {
  const data: Data = { a: { list: [1] } }
  const made = layer(data)
  ;((await made.get('a')) as { list: number[] }).list.push(2)
  assert.deepEqual(await made.get('a'), { list: [1] })
})

test('a long text that another window changes while everything is read comes out whole', async () => {
  const storage = old()
  const other = new TaskStore(storage)
  await other.create({ ...NEW_TASK, title: 'long', details: 'a'.repeat(130_000) })
  const reading = collect(storage)
  await other.update(other.tasks.at(-1)!.id, { details: 'b'.repeat(130_000) })
  const target = memoryStorage()
  await bringIn(await reading, target, 1)
  assert.match(new Set((await readTasks(target)).at(-1)!.details as string).size === 1 ? 'whole' : 'mixed', /whole/)
})

test('reading everything stops when nobody waits for it any more', async () => {
  const storage = old()
  const stop = new AbortController()
  const { get } = storage
  let reads = 0
  storage.get = (key) => ((reads += 1) === 2 && stop.abort(), get(key))
  await assert.rejects(collect(storage, stop.signal))
  assert.equal(reads, 2)
})
