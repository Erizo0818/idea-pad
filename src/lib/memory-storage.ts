// Storage for the tests, with Orca's limit on the size of one panel message.
import type { JsonValue } from 'orca/host'
import type { Copy } from './copy'
import type { Data } from './layer'
import type { Storage } from './text-store'

const MESSAGE_BYTES = 64 * 1024

export type MemoryStorage = Storage & {
  data: Map<string, JsonValue>
  /** Lets this many more writes through, then refuses the rest. */
  failAfter(writes: number): void
}

export function memoryStorage(initial: Record<string, JsonValue> = {}): MemoryStorage {
  const data = new Map(Object.entries(initial))
  let writesLeft = Infinity
  return {
    data,
    failAfter: (writes) => void (writesLeft = writes),
    get: async (key) => structuredClone(data.get(key) ?? null),
    set: async (key, value) => {
      if (new TextEncoder().encode(key + JSON.stringify(value)).length > MESSAGE_BYTES) throw new Error('panel message exceeds the size limit')
      if (writesLeft <= 0) throw new Error('storage exceeds 5242880 bytes')
      writesLeft -= 1
      data.set(key, structuredClone(value))
    },
    delete: async (key) => void data.delete(key),
    keys: async () => [...data.keys()]
  }
}

/** The copy, without a browser. */
export function memoryCopy(): Copy & { held: Data } {
  const held: Data = {}
  return {
    held,
    all: async () => structuredClone(held),
    set: async (key, value) => void (held[key] = structuredClone(value)),
    delete: async (key) => void delete held[key]
  }
}
