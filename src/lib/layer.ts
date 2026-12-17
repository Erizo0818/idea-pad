// A storage in memory. It can lie over another storage, which it reads and never changes.
import type { JsonValue } from 'orca/host'
import type { Storage } from './text-store'

export type Data = Record<string, JsonValue>
export type Layer = Storage & { readonly data: Map<string, JsonValue> }

const NOTHING: Storage = { get: async () => null, set: async () => {}, delete: async () => {}, keys: async () => [] }

/** `hidden` keys of the storage below look as if they were not there. */
export function layer(data: Data = {}, below: Storage = NOTHING, hidden: (key: string) => boolean = () => false): Layer {
  const own = new Map<string, JsonValue>(Object.entries(structuredClone(data)))
  const gone = new Set<string>()
  const isGone = (key: string): boolean => gone.has(key) || hidden(key)
  return {
    data: own,
    get: async (key) => (own.has(key) ? structuredClone(own.get(key)!) : isGone(key) ? null : below.get(key)),
    set: async (key, value) => void own.set(key, structuredClone(value)),
    delete: async (key) => {
      own.delete(key)
      gone.add(key)
    },
    keys: async () => [...new Set([...own.keys(), ...(await below.keys()).filter((key) => !isGone(key))])]
  }
}
