import { assert, test } from 'orca/testing'
import { memoryStorage, type MemoryStorage } from './memory-storage'
import { Pad, titleOf } from './pad'
import { ReadError } from './text-store'

/** A panel that opens on this storage. Ids and times count up, so tests can name them. */
async function openPad(storage: MemoryStorage, name = 'p'): Promise<Pad> {
  let ids = 0
  let time = storage.data.size * 1_000
  const pad = new Pad(storage, () => (time += 1), () => `${name}${(ids += 1)}`)
  await pad.open()
  return pad
}

async function write(pad: Pad, text: string): Promise<void> {
  pad.text = text
  await pad.flush()
}

const titles = async (pad: Pad): Promise<string[]> => (await pad.list()).map((entry) => entry.title)

test('a draft is autosaved, comes back, and is not in the history', async () => {
  const storage = memoryStorage()
  const pad = await openPad(storage)
  pad.text = 'half an idea'
  assert.ok(pad.pending)
  await pad.flush()
  assert.ok(!pad.pending)
  assert.deepEqual(await titles(pad), [])

  const again = await openPad(storage, 'q')
  assert.equal(again.text, 'half an idea')
  assert.equal(again.saved, false)
})

test('save puts the draft into the history, and later edits update the same record', async () => {
  const storage = memoryStorage()
  const pad = await openPad(storage)
  pad.text = '# First'
  await pad.save()
  assert.ok(pad.saved)
  await write(pad, '# First, edited')
  await pad.save()
  assert.deepEqual(await titles(pad), ['First, edited'])

  const again = await openPad(storage, 'q')
  assert.equal(again.text, '# First, edited')
  assert.ok(again.saved)
})

test('opening a record keeps the draft that was open: it goes into the history', async () => {
  const pad = await openPad(memoryStorage())
  pad.text = 'one'
  await pad.save()
  const one = pad.id
  await pad.fresh()
  pad.text = 'two, never saved'
  assert.equal(await pad.select(one), true)
  assert.equal(pad.text, 'one')
  assert.deepEqual(await titles(pad), ['two, never saved', 'one'])
})

test('opening a record keeps unsaved edits of the record that was open', async () => {
  const storage = memoryStorage()
  const pad = await openPad(storage)
  pad.text = 'one'
  await pad.save()
  const one = pad.id
  await pad.fresh()
  pad.text = 'two'
  await pad.save()
  pad.text = 'two, edited'
  assert.equal(await pad.select(one), false)
  assert.deepEqual(await titles(pad), ['two, edited', 'one'])
  const again = await openPad(storage, 'q')
  assert.equal(again.id, one)
})

test('a new prompt starts empty and does not touch the one before', async () => {
  const storage = memoryStorage()
  const pad = await openPad(storage)
  pad.text = 'one'
  await pad.save()
  assert.equal(await pad.fresh(), false)
  assert.equal(pad.text, '')
  assert.equal(pad.saved, false)
  assert.equal((await openPad(storage, 'q')).text, '')
  await write(pad, 'two')
  assert.equal(await pad.fresh(), true)
  assert.deepEqual(await titles(pad), ['two', 'one'])
})

test('an empty draft never becomes a record', async () => {
  const pad = await openPad(memoryStorage())
  await write(pad, ' \n ')
  await pad.save()
  assert.equal(pad.saved, false)
  assert.equal(await pad.fresh(), false)
  assert.deepEqual(await titles(pad), [])
})

test('a cleared record keeps its last text in the history', async () => {
  const storage = memoryStorage()
  const pad = await openPad(storage)
  pad.text = 'precious'
  await pad.save()
  await write(pad, '')
  assert.ok(pad.held)
  assert.ok(!pad.pending)
  assert.equal((await openPad(storage, 'q')).text, 'precious')
  await write(pad, 'rewritten')
  assert.deepEqual(await titles(pad), ['rewritten'])
})

test('when the current text cannot be saved, the pad does not move to another record', async () => {
  const storage = memoryStorage()
  const pad = await openPad(storage)
  pad.text = 'one'
  await pad.save()
  const one = pad.id
  await pad.fresh()
  pad.text = 'two'
  storage.failAfter(0)
  await assert.rejects(pad.select(one), /storage exceeds/)
  await assert.rejects(pad.fresh(), /storage exceeds/)
  assert.equal(pad.text, 'two')
  assert.ok(pad.pending)
  storage.failAfter(Infinity)
  assert.equal(await pad.select(one), true)
  assert.deepEqual(await titles(pad), ['two', 'one'])
})

test('a record that cannot be read is a read failure, and the pad stays where it is', async () => {
  const storage = memoryStorage()
  const pad = await openPad(storage)
  await write(pad, 'the draft')
  await assert.rejects(pad.select('gone'), (error) => error instanceof ReadError)
  assert.equal(pad.text, 'the draft')
  assert.equal(pad.saved, false)
})

