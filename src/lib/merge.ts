// Brings the records of one storage into another one. No record is lost: when both have another
// version of the same record, both versions stay.
import { fingerprint, type Module, type Records } from './modules'
import type { Storage } from './text-store'

export type Plan = {
  records: Records
  /** Records that only the other storage has. */
  added: number
  /** Records that differ, so that the other version comes in as a record of its own. */
  both: number
}

/** The fingerprint of each record by its id. */
export type Base = Readonly<Record<string, string>>

/**
 * Only reads. `base` is what both storages had when they parted. With it, a record that changed on
 * one side only takes that change, and does not become two records.
 */
export async function plan(module: Module, from: Storage, to: Storage, base: Base = {}): Promise<Plan> {
  const mark = (record: Parameters<Module['content']>[0]): string => fingerprint(module.content(record))
  const incoming = [...(await module.read(from))]
    .map(([id, record]) => ({ id, record, copyId: `${id}~${mark(record)}` }))
    .filter(({ id, record }) => base[id] !== mark(record))
  const result: Plan = { records: new Map(), added: 0, both: 0 }
  if (!incoming.length) return result
  const current = await module.read(to, incoming.flatMap(({ id, copyId }) => [id, copyId]))
  for (const { id, record, copyId } of incoming) {
    const mine = current.get(id)
    if (!mine) {
      result.records.set(id, record)
      result.added += 1
    } else if (module.content(mine) === module.content(record) || current.has(copyId)) {
      continue
    } else if (base[id] === mark(mine)) {
      result.records.set(id, record)
    } else {
      result.records.set(copyId, record)
      result.both += 1
    }
  }
  return result
}

export async function baseOf(module: Module, data: Storage): Promise<Base> {
  return Object.fromEntries([...(await module.read(data))].map(([id, record]) => [id, fingerprint(module.content(record))]))
}
