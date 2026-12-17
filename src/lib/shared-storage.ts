// Orca's storage, as every part of the panel uses it: each write also goes into the copy, and the
// panel hears what other windows change.
import type { StorageApi } from 'orca/host'
import type { Copy } from './copy'
import { headOf, isPartKey, timeOf, type Storage } from './text-store'

/** Orca takes 120 messages of a panel in 10 seconds. All long jobs together leave 30 of them to the reader. */
const WINDOW_MS = 10_000
const LONG_JOB_MESSAGES = 90
const TRIES = 12
/** So long after a value was read, a write needs no new proof that the data is still there. */
const TRUST_MS = 1_000

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** When the long jobs sent their last messages. */
const sent: number[] = []

async function takeTurn(wait: typeof sleep): Promise<void> {
  for (;;) {
    const now = Date.now()
    while (sent[0] !== undefined && sent[0] <= now - WINDOW_MS) sent.shift()
    if (sent.length < LONG_JOB_MESSAGES) return void sent.push(now)
    await wait(sent[0]! + WINDOW_MS - now)
  }
}

/** For a long job: it sends no more than its share, and asks again when Orca is busy all the same. */
export function patient(storage: Storage, wait = sleep): Storage {
  const ask = async <T>(call: () => Promise<T>): Promise<T> => {
    for (let tries = 1; ; tries += 1) {
      await takeTurn(wait)
      try {
        return await call()
      } catch (error) {
        const { retryable, retryAfterMs } = error as { retryable?: unknown; retryAfterMs?: unknown }
        if (retryable !== true || tries === TRIES) throw error
        await wait(typeof retryAfterMs === 'number' ? retryAfterMs : 1_000)
      }
    }
  }
  return {
    get: (key) => ask(() => storage.get(key)),
    set: (key, value) => ask(() => storage.set(key, value)),
    delete: (key) => ask(() => storage.delete(key)),
    keys: () => ask(() => storage.keys())
  }
}

/** The storage is on hold: a value is gone that nobody deleted, because Orca reads a damaged file as an empty one. */
export class LostError extends Error {}

/**
 * It starts on hold, and it goes on hold when a value is lost. The areas of the panel can neither
 * read nor write then: their next write would take the place of what can still come back.
 */
export class SharedStorage implements Storage {
  /** Changes of this panel that Orca has not announced yet. */
  private readonly own = new Map<string, number>()
  /** Keys that the copy got from this panel. */
  private readonly written = new Set<string>()
  /** Keys that had a value the last time. */
  private readonly seen = new Set<string>()
  /** When a value was last read. */
  private readAt = 0
  private onHold = true
  private lost: () => void = () => {}

  constructor(
    private readonly orca: Storage & Partial<Pick<StorageApi, 'onDidChange'>>,
    readonly copy: Copy,
    private readonly trust = TRUST_MS
  ) {}

  /** The way to Orca's storage that leaves the copy alone, and stays open on hold. */
  readonly bare: Storage = {
    get: (key) => this.orca.get(key),
    keys: () => this.orca.keys(),
    set: async (key, value) => {
      this.written.delete(key)
      await this.change(key, () => this.orca.set(key, value))
      this.seen.add(key)
    },
    delete: async (key) => {
      this.seen.delete(key)
      await this.change(key, () => this.orca.delete(key))
    }
  }

  /** The same with the copy. */
  readonly beneath: Storage = {
    ...this.bare,
    set: async (key, value) => {
      await this.bare.set(key, value)
      this.written.add(key)
      void this.copy.set(key, value)
    },
    // Why the copy first: a key that only the copy has counts as lost, and would come back.
    delete: async (key) => {
      await this.copy.delete(key)
      await this.bare.delete(key)
    }
  }

  get: Storage['get'] = async (key) => {
    this.assertOpen()
    const value = await this.orca.get(key)
    if (value !== null) {
      this.seen.add(key)
      this.readAt = Date.now()
    } else if (this.seen.has(key)) {
      this.hold()
      this.lost()
    }
    this.assertOpen()
    return value
  }

  keys: Storage['keys'] = async () => {
    this.assertOpen()
    return this.orca.keys()
  }

  set: Storage['set'] = async (key, value) => {
    await this.assertWhole()
    await this.beneath.set(key, value)
  }

  delete: Storage['delete'] = async (key) => {
    await this.assertWhole()
    await this.beneath.delete(key)
  }

  hold(): void {
    this.onHold = true
  }

  /** Nothing is lost, or the reader has answered. */
  release(): void {
    this.onHold = false
    this.seen.clear()
  }

  /** `listener` hears when a value is lost while the panel is open. */
  onLost(listener: () => void): void {
    this.lost = listener
  }

  /** `listener` gets each key that another window changed. Parts of a long text are left out. */
  onOthers(listener: (key: string) => void): void {
    this.orca.onDidChange?.(({ key }) => {
      const own = this.own.get(key) ?? 0
      if (own > 0) return void this.own.set(key, own - 1)
      // Another window can also delete a key.
      this.seen.delete(key)
      if (!isPartKey(key)) listener(key)
    })
  }

  /**
   * Brings the copy up to date with what a window without one wrote, or an older version of the
   * plugin. `times` says when a key was last written, so that a text the copy has is not read again.
   */
  async refreshCopy(times: ReadonlyMap<string, number>): Promise<void> {
    const storage = patient(this.orca)
    const held = await this.copy.all()
    if (!held) return
    // Why parts first: when this is cut off, the old time of the text says that it is not finished.
    const keys = (await storage.keys()).sort((a, b) => Number(isPartKey(b)) - Number(isPartKey(a)))
    // Why only parts that a text left behind: a text that only the copy has can be a lost one.
    for (const key of Object.keys(held)) if (!keys.includes(key) && keys.includes(headOf(key))) await this.copy.delete(key)
    for (const key of keys) {
      const head = headOf(key)
      if (key in held && timeOf(held[head]) === times.get(head)) continue
      const value = await storage.get(key)
      // Why not when it was written here: the copy has the newer value already.
      if (value !== null && !this.written.has(key)) await this.copy.set(key, value)
    }
  }

  private assertOpen(): void {
    if (this.onHold) throw new LostError('stored data is missing')
  }

  /** For a write that no read came before: a value that was there must still be there. */
  private async assertWhole(): Promise<void> {
    this.assertOpen()
    const [witness] = this.seen
    if (witness !== undefined && Date.now() - this.readAt >= this.trust) await this.get(witness)
  }

  private async change(key: string, write: () => Promise<void>): Promise<void> {
    const count = (by: number): void => void this.own.set(key, Math.max(0, (this.own.get(key) ?? 0) + by))
    count(1)
    try {
      await write()
    } catch (error) {
      count(-1)
      throw error
    }
  }
}
