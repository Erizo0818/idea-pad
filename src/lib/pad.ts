// The prompt that is open in the pad, and the history of saved prompts. No DOM and no timers:
// src/panel.ts decides when to autosave.
import { isPartKey, TextStore, type Storage, type StoredText } from './text-store'

/** Stored text could not be read. Any other failure is a write that did not work. */
export class ReadError extends Error {}

export type Entry = { id: string; title: string; updatedAt: number }

const OPEN_KEY = 'open'
const DRAFT_KEY = 'draft'
const INDEX_KEY = 'index'
const PROMPT_PREFIX = 'prompt:'
const TITLE_LENGTH = 80

const promptKey = (id: string): string => PROMPT_PREFIX + id
const isBlank = (text: string): boolean => text.trim() === ''

/** The first line that says something: a line with only a tag or a code fence is passed over. */
export function titleOf(text: string): string {
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean)
  const line = lines.find((item) => !/^(?:<[^<>]*>|`{3,}.*|~{3,}.*|-{3,})$/.test(item)) ?? lines[0] ?? ''
  return Array.from(line.replace(/^#{1,6}\s+/, '')).slice(0, TITLE_LENGTH).join('')
}

function asEntries(json: string | undefined): Entry[] {
  try {
    const value: unknown = JSON.parse(json ?? '[]')
    return Array.isArray(value) ? value.filter((item) => typeof item?.id === 'string') : []
  } catch {
    // Why empty: `list` builds the entries again from the prompts themselves.
    return []
  }
}

/**
 * What is stored:
 * - `open`: the id of the prompt in the pad;
 * - `prompt:<id>`: a saved prompt;
 * - `draft`: the text in the pad while `prompt:<id>` does not exist yet;
 * - `index`: the titles and times the history shows, so that it does not read every prompt.
 */
export class Pad {
  id = ''
  text = ''
  /** The prompt is in the history, so autosave updates it there. */
  saved = false
  private stored = ''
  private storedAt = 0
  private entryDue = false
  private queue: Promise<unknown> = Promise.resolve()
  private readonly texts: TextStore

  constructor(
    private readonly storage: Storage,
    private readonly now: () => number = Date.now,
    private readonly newId: () => string = () => crypto.randomUUID()
  ) {
    this.texts = new TextStore(storage)
  }

  get blank(): boolean {
    return isBlank(this.text)
  }

  /** A saved prompt that was cleared. The history keeps its last text: there is no way to get it back. */
  get held(): boolean {
    return this.saved && this.blank
  }

  get pending(): boolean {
    return (this.text !== this.stored && !this.held) || this.entryDue
  }

  /** Puts back what was open when the panel closed. */
  open(): Promise<void> {
    return this.run(async () => {
      const open = (await this.reading(this.storage.get(OPEN_KEY))) as { id?: unknown } | null
      const id = typeof open?.id === 'string' ? open.id : this.newId()
      const prompt = await this.readText(promptKey(id))
      if (prompt) this.show(id, prompt.text, true)
      else this.show(id, (await this.readText(DRAFT_KEY))?.text ?? '', false)
    })
  }

  /** Autosave: a draft stays a draft, and a saved prompt is updated in the history. */
  flush(): Promise<void> {
    return this.run(() => this.writeText())
  }

  /** Puts the draft into the history. */
  save(): Promise<void> {
    return this.run(async () => void (await this.commit()))
  }

  /** Opens a saved prompt. True when the text that was open went into the history for the first time. */
  select(id: string): Promise<boolean> {
    return this.run(async () => {
      if (id === this.id) return false
      const next = await this.readText(promptKey(id))
      if (!next) throw new ReadError(`prompt ${id} is missing`)
      const added = await this.commit()
      await this.storage.set(OPEN_KEY, { id })
      this.show(id, next.text, true)
      return added
    })
  }

  /** Opens an empty pad. True as for `select`. */
  fresh(): Promise<boolean> {
    return this.run(async () => {
      if (!this.saved && this.blank) return false
      const added = await this.commit()
      const id = this.newId()
      // Why in this order: until `open` changes, it names a saved prompt, and `draft` is not read.
      await this.texts.write(DRAFT_KEY, '', this.now())
      await this.storage.set(OPEN_KEY, { id })
      // Typed while the writes above ran.
      await this.writeText()
      this.show(id, '', false)
      return added
    })
  }

  /** The saved prompts, newest first. */
  list(): Promise<Entry[]> {
    return this.run(async () => {
      const known = await this.readIndex()
      const keys = await this.reading(this.storage.keys())
      const ids = keys.filter((key) => key.startsWith(PROMPT_PREFIX) && !isPartKey(key)).map((key) => key.slice(PROMPT_PREFIX.length))
      const entries: Entry[] = []
      let repaired = false
      for (const id of ids) {
        const entry = known.find((item) => item.id === id)
        if (entry) {
          entries.push(entry)
          continue
        }
        // Why: the panel can close between the write of a prompt and the write of the index.
        const prompt = await this.readText(promptKey(id))
        if (!prompt) continue
        entries.push({ id, title: titleOf(prompt.text), updatedAt: prompt.updatedAt })
        repaired = true
      }
      if (repaired) await this.writeIndex(entries)
      return entries.sort((a, b) => b.updatedAt - a.updatedAt)
    })
  }

  /** One job at a time: a save that starts during another must see its result. */
  private run<T>(job: () => Promise<T>): Promise<T> {
    const result = this.queue.then(job)
    this.queue = result.catch(() => undefined)
    return result
  }

  private show(id: string, text: string, saved: boolean): void {
    this.id = id
    this.text = text
    this.stored = text
    this.saved = saved
    this.entryDue = false
  }

  private async writeText(): Promise<void> {
    while (this.text !== this.stored && !this.held) {
      const { text } = this
      if (this.saved) await this.writePrompt(text)
      else {
        await this.texts.write(DRAFT_KEY, text, this.now())
        this.stored = text
      }
    }
    if (!this.entryDue) return
    const entry = { id: this.id, title: titleOf(this.stored), updatedAt: this.storedAt }
    const others = (await this.readIndex()).filter((item) => item.id !== entry.id)
    await this.writeIndex([entry, ...others])
    this.entryDue = false
  }

  private async writePrompt(text: string): Promise<void> {
    const at = this.now()
    await this.texts.write(promptKey(this.id), text, at)
    this.saved = true
    this.stored = text
    this.storedAt = at
    this.entryDue = true
  }

  /** True when the draft became a prompt of the history. */
  private async commit(): Promise<boolean> {
    const added = !this.saved && !this.blank
    if (added) {
      await this.storage.set(OPEN_KEY, { id: this.id })
      await this.writePrompt(this.text)
    }
    await this.writeText()
    return added
  }

  private readText(key: string): Promise<StoredText | null> {
    return this.reading(this.texts.read(key))
  }

  private reading<T>(read: Promise<T>): Promise<T> {
    return read.catch((error: unknown) => {
      throw new ReadError(error instanceof Error ? error.message : String(error), { cause: error })
    })
  }

  private async readIndex(): Promise<Entry[]> {
    return asEntries((await this.readText(INDEX_KEY))?.text)
  }

  private writeIndex(entries: Entry[]): Promise<void> {
    return this.texts.write(INDEX_KEY, JSON.stringify(entries), this.now())
  }
}
