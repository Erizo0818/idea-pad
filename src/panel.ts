// The panel: draws the pad, decides when to autosave, and answers the buttons.
import { dataDialog } from './data-dialog'
import { byId, isBusy, NOTE_MS, RETRY_MS, setLabel } from './dom'
import { gate } from './gate'
import { AutosaveTimer } from './lib/autosave'
import { formatTime, reasonText, resolveLang, TEXT, type Lang, type Text } from './lib/i18n'
import { Pad, type Entry } from './lib/pad'
import { TASKS_KEY } from './lib/tasks'
import { ReadError } from './lib/text-store'
import { onLink, showMarkdown } from './preview'
import { storage } from './storage'
import { tasksArea } from './tasks-area'

const FLASH_MS = 1_600

type Page = 'edit' | 'preview' | 'history'
/** What failed, for the notice under the toolbar. */
type Failure = { kind: 'read' | 'write' | 'copy' | 'link'; error?: unknown; retry?: () => void }
type LabelKey = { [K in keyof Text]: Text[K] extends string ? K : never }[keyof Text]

const areaPick = byId<HTMLSelectElement>('area')
const statusText = byId('status')
const dataButton = byId<HTMLButtonElement>('data')
const historyButton = byId<HTMLButtonElement>('history')
const freshButton = byId<HTMLButtonElement>('fresh')
const editButton = byId<HTMLButtonElement>('edit')
const viewButton = byId<HTMLButtonElement>('view')
const saveButton = byId<HTMLButtonElement>('save')
const copyButton = byId<HTMLButtonElement>('copy')
const notice = byId('notice')
const retryButton = byId<HTMLButtonElement>('retry')
const source = byId<HTMLTextAreaElement>('source')
const preview = byId('preview')
const historyPage = byId('log')
const recordList = byId('records')
const noRecords = byId('no-records')

const pad = new Pad(storage)
const autosaveTimer = new AutosaveTimer(() => void autosave())
let lang: Lang = 'en'
let text: Text = TEXT.en
let shownLang: Lang | null = null
let ready = false
/** The page of the gate stands in place of the area. */
let covered = false
let page: Page = 'edit'
let records: Entry[] = []
let failure: Failure | null = null
/** Stands in place of the status for a moment. */
let note: 'statusAdded' | 'statusCopied' | null = null
let noteTimer: ReturnType<typeof setTimeout> | undefined
const flashTimers = new Map<HTMLElement, ReturnType<typeof setTimeout>>()

function promptStatus(): string {
  return !ready
    ? ''
    : note
      ? text[note]
      : pad.held
        ? text.statusHeld
        : pad.pending
          ? failure?.kind === 'write' ? '' : text.statusPending
          : pad.saved
            ? text.statusSaved
            : pad.blank ? '' : text.statusDraft
}

function drawStatus(): void {
  const shown = covered ? '' : areaPick.value
  statusText.textContent = shown === 'prompt' ? promptStatus() : shown === 'tasks' ? tasksArea.status() : ''
  statusText.title = statusText.textContent
}

function drawNotice(): void {
  notice.hidden = failure === null
  if (!failure) return
  const reason = reasonText(text, failure.error)
  const message = {
    read: () => text.readFailed(reason),
    write: () => text.writeFailed(reason),
    copy: () => text.copyFailed,
    link: () => text.linkFailed(reason)
  }[failure.kind]()
  notice.querySelector('span')!.textContent = message
  retryButton.hidden = !failure.retry
}

function drawTools(): void {
  const inHistory = page === 'history'
  historyButton.classList.toggle('done', inHistory)
  setLabel(historyButton, inHistory ? text.back : text.history, inHistory ? text.backTitle : text.historyTitle)
  editButton.setAttribute('aria-pressed', String(page === 'edit'))
  viewButton.setAttribute('aria-pressed', String(page === 'preview'))
  setLabel(saveButton, text.save, text.saveTitle)
  setLabel(copyButton, text.copy, text.copyTitle)
  for (const button of [historyButton, freshButton, editButton, viewButton]) button.disabled = !ready
  for (const button of [saveButton, copyButton]) button.disabled = !ready || inHistory || pad.blank
}

