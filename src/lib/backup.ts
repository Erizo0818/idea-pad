// The data as one file, for the reader to keep or to take to another place, and the way back in.
import type { JsonValue } from 'orca/host'
import type { Copy } from './copy'
import { FORMATS_KEY, isBookkeeping, prepare } from './formats'
import { layer, type Data } from './layer'
import { inTurn } from './lock'
import { plan, type Plan } from './merge'
import { MODULES, PROMPTS, type Module } from './modules'
import { DRAFT_KEY, OPEN_KEY, promptKey } from './pad'
import { headOf, isPartKey, isWhole, partsOf, type Storage } from './text-store'

/** How many records of each module. */
export type Counts = Record<string, number>
export type Result = { added: Counts; both: number }
export type Lost = { data: Data; counts: Counts }

/** The file is not one that this panel made. */
export class BadFileError extends Error {}
/** The file comes from a newer version of the plugin. */
export class NewerFileError extends Error {}

const APP = 'idea-pad'
const FILE_VERSION = 1

/** Why both at once: a change in between could leave a long text with parts of two versions. */
const whileNothingChanges = <T>(job: () => Promise<T>): Promise<T> => inTurn('prompt', () => inTurn('tasks', job))

/** Everything that is stored. One text at a time, so that a change in between does not have to wait for all of them. */
export async function collect(storage: Storage, signal?: AbortSignal): Promise<Data> {
  const data: Data = {}
  const keys = await storage.keys()
  for (const head of new Set(keys.map(headOf))) {
    signal?.throwIfAborted()
    await whileNothingChanges(async () => {
      const value = await storage.get(head)
      if (value !== null) data[head] = value
      const parts = new Set([...partsOf(head, value), ...keys.filter((key) => key !== head && headOf(key) === head)])
      for (const key of parts) {
        const part = await storage.get(key)
        if (part !== null) data[key] = part
      }
    })
  }
  return data
}

export const toFile = (data: Data, now: Date): string =>
  JSON.stringify({ app: APP, file: FILE_VERSION, savedAt: now.toISOString(), data }, null, 2)

export function fromFile(text: string): Data {
  let file: { app?: unknown; file?: unknown; data?: unknown } | null
  try {
    file = JSON.parse(text)
  } catch {
    throw new BadFileError('not JSON')
  }
  if (file?.app !== APP || typeof file.data !== 'object' || file.data === null || Array.isArray(file.data)) throw new BadFileError('not a file of Idea Pad')
  if (file.file !== FILE_VERSION) throw new NewerFileError()
  return file.data as Data
}

export async function count(data: Data, modules = MODULES): Promise<Counts> {
  const counts: Counts = {}
  for (const module of modules) counts[module.name] = (await module.read(layer(data))).size
  return counts
}

/** Adds what `data` has and `storage` lacks. Everything is read and checked before the first write. */
export async function bringIn(data: Data, storage: Storage, now: number, modules = MODULES): Promise<Result> {
  const from = layer(data)
  if (Object.keys(data).some((key) => !isBookkeeping(key) && !modules.some((module) => module.owns(key)))) throw new NewerFileError()
  for (const module of modules) {
    const state = await prepare(module, from, now)
    if (state.name === 'newer') throw new NewerFileError()
    if (state.name === 'failed') throw state.error
  }
  // Why: new data without its format looks like a change of the format that was cut off.
  for (const module of modules) {
    const state = await prepare(module, storage, now)
    if (state.name === 'failed') throw state.error
  }
  return whileNothingChanges(async () => {
    const plans: [Module, Plan][] = []
    for (const module of modules) plans.push([module, await plan(module, from, storage)])
    for (const [module, { records }] of plans) await module.write(storage, records, now)
    return {
      added: Object.fromEntries(plans.map(([module, { added }]) => [module.name, added])),
      both: plans.reduce((sum, [, { both }]) => sum + both, 0)
    }
  })
}

/**
 * What the copy has and the storage lost. The panel never deletes the first key of a text without
 * the copy, so a key that only the copy has was lost with Orca's file. Null when nothing is missing.
 */
export async function findLost(storage: Storage, copy: Copy, modules = MODULES): Promise<Lost | null> {
  const held = (await copy.all()) ?? {}
  const keys = new Set(await storage.keys())
  const lost = Object.keys(held).filter((key) => !isPartKey(key) && !isBookkeeping(key) && !keys.has(key) && isWhole(key, held))
  if (!lost.length) return null
  // `open` names the draft.
  const data = pick(held, (key) => lost.includes(headOf(key)) || key === OPEN_KEY || isBookkeeping(key))
  const from = layer(data)
  const counts: Counts = {}
  // Why a key that cannot be read counts too: another version of the plugin can read it.
  let isAny = lost.some((key) => !modules.some((module) => module.owns(key)))
  for (const module of modules) {
    const number = await countReadable(module, from)
    counts[module.name] = number ?? 0
    isAny ||= number === null ? lost.some((key) => module.owns(key)) : number > 0
  }
  return isAny ? { data, counts } : null
}

async function countReadable(module: Module, data: Storage): Promise<number | null> {
  if ((await prepare(module, data, 0)).name !== 'ready') return null
  return module.read(data).then((records) => records.size, () => null)
}

/** Takes the lost keys out of the copy, so that they do not count as lost any more. Nothing can bring them back. */
export async function giveUp({ data }: Lost, copy: Copy): Promise<void> {
  for (const key of Object.keys(data)) await copy.delete(key)
}

/**
 * Puts the lost keys back as they were, so that it works for every format. `storage` must leave the
 * copy alone: until everything is back, the copy is the only whole version. When this is cut off at
 * any write, the next time does the rest.
 */
export async function restore({ data }: Lost, storage: Storage, copy: Copy, now: number): Promise<void> {
  const known = new Set(await storage.keys())
  const isPad = (key: string): boolean => key === OPEN_KEY || headOf(key) === DRAFT_KEY
  const isPadInUse = known.has(OPEN_KEY) || known.has(DRAFT_KEY)
  // Why the formats first: data in a new key without them looks like a change of the format that was
  // cut off. Why the first key of a text after its parts: from then on it does not count as lost.
  const rank = (key: string): number => (key === FORMATS_KEY ? 0 : (isBookkeeping(key) ? 1 : 3) + Number(!isPartKey(key)))
  const missing = Object.keys(data).filter((key) => !known.has(headOf(key)) && !(isPadInUse && isPad(key)))
  for (const key of missing.sort((a, b) => rank(a) - rank(b))) await storage.set(key, data[key]!)
  if (isPadInUse) {
    // The pad can have another draft by now. Then the lost one goes into the history.
    const drafts = [...(await PROMPTS.read(layer(data)))].filter(([id, { draft }]) => draft && !known.has(promptKey(id)))
    await PROMPTS.write(storage, new Map(drafts), now)
  }
  // Why: that draft has another key now. The old one would look lost for ever.
  const keys = new Set(await storage.keys())
  for (const key of Object.keys(data)) if (!keys.has(key)) await copy.delete(key)
}

const pick = (data: Data, wanted: (key: string) => boolean): Data =>
  Object.fromEntries(Object.entries(data).filter(([key]) => wanted(key))) as Record<string, JsonValue>