test('no text is lost whichever write of a save or of a new prompt is the last one', async () => {
  for (let writes = 0; writes < 8; writes += 1) {
    const storage = memoryStorage()
    const pad = await openPad(storage)
    await write(pad, 'the text')
    storage.failAfter(writes)
    await pad.fresh().catch(() => undefined)
    storage.failAfter(Infinity)
    const again = await openPad(storage, 'q')
    const texts = [again.text, ...(await titles(again))].filter(Boolean)
    assert.ok(texts.includes('the text'), `after ${writes} writes`)
    if (!again.saved && again.text) await again.save()
    assert.deepEqual(await titles(again), ['the text'], `after ${writes} writes`)
  }
})

test('text typed while a save runs is saved too', async () => {
  const storage = memoryStorage()
  const pad = await openPad(storage)
  pad.text = 'one'
  const saving = pad.save()
  await Promise.resolve()
  pad.text = 'one and more'
  await saving
  assert.equal((await openPad(storage, 'q')).text, 'one and more')
})

test('the history is built again when its index is lost, and a record that is gone leaves it', async () => {
  const storage = memoryStorage()
  const pad = await openPad(storage)
  for (const text of ['one', 'two', 'three']) {
    pad.text = text
    await pad.fresh()
  }
  storage.data.delete('index')
  assert.deepEqual(await titles(pad), ['three', 'two', 'one'])
  assert.ok(storage.data.has('index'))
  storage.data.delete(`prompt:${(await pad.list())[1]!.id}`)
  assert.deepEqual(await titles(pad), ['three', 'one'])
})

test('long prompts and a long history are kept', async () => {
  const storage = memoryStorage()
  const pad = await openPad(storage)
  const long = `# Long\n${'很长的提示词。'.repeat(20_000)}`
  pad.text = long
  await pad.save()
  const id = pad.id
  for (let count = 0; count < 400; count += 1) {
    await pad.fresh()
    pad.text = `第 ${count} 条${'字'.repeat(90)}`
    await pad.save()
  }
  assert.equal((await pad.list()).length, 401)
  await pad.select(id)
  assert.equal(pad.text, long)
})

test('the title is the first line that says something', () => {
  assert.equal(titleOf('\n\n## Review the diff  \nmore'), 'Review the diff')
  assert.equal(titleOf('<context>\nThe repo is a monorepo\n</context>'), 'The repo is a monorepo')
  assert.equal(titleOf('```ts\nconst a = 1\n```'), 'const a = 1')
  assert.equal(titleOf('<only-a-tag>'), '<only-a-tag>')
  assert.equal(titleOf('💡'.repeat(100)), '💡'.repeat(80))
  assert.equal(titleOf('  '), '')
})

test('a prompt that another window changed is read again; what is typed here stays', async () => {
  const storage = memoryStorage()
  const a = await openPad(storage, 'a')
  await write(a, 'one')
  await a.save()
  const b = await openPad(storage, 'b')
  assert.deepEqual([b.id, b.text, b.saved], [a.id, 'one', true])
  await write(b, 'two')
  assert.ok(a.isAbout(`prompt:${a.id}`) && !a.isAbout('draft') && !a.isAbout('tasks'))
  assert.equal(await a.refresh(), true)
  assert.equal(a.text, 'two')
  assert.equal(await a.refresh(), false)

  a.text = 'typed here'
  await write(b, 'three')
  assert.equal(await a.refresh(), false)
  assert.equal(a.text, 'typed here')
})

test('a draft that another window saved is a saved prompt here too', async () => {
  const storage = memoryStorage()
  const a = await openPad(storage, 'a')
  await write(a, 'shared')
  await a.save()
  await a.fresh()
  await write(a, 'the draft')
  const b = await openPad(storage, 'b')
  assert.deepEqual([b.id, b.saved], [a.id, false])
  await a.fresh()
  assert.ok(b.isAbout('draft'))
  // Why it matters: an empty pad with the id of that prompt would write the next text over it.
  assert.equal(await b.refresh(), false)
  assert.deepEqual([b.text, b.saved], ['the draft', true])
  await write(a, 'a newer draft')
  await b.refresh()
  assert.equal(b.text, 'the draft')
})

test('an empty pad takes a draft that comes in from a file or from another window', async () => {
  const storage = memoryStorage()
  const [a, b] = [await openPad(storage, 'a'), await openPad(storage, 'b')]
  await storage.set('open', { id: 'from-a-file' })
  await write(a, 'came in')
  assert.equal(await b.refresh(), true)
  assert.deepEqual([b.id, b.text, b.saved], ['from-a-file', 'came in', false])

  const c = await openPad(memoryStorage({ open: { id: 'p' }, 'prompt:p': { updatedAt: 1, text: 'other' } }), 'c')
  await c.fresh()
  assert.equal(await c.refresh(), false)
  assert.ok(c.blank)
})
