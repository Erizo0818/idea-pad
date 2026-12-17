// What the panel stores, module by module. Export, import, the recovery of lost data and every
// change of a format go through this list, so a new module has to be in it.
import type { JsonValue } from 'orca/host'
import { DRAFT_KEY, OPEN_KEY, promptIds, promptKey, readIndex, titleOf, writeIndex } from './pad'
import { readTasks, writeTasks } from './tasks'
import { reading, TextStore, type Storage } from './text-store'

export type Fields = { [field: string]: JsonValue }
export type Records = Map<string, Fields>

/** Turns one format into the next one. */
export type Step = {
  /** Reads the old format from `data`, and writes the new one to keys that start with `<module>@<format>`. */
  upgrade(data: Storage): Promise<void>
  /** Throws unless every record of the old format is in the new one, with all its fields. */
  check(data: Storage): Promise<void>
  /** Changes with each write of a version that knows only the old format. Empty when there is no such data. */
  stamp(data: Storage): Promise<string>
}

export type Module = {
  name: string
  /** Every key of the module, in every format. Keys of format 2 and later start with `<name>@<format>`. */
  owns(key: string): boolean
  /** The records by id: all of them, or those of `ids`. Throws for data that it does not understand. */
  read(data: Storage, ids?: readonly string[]): Promise<Records>
  /** Adds the records. One with a known id takes the place of the old one. */
  write(data: Storage, records: Records, now: number): Promise<void>
  /** Two records with the same content are the same. */
  content(record: Fields): string
  /** `steps[0]` makes format 2, and so on. `read` and `write` use the format that the last step makes. */
  steps: readonly Step[]
}

/** An id for a draft that has none: the pad stores the id only when the draft becomes a prompt. */
const draftId = (text: string): string => `draft-${fingerprint(text)}`

async function openId(data: Storage): Promise<string | null> {
  const open = (await reading(data.get(OPEN_KEY))) as { id?: unknown } | null
  return typeof open?.id === 'string' ? open.id : null
}

export const PROMPTS: Module = {
  name: 'prompt',
  owns: (key) => /^(?:(?:open|draft|index)(?:\/|$)|prompt[:@])/.test(key),

  async read(data, ids) {
    const texts = new TextStore(data)
    const records: Records = new Map()
    for (const id of ids ?? promptIds(await reading(data.keys()))) {
      const prompt = await reading(texts.read(promptKey(id)))
      if (prompt) records.set(id, { ...prompt })
    }
    const draft = await reading(texts.read(DRAFT_KEY))
    if (!draft?.text.trim()) return records
    const id = (await openId(data)) ?? draftId(draft.text)
    // Why: `draft` keeps its text after the draft became a prompt. Then it is no record of its own.
    if ((ids && !ids.includes(id)) || records.has(id) || (await reading(data.get(promptKey(id)))) !== null) return records
    return records.set(id, { ...draft, draft: true })
  },

  async write(data, records, now) {
    const texts = new TextStore(data)
    const entries = new Map<string, { id: string; title: string; updatedAt: number }>()
    for (const [id, { text, updatedAt, draft }] of records) {
      if (typeof text !== 'string' || typeof updatedAt !== 'number') throw new Error('a prompt is damaged')
      const open = draft ? await openId(data) : null
      // The pad here is empty, so the draft can be a draft again. `open` goes first: a draft without
      // its id would come in a second time when the first time was cut off.
      if (draft && (open === null || open === id) && !(await texts.read(DRAFT_KEY))?.text.trim()) {
        await data.set(OPEN_KEY, { id })
        await texts.write(DRAFT_KEY, text, updatedAt)
        continue
      }
      await texts.write(promptKey(id), text, updatedAt)
      entries.set(id, { id, title: titleOf(text), updatedAt })
    }
    if (entries.size) await writeIndex(data, [...entries.values(), ...(await readIndex(data)).filter((entry) => !entries.has(entry.id))], now)
  },

  content: ({ text }) => String(text),
  steps: []
}

const tasks: Module = {
  name: 'tasks',
  owns: (key) => /^tasks(?:[/@]|$)/.test(key),

  async read(data, ids) {
    const records = (await readTasks(data)).filter((record) => !ids || ids.includes(record.id))
    return new Map(records.map((record) => [record.id, record]))
  },

  async write(data, records, now) {
    if (!records.size) return
    const left = new Map(records)
    const list = (await readTasks(data)).map((record) => {
      const next = left.get(record.id)
      left.delete(record.id)
      return next ? { ...next, id: record.id } : record
    })
    await writeTasks(data, [...list, ...[...left].map(([id, record]) => ({ ...record, id }))], now)
  },

  content: ({ id: _, ...fields }) => JSON.stringify(Object.entries(fields).sort(([a], [b]) => (a < b ? -1 : 1))),
  steps: []
}

export const MODULES: readonly Module[] = [PROMPTS, tasks]

/** 53 bits of a text (cyrb53). Enough to tell versions of one record apart; it protects no secret. */
export function fingerprint(text: string): string {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    a = Math.imul(a ^ code, 2654435761)
    b = Math.imul(b ^ code, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}