function drawRecords(): void {
  noRecords.hidden = records.length > 0
  recordList.replaceChildren(
    ...records.map((record) => {
      const isOpen = record.id === pad.id
      const title = document.createElement('b')
      title.textContent = record.title
      const meta = document.createElement('small')
      meta.textContent = formatTime(lang, record.updatedAt) + (isOpen ? ` · ${text.opened}` : '')
      const button = document.createElement('button')
      button.className = 'record'
      button.title = record.title
      if (isOpen) button.setAttribute('aria-current', 'true')
      button.append(title, meta)
      button.addEventListener('click', () => void openRecord(record.id))
      const item = document.createElement('li')
      item.append(button)
      return item
    })
  )
}

function draw(): void {
  drawTools()
  drawStatus()
  drawNotice()
}

function showPage(next: Page): void {
  page = next
  source.hidden = page !== 'edit'
  preview.hidden = page !== 'preview'
  historyPage.hidden = page !== 'history'
  if (page === 'preview') drawPreview()
  draw()
}

function drawPreview(): void {
  showMarkdown(preview, pad.text, text.previewEmpty)
}

/** Puts the text of the pad on screen, after it changed to another prompt. */
function showPrompt(): void {
  source.value = pad.text
  source.scrollTop = 0
  preview.scrollTop = 0
  source.setSelectionRange(0, 0)
  showPage('edit')
}

/** Orca can name its language after the first paint. It sends `theme` at the same moment. */
function syncLang(): void {
  const next = resolveLang(orca.locale)
  if (next === shownLang) return
  shownLang = lang = next
  text = TEXT[lang]
  document.documentElement.lang = text.htmlLang
  for (const element of document.querySelectorAll<HTMLElement>('[data-text]')) {
    element.textContent = text[element.dataset.text as LabelKey]
  }
  for (const element of document.querySelectorAll<HTMLElement>('[data-label]')) {
    const label = text[element.dataset.label as LabelKey]
    element.setAttribute('aria-label', label)
    if (element.matches('button')) element.title = label
  }
  source.placeholder = text.placeholder
  if (page === 'preview') drawPreview()
  drawRecords()
  draw()
  tasksArea.setLang(lang)
  gate.setLang(lang)
  dataDialog.setLang(lang)
}

/** Runs work that reads or writes storage. False when it failed; the notice then says why. */
async function attempt(job: () => Promise<unknown>, retry: () => void): Promise<boolean> {
  try {
    await job()
    // Why: a read that works does not mean that the text in the pad is saved now.
    if (failure?.kind !== 'write' || !pad.pending) failure = null
    return true
  } catch (error) {
    failure = { kind: error instanceof ReadError ? 'read' : 'write', error, retry }
    return false
  } finally {
    draw()
  }
}

async function autosave(): Promise<void> {
  autosaveTimer.stop()
  if (!ready || !pad.pending) return
  const saved = await attempt(() => pad.flush(), () => void autosave())
  if (!saved && isBusy(failure?.error) && !autosaveTimer.waiting) autosaveTimer.start(RETRY_MS)
}

/** Shows a check on the button. Its label stays, so the toolbar does not move. */
function flash(button: HTMLElement): void {
  clearTimeout(flashTimers.get(button))
  button.classList.add('done')
  flashTimers.set(button, setTimeout(() => button.classList.remove('done'), FLASH_MS))
}

function setNote(next: typeof note): void {
  clearTimeout(noteTimer)
  note = next
  if (next) noteTimer = setTimeout(() => setNote(null), NOTE_MS)
  drawStatus()
}

async function save(): Promise<void> {
  setNote(null)
  if (await attempt(() => pad.save(), () => void save())) flash(saveButton)
}

async function startFresh(): Promise<void> {
  let added = false
  const done = await attempt(async () => void (added = await pad.fresh()), () => void startFresh())
  if (!done) return
  setNote(added ? 'statusAdded' : null)
  showPrompt()
  source.focus()
}

async function openHistory(): Promise<void> {
  // Why before the list: it shows the title and time of the prompt that is open.
  await autosave()
  const listed = await attempt(async () => void (records = await pad.list()), () => void openHistory())
  if (!listed) return
  drawRecords()
  showPage('history')
  historyPage.scrollTop = 0
}

async function openRecord(id: string): Promise<void> {
  let added = false
  const changed = id !== pad.id
  const done = await attempt(async () => void (added = await pad.select(id)), () => void openRecord(id))
  if (!done) return
  setNote(added ? 'statusAdded' : null)
  if (changed) showPrompt()
  else showPage('edit')
  source.focus()
}

