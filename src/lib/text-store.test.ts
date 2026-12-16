import { assert, test } from 'orca/testing'
import { memoryStorage } from './memory-storage'
import { PART_BYTES, splitText, TextStore } from './text-store'

const bytes = (text: string): number => new TextEncoder().encode(text).length

test('a text is cut by its UTF-8 size, never inside a character', () => {
  assert.deepEqual(splitText(''), [''])
  assert.deepEqual(splitText('abcd', 4), ['abcd'])
  assert.deepEqual(splitText('abcde', 4), ['abcd', 'e'])
  assert.deepEqual(splitText('提示词', 4), ['提', '示', '词'])
  assert.deepEqual(splitText('a💡b', 4), ['a', '💡', 'b'])
  const long = '灵感💡 idea\n'.repeat(9_000)
  const parts = splitText(long)
  assert.ok(parts.length > 1)
  assert.ok(parts.every((part) => bytes(part) <= PART_BYTES))
  assert.equal(parts.join(''), long)
})

test('a long text comes back whole, and its old parts are removed', async () => {
  const storage = memoryStorage()
  const store = new TextStore(storage)
  const long = '长'.repeat(50_000)
  await store.write('k', long, 1)
  assert.deepEqual(await store.read('k'), { text: long, updatedAt: 1 })
  await store.write('k', `${long}!`, 2)
  assert.deepEqual(await store.read('k'), { text: `${long}!`, updatedAt: 2 })
  assert.equal((await storage.keys()).length, 4)
  await store.write('k', 'short', 3)
  assert.deepEqual(await store.read('k'), { text: 'short', updatedAt: 3 })
  assert.deepEqual(await storage.keys(), ['k'])
})

test('a write that is cut off leaves the old text whole', async () => {
  const storage = memoryStorage()
  const store = new TextStore(storage)
  const old = 'a'.repeat(150_000)
  await store.write('k', old, 1)
  storage.failAfter(1)
  await assert.rejects(store.write('k', 'b'.repeat(150_000), 2))
  storage.failAfter(Infinity)
  assert.deepEqual(await store.read('k'), { text: old, updatedAt: 1 })
})

test('a key that is absent or holds something else reads as null', async () => {
  const storage = memoryStorage({ odd: { text: 5 }, list: [] })
  const store = new TextStore(storage)
  assert.equal(await store.read('none'), null)
  assert.equal(await store.read('odd'), null)
  assert.equal(await store.read('list'), null)
})
