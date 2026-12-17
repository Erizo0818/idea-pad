// The format of each module's data. A new format goes to new keys, and the old keys stay as they
// are. So a change that is cut off harms nothing, and an older version still finds its own data.
import type { JsonValue } from 'orca/host'
import { layer, type Layer } from './layer'
import { inTurn } from './lock'
import { baseOf, plan, type Base } from './merge'
import type { Module } from './modules'
import { reading, TextStore, type Storage } from './text-store'

/**
 * `format` is the one in use. `stamps` tells for each older format what its data was when it was
 * last taken over: a version that knows only that format can have written since then.
 */
type Entry = { format: number; stamps: Record<string, string> }

export type State =
  | { name: 'ready' }
  /** A newer version of the plugin wrote the data. `hasOld`: what it left behind for this version can be opened. */
  | { name: 'newer'; hasOld: boolean }
  | { name: 'failed'; error: unknown }

/** Absent while every module has format 1, as in the versions before there was this key. */
export const FORMATS_KEY = 'formats'
const baseKey = (module: Module): string => `base:${module.name}`
/** Keys that say how the data is stored. They hold no record. */
export const isBookkeeping = (key: string): boolean => key === FORMATS_KEY || key.startsWith('base:')

function formatOf(module: Module, key: string): number {
  const rest = key.startsWith(`${module.name}@`) ? Number.parseInt(key.slice(module.name.length + 1), 10) : 1
  return Number.isNaN(rest) ? 1 : rest
}

async function readFormats(data: Storage): Promise<Record<string, Entry>> {
  const stored = await reading(data.get(FORMATS_KEY))
  return typeof stored === 'object' && stored !== null && !Array.isArray(stored) ? (stored as Record<string, Entry>) : {}
}

/** Brings the data of a module to the format that this version uses. It does nothing when that is in use already. */
export async function prepare(module: Module, data: Storage, now: number): Promise<State> {
  try {
    return await inTurn('formats', async () => {
      const target = module.steps.length + 1
      const { format, stamps } = (await readFormats(data))[module.name] ?? { format: 1, stamps: {} }
      if (format > target) {
        const keys = await reading(data.keys())
        return { name: 'newer', hasOld: keys.some((key) => module.owns(key) && formatOf(module, key) === target) }
      }
      if (format < target) await takeNewFormat(module, data, format, now)
      else await takeOldChanges(module, data, stamps, now)
      return { name: 'ready' }
    })
  } catch (error) {
    return { name: 'failed', error }
  }
}

/** The data as the steps from `format` on make it. Only in memory. */
async function upgraded(module: Module, data: Storage, format: number): Promise<Layer> {
  const made = layer({}, data, (key) => module.owns(key) && formatOf(module, key) > format)
  for (const [index, step] of module.steps.entries()) {
    const next = index + 2
    if (next <= format) continue
    await step.upgrade(made)
    await step.check(made)
    const wrong = [...made.data.keys()].find((key) => !module.owns(key) || formatOf(module, key) <= format || formatOf(module, key) > next)
    if (wrong !== undefined) throw new Error(`the step to format ${next} of ${module.name} wrote the key ${wrong}`)
  }
  return made
}

async function takeNewFormat(module: Module, data: Storage, format: number, now: number): Promise<void> {
  const target = module.steps.length + 1
  const isNew = (key: string): boolean => module.owns(key) && formatOf(module, key) > format
  const clear = async (): Promise<void> => {
    for (const key of (await data.keys()).filter(isNew)) await data.delete(key)
  }
  const made = await upgraded(module, data, format)
  // What an attempt that was cut off left behind.
  await clear()
  try {
    for (const [key, value] of made.data) if (formatOf(module, key) === target) await writeChecked(data, key, value)
    await settle(module, data, await baseOf(module, data), now)
  } catch (error) {
    // Why: half of the new data helps nobody, and it can fill the storage.
    await clear().catch(() => undefined)
    throw error
  }
}

/** After a rollback: what the older version changed since its data was last taken over comes in too. */
async function takeOldChanges(module: Module, data: Storage, stamps: Entry['stamps'], now: number): Promise<void> {
  const current = await stampsOf(module, data)
  const changed = Object.keys(current).filter((format) => current[format] !== '' && current[format] !== stamps[format])
  if (!changed.length) return
  const base = await readBase(module, data)
  let next = base
  for (const format of changed) {
    const old = await upgraded(module, data, Number(format))
    await module.write(data, (await plan(module, old, data, base)).records, now)
    next = { ...next, ...(await baseOf(module, old)) }
  }
  await settle(module, data, next, now)
}

/** Last of all: from here on the new format is the one in use. */
async function settle(module: Module, data: Storage, base: Base, now: number): Promise<void> {
  await new TextStore(data).write(baseKey(module), JSON.stringify(base), now)
  const entry: Entry = { format: module.steps.length + 1, stamps: await stampsOf(module, data) }
  await data.set(FORMATS_KEY, { ...(await readFormats(data)), [module.name]: entry })
}

async function stampsOf(module: Module, data: Storage): Promise<Entry['stamps']> {
  const stamps: Entry['stamps'] = {}
  for (const [index, step] of module.steps.entries()) stamps[index + 1] = await reading(step.stamp(data))
  return stamps
}

async function readBase(module: Module, data: Storage): Promise<Base> {
  const stored = await reading(new TextStore(data).read(baseKey(module)))
  return stored ? (JSON.parse(stored.text) as Base) : {}
}

async function writeChecked(data: Storage, key: string, value: JsonValue): Promise<void> {
  await data.set(key, value)
  if (JSON.stringify(await data.get(key)) !== JSON.stringify(value)) throw new Error(`${key} did not read back as it was written`)
}
