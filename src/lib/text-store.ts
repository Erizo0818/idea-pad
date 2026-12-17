// Keeps texts of any length in Orca's plugin storage. Orca refuses a panel message over 64 KB,
// so a longer text is kept in parts.
import type { StorageApi } from 'orca/host'

export type Storage = Pick<StorageApi, 'get' | 'set' | 'delete' | 'keys'>
export type StoredText = { text: string; updatedAt: number }

/** Stored text could not be read. Any other failure is a write that did not work. */
export class ReadError extends Error {}

export function reading<T>(read: Promise<T>): Promise<T> {
  return read.catch((error: unknown) => {
    throw new ReadError(error instanceof Error ? error.message : String(error), { cause: error })
  })
}

/** Parts go to the slot that is not in use, so a write that is cut off leaves the old text whole. */
type Slot = 'a' | 'b'
type Head = { updatedAt: number } & ({ text: string } | { slot: Slot; parts: number })

/** UTF-8 bytes in one part: 64 KB less room for the message around it. */
export const PART_BYTES = 60_000

function utf8Length(char: string): number {
  const code = char.codePointAt(0)!
  return code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4
}

export function splitText(text: string, limit = PART_BYTES): string[] {
  const parts: string[] = []
  let start = 0
  let end = 0
  let bytes = 0
  for (const char of text) {
    const size = utf8Length(char)
    if (bytes + size > limit) {
      parts.push(text.slice(start, end))
      start = end
      bytes = 0
    }
    end += char.length
    bytes += size
  }
  parts.push(text.slice(start))
  return parts
}

const partKey = (key: string, slot: Slot, index: number): string => `${key}/${slot}/${index}`
export const isPartKey = (key: string): boolean => key.includes('/')
/** The key of the text that a part belongs to. Any other key stays as it is. */
export const headOf = (key: string): string => key.split('/')[0]!

/** When the text was last written. Zero for a value that is no text. */
export const timeOf = (value: unknown): number => asHead(value)?.updatedAt ?? 0

/** Where the parts of a long text are. Empty for any other value. */
export function partsOf(key: string, value: unknown): string[] {
  const head = asHead(value)
  return head && 'slot' in head ? Array.from({ length: head.parts }, (_, index) => partKey(key, head.slot, index)) : []
}

/** False when a long text lacks one of its parts. */
export const isWhole = (key: string, data: Readonly<Record<string, unknown>>): boolean =>
  partsOf(key, data[key]).every((part) => typeof data[part] === 'string')

function asHead(value: unknown): Head | null {
  if (typeof value !== 'object' || value === null) return null
  const { updatedAt, text, slot, parts } = value as Record<string, unknown>
  if (typeof updatedAt !== 'number') return null
  if (typeof text === 'string') return { updatedAt, text }
  return (slot === 'a' || slot === 'b') && typeof parts === 'number' ? { updatedAt, slot, parts } : null
}

export class TextStore {
  constructor(private readonly storage: Storage) {}

  async read(key: string): Promise<StoredText | null> {
    const head = asHead(await this.storage.get(key))
    if (!head) return null
    if ('text' in head) return head
    let text = ''
    for (let index = 0; index < head.parts; index += 1) {
      const part = await this.storage.get(partKey(key, head.slot, index))
      if (typeof part !== 'string') throw new Error(`part ${index + 1} of ${head.parts} is missing`)
      text += part
    }
    return { text, updatedAt: head.updatedAt }
  }

  async write(key: string, text: string, updatedAt: number): Promise<void> {
    const before = asHead(await this.storage.get(key))
    const parts = splitText(text)
    if (parts.length === 1) {
      await this.storage.set(key, { updatedAt, text })
    } else {
      const slot: Slot = before && 'slot' in before && before.slot === 'a' ? 'b' : 'a'
      for (const [index, part] of parts.entries()) await this.storage.set(partKey(key, slot, index), part)
      await this.storage.set(key, { updatedAt, slot, parts: parts.length })
    }
    if (!before || !('slot' in before)) return
    for (let index = 0; index < before.parts; index += 1) {
      // Why ignored: the new text is in place. A part that stays only takes space.
      await this.storage.delete(partKey(key, before.slot, index)).catch(() => undefined)
    }
  }
}