/** Orca gives a panel no Clipboard API. This older way works in a click. */
function copyText(value: string): boolean {
  const focused = document.activeElement
  const holder = document.createElement('textarea')
  holder.value = value
  holder.style.cssText = 'position:fixed;top:0;opacity:0'
  document.body.append(holder)
  holder.select()
  const copied = document.execCommand('copy')
  holder.remove()
  if (focused instanceof HTMLElement) focused.focus({ preventScroll: true })
  return copied
}

function copy(): void {
  if (copyText(pad.text)) {
    if (failure?.kind === 'copy') failure = null
    flash(copyButton)
    setNote('statusCopied')
  } else {
    failure = { kind: 'copy' }
  }
  drawNotice()
}

async function openLink(url: string): Promise<void> {
  try {
    await orca.shell?.openExternal(url)
    if (failure?.kind === 'link') failure = null
  } catch (error) {
    failure = { kind: 'link', error }
  }
  drawNotice()
}

/** The prompt area can use its data. */
async function start(): Promise<void> {
  // Why not always `open`: data can be lost and restored while the pad has text that is not stored.
  if (!(await attempt(() => (pad.pending ? pad.flush() : pad.open()), () => void start()))) return
  // Why read-only until now: text typed over a prompt that is not read yet would replace it.
  ready = true
  source.readOnly = false
  showPrompt()
}

function stop(): void {
  ready = false
  source.readOnly = true
  autosaveTimer.stop()
  draw()
}

/** Shows what another window, or an import, made of the prompt that is open. */
async function refreshPrompt(): Promise<void> {
  // Why a failure is passed over: the text on screen stays, and the next write has its own notice.
  if (ready && (await pad.refresh().catch(() => false))) {
    const { scrollTop, selectionStart, selectionEnd } = source
    source.value = pad.text
    source.setSelectionRange(selectionStart, selectionEnd)
    source.scrollTop = scrollTop
    if (page === 'preview') drawPreview()
  }
  draw()
}

function showArea(): void {
  covered = gate.covers(areaPick.value)
  for (const area of document.querySelectorAll<HTMLElement>('[data-area]')) area.hidden = covered || area.dataset.area !== areaPick.value
  dataButton.disabled = !gate.allOpen
  drawStatus()
}

source.addEventListener('input', () => {
  pad.text = source.value
  setNote(null)
  autosaveTimer.typed()
  drawTools()
})
// Why: Orca closes a panel without a notice. A click outside the panel takes its focus first.
for (const event of ['blur', 'pagehide']) {
  window.addEventListener(event, () => {
    void autosave()
    void tasksArea.save()
  })
}
window.addEventListener('focus', () => {
  if (areaPick.value === 'tasks') tasksArea.enter()
})

areaPick.addEventListener('change', () => {
  showArea()
  if (areaPick.value === 'tasks') tasksArea.enter()
  else void tasksArea.save()
})
historyButton.addEventListener('click', () => (page === 'history' ? showPage('edit') : void openHistory()))
freshButton.addEventListener('click', () => void startFresh())
editButton.addEventListener('click', () => {
  showPage('edit')
  source.focus()
})
viewButton.addEventListener('click', () => showPage('preview'))
saveButton.addEventListener('click', () => void save())
copyButton.addEventListener('click', copy)
retryButton.addEventListener('click', () => failure?.retry?.())
onLink(preview, (url) => void openLink(url))
storage.onOthers((key) => {
  gate.heard(key)
  if (pad.isAbout(key)) void refreshPrompt()
  else if (key === TASKS_KEY && areaPick.value === 'tasks') tasksArea.enter()
})
tasksArea.start(drawStatus)
dataDialog.start({
  save: () => Promise.all([autosave(), tasksArea.save()]),
  imported: () => {
    void refreshPrompt()
    if (page === 'history') void openHistory()
    if (areaPick.value === 'tasks') tasksArea.enter()
  }
})
orca.on('theme', syncLang)
syncLang()
gate.start({
  opened: (area) => {
    if (area === 'prompt') void start()
    else tasksArea.open(areaPick.value === area)
  },
  closed: (area) => (area === 'prompt' ? stop() : tasksArea.close()),
  changed: showArea
})
