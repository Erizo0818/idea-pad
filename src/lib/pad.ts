// The prompt that is open in the pad, and the history of saved prompts. No DOM and no timers:
// src/panel.ts decides when to autosave.
import { inTurn } from './lock'
import { isPartKey, reading, ReadError, TextStore, type Storage, type StoredText } from './text-store'

export type Entry = { id: string; title: string; updatedAt: number }

export const OPEN_KEY = 'open'
export const DRAFT_KEY = 'draft'
const INDEX_KEY = 'index'
const PROMPT_PREFIX = 'prompt:'
const TITLE_LENGTH = 80

export const promptKey = (id: string): string => PROMPT_PREFIX + id
export const promptIds = (keys: readonly string[]): string[] =>
  keys.filter((key) => key.startsWith(PROMPT_PREFIX) && !isPartKey(key)).map((key) => key.slice(PROMPT_PREFIX.length))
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

export const readIndex = async (data: Storage): Promise<Entry[]> => asEntries((await reading(new TextStore(data).read(INDEX_KEY)))?.text)

export const writeIndex = (data: Storage, entries: readonly Entry[], now: number): Promise<void> =>
  new TextStore(data).write(INDEX_KEY, JSON.stringify(entries), now)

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

  /** A change of this key in another window can change the text of the pad. */
  isAbout(key: string): boolean {
    return key === promptKey(this.id) || (!this.saved && key === DRAFT_KEY)
  }

  /** Puts back what was open when the panel closed. */
  open(): Promise<void> {
    return this.run(async () => {
      const id = (await this.openId()) ?? this.newId()
      const prompt = await this.readText(promptKey(id))
      if (prompt) this.show(id, prompt.text, true)
      else this.show(id, (await this.readText(DRAFT_KEY))?.text ?? '', false)
    })
  }

  /** Reads the text again after another window changed it. What the reader typed here stays. True for a new text. */
  refresh(): Promise<boolean> {
    return this.run(async () => {
      const isOurs = (): boolean => this.pending || this.held
      if (isOurs()) return false
      const before = this.text
      const prompt = await this.readText(promptKey(this.id))
      const next = prompt ? { id: this.id, text: prompt.text } : this.saved ? null : await this.readDraft()
      if (!next || isOurs()) return false
      this.show(next.id, next.text, prompt !== null)
      return next.text !== before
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
      const known = await readIndex(this.storage)
      const ids = promptIds(await reading(this.storage.keys()))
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
      if (repaired) await writeIndex(this.storage, entries, this.now())
      return entries.sort((a, b) => b.updatedAt - a.updatedAt)
    })
  }

  /** One job at a time: a save that starts during another must see its result. */
  private run<T>(job: () => Promise<T>): Promise<T> {
    const result = this.queue.then(() => inTurn('prompt', job))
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
    const others = (await readIndex(this.storage)).filter((item) => item.id !== entry.id)
    await writeIndex(this.storage, [entry, ...others], this.now())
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

  /** The stored draft. Null when it is not the one in this pad: another window went on to a new prompt. */
  private async readDraft(): Promise<{ id: string; text: string } | null> {
    const id = (await this.openId()) ?? this.id
    if (id !== this.id && (!this.blank || (await this.readText(promptKey(id))))) return null
    const draft = await this.readText(DRAFT_KEY)
    return draft && { id, text: draft.text }
  }

  private async openId(): Promise<string | null> {
    const open = (await reading(this.storage.get(OPEN_KEY))) as { id?: unknown } | null
    return typeof open?.id === 'string' ? open.id : null
  }

  private readText(key: string): Promise<StoredText | null> {
    return reading(this.texts.read(key))
  }
}
