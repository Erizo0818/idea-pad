// The dialog behind the data button: all data as a file, and the way back in.
import { byId } from './dom'
import { ExportButton } from './export-button'
import { BadFileError, bringIn, collect, count, fromFile, NewerFileError, type Counts } from './lib/backup'
import { reasonText, TEXT, type Lang, type Text } from './lib/i18n'
import { patient } from './lib/shared-storage'
import { storage } from './storage'

export type Hooks = {
  /** Stores what the reader typed, when that is possible. */
  save(): Promise<unknown>
  /** The stored data has changed. */
  imported(): void
}

/** Orca keeps 5 MB for a plugin. Its data can take more room in a file. */
const MAX_FILE_BYTES = 20_000_000

const openButton = byId<HTMLButtonElement>('data')
const dialog = byId<HTMLDialogElement>('data-dialog')
const holds = byId('data-holds')
const result = byId('data-result')
const importButton = byId<HTMLButtonElement>('import')
const closeButton = byId<HTMLButtonElement>('close-data')
const picker = byId<HTMLInputElement>('import-file')

const slow = patient(storage)
let text: Text = TEXT.en
let hooks: Hooks
/** Null while the data is read, or when that did not work. */
let counts: Counts | null = null
let importing = false
/** Stops the reading when the reader closes the dialog. */
let reading = new AbortController()

const exporter = new ExportButton(byId<HTMLButtonElement>('export'), () => text, say)

function say(message: string, bad = false): void {
  result.textContent = message
  result.classList.toggle('wrong', bad)
}

function draw(): void {
  holds.textContent = counts ? text.dataHolds(text.counts(counts)) : text.dataReading
  importButton.disabled = closeButton.disabled = importing
}

/** What was read before can be out of date. */
function forget(): void {
  counts = null
  exporter.offer(null)
  draw()
}

async function read(): Promise<void> {
  forget()
  reading.abort()
  const { signal } = (reading = new AbortController())
  // Why: the reader can close the dialog during an import.
  if (!dialog.open) return
  try {
    const data = await collect(slow, signal)
    const found = await count(data)
    if (signal.aborted) return
    counts = found
    exporter.offer(data)
    draw()
  } catch (error) {
    if (!signal.aborted) holds.textContent = text.readFailed(reasonText(text, error))
  }
}

async function open(): Promise<void> {
  say('')
  forget()
  dialog.showModal()
  await hooks.save()
  await read()
}

/** Adds the content of the file. It never replaces or removes what is here. */
async function importFile(file: File): Promise<void> {
  importing = true
  say(text.importing)
  draw()
  try {
    if (file.size > MAX_FILE_BYTES) throw new BadFileError('too large')
    const data = fromFile(await file.text())
    await hooks.save()
    const { added, both } = await bringIn(data, slow, Date.now())
    const anyAdded = Object.values(added).some((number) => number > 0)
    say([anyAdded && text.imported(text.counts(added)), both > 0 && text.importedBoth(both)].filter(Boolean).join(' ') || text.importedNothing)
  } catch (error) {
    const isBad = error instanceof BadFileError
    say(isBad ? text.badFile : error instanceof NewerFileError ? text.newerFile : text.importFailed(reasonText(text, error)), true)
  } finally {
    importing = false
    draw()
  }
  hooks.imported()
  await read()
}

openButton.addEventListener('click', () => void open())
closeButton.addEventListener('click', () => dialog.close())
dialog.addEventListener('close', () => reading.abort())
dialog.addEventListener('cancel', (event) => {
  if (importing) event.preventDefault()
})
importButton.addEventListener('click', () => picker.click())
picker.addEventListener('change', () => {
  const [file] = picker.files ?? []
  // Why: the same file can be chosen again only when the picker is empty.
  picker.value = ''
  if (file) void importFile(file)
})

export const dataDialog = {
  start(next: Hooks): void {
    hooks = next
  },

  setLang(lang: Lang): void {
    text = TEXT[lang]
    if (dialog.open) draw()
  }
}
