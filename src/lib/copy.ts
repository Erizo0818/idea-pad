// A copy of the stored data outside Orca's data file. Orca reads a damaged file as an empty one, and
// the next write replaces it. With the copy, the panel notices the loss and can put the data back.
import type { JsonValue } from 'orca/host'
import type { Data } from './layer'

/** Nothing here rejects: the panel works without a copy, for example in a browser client. */
export type Copy = {
  /** Null when there is no place for a copy. */
  all(): Promise<Data | null>
  set(key: string, value: JsonValue): Promise<void>
  delete(key: string): Promise<void>
}

const STORE = 'values'
/** A database that does not open by then counts as one that is not there. */
const OPEN_MS = 3_000

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function open(name: string): Promise<IDBDatabase> {
  const request = indexedDB.open(name, 1)
  request.onupgradeneeded = () => request.result.createObjectStore(STORE)
  return Promise.race([
    done(request),
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('the copy does not open')), OPEN_MS))
  ])
}

export function browserCopy(name = 'idea-pad'): Copy {
  let opening: Promise<IDBDatabase> | undefined
  const run = async <T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => Promise<T>): Promise<T | undefined> => {
    try {
      const database = await (opening ??= open(name))
      return await work(database.transaction(STORE, mode).objectStore(STORE))
    } catch {
      return undefined
    }
  }
  return {
    async all() {
      const held = await run('readonly', (store) => Promise.all([done(store.getAllKeys()), done<JsonValue[]>(store.getAll())]))
      return held ? Object.fromEntries(held[0].map((key, index) => [String(key), held[1][index]!])) : null
    },
    set: async (key, value) => void (await run('readwrite', (store) => done(store.put(value, key)))),
    delete: async (key) => void (await run('readwrite', (store) => done(store.delete(key))))
  }
}
