// The way to the data. It offers lost data back, brings an old format up to date, and keeps an area
// closed whose data this version cannot use. An area opens, and writes, only after that.
import { byId } from './dom'
import { ExportButton } from './export-button'
import { collect, findLost, giveUp, restore, type Lost } from './lib/backup'
import { FORMATS_KEY, prepare, type State } from './lib/formats'
import { reasonText, TEXT, type Lang, type Text } from './lib/i18n'
import { unlessRunning } from './lib/lock'
import { MODULES } from './lib/modules'
import { promptKey, readIndex } from './lib/pad'
import { patient } from './lib/shared-storage'
import { storage } from './storage'

export type Hooks = {
  /** The area can read and write its data from now on. */
  opened(area: string): void
  /** The area must not write any more. */
  closed(area: string): void
  /** `gate.covers` can have a new answer. */
  changed(): void
}

const page = byId('gate')
const title = byId('gate-title')
const message = byId('gate-text')
const result = byId('gate-result')
const mainButton = byId<HTMLButtonElement>('gate-main')
const oldButton = byId<HTMLButtonElement>('gate-old')
const exportButton = byId<HTMLButtonElement>('gate-export')
const giveUpButton = byId<HTMLButtonElement>('gate-give-up')
const giveUpDialog = byId<HTMLDialogElement>('give-up-dialog')

const slow = patient(storage.beneath)
let text: Text = TEXT.en
let hooks: Hooks
/** The area that the reader looks at. */
let area = ''
let lost: Lost | null = null
/** The check itself did not work. */
let failure: unknown = null
let states = new Map<string, State>()
/** The reader opened the data that an update left behind. */
const usesOld = new Set<string>()
const open = new Set<string>()
let working = false
let checking: Promise<void> | undefined
let again = false
let copying: Promise<void> | undefined

const exporter = new ExportButton(exportButton, () => text, say)

const isOpen = (name: string): boolean => {
  const state = states.get(name)
  return state?.name === 'ready' || (state?.name === 'newer' && usesOld.has(name))
}

function say(next: string, bad = false): void {
  result.textContent = next
  result.classList.toggle('wrong', bad)
}

/** One at a time. When it is asked for during another one, that one runs once more. */
function check(): Promise<void> {
  again = checking !== undefined
  const run = async (): Promise<void> => {
    do {
      again = false
      await look()
    } while (again)
  }
  return (checking ??= run().finally(() => (checking = undefined)))
}

async function look(): Promise<void> {
  const found = new Map<string, State>()
  try {
    lost = await findLost(slow, storage.copy)
    if (lost) storage.hold()
    else {
      for (const module of MODULES) found.set(module.name, await prepare(module, slow, Date.now()))
      storage.release()
    }
    failure = null
  } catch (error) {
    failure = error
  }
  states = found
  // Why: the reader must not agree to something that has changed since the question.
  giveUpDialog.close()
  settle()
  if (open.size === MODULES.length) keepCopy()
  else void offerExport()
}

/** Tells the areas that opened or closed. */
function settle(): void {
  for (const { name } of MODULES) {
    if (isOpen(name) === open.has(name)) continue
    if (open.delete(name)) hooks.closed(name)
    else {
      open.add(name)
      hooks.opened(name)
    }
  }
  hooks.changed()
}

function keepCopy(): void {
  const refresh = async (): Promise<void> =>
    storage.refreshCopy(new Map((await readIndex(slow)).map(({ id, updatedAt }) => [promptKey(id), updatedAt])))
  // Why in one window: they share the copy, and also the number of messages that Orca takes.
  // Why a failure is ignored: the panel works without the copy, and the next start tries again.
  copying ??= unlessRunning('copy', refresh).catch(() => undefined).finally(() => (copying = undefined))
}

async function offerExport(): Promise<void> {
  exporter.offer(null)
  // Why ignored: the page says already that the data cannot be read.
  exporter.offer(lost ? lost.data : await collect(slow).catch(() => null))
}

async function bringBack(data: Lost): Promise<void> {
  say(text.restoring)
  try {
    await restore(data, patient(storage.bare), storage.copy, Date.now())
    say('')
  } catch (error) {
    say(text.restoreFailed(reasonText(text, error)), true)
    return
  }
  await check()
}

async function dropCopy(data: Lost): Promise<void> {
  await giveUp(data, storage.copy)
  await check()
}

/** Runs the answer of the reader. The buttons wait for it. */
async function answer(job: () => Promise<void>): Promise<void> {
  if (working) return
  working = true
  say('')
  draw()
  try {
    await job()
  } finally {
    working = false
    draw()
  }
}

function draw(): void {
  const state = states.get(area)
  const isNewer = state?.name === 'newer'
  const error = state?.name === 'failed' ? state.error : failure
  const missing = lost && Object.values(lost.counts).some(Boolean) ? text.counts(lost.counts) : ''
  title.textContent = lost ? text.lostTitle : isNewer ? text.newerTitle(area === 'tasks' ? text.tasks : text.prompt) : text.failedTitle
  message.textContent = lost
    ? text.lostText(missing)
    : isNewer
      ? text.newerText(state.hasOld)
      : text.failedText(reasonText(text, error))
  mainButton.textContent = lost ? text.restore : isNewer ? text.checkAgain : text.retry
  exportButton.textContent = lost ? text.exportCopy : text.exportData
  oldButton.hidden = !isNewer || !state.hasOld
  giveUpButton.hidden = !lost
  byId('give-up-text').textContent = text.giveUpText(missing)
  for (const button of [mainButton, oldButton, giveUpButton]) button.disabled = working
}

mainButton.addEventListener('click', () => void answer(() => (lost ? bringBack(lost) : check())))
giveUpButton.addEventListener('click', () => giveUpDialog.showModal())
byId('keep-copy').addEventListener('click', () => giveUpDialog.close())
byId('confirm-give-up').addEventListener('click', () => {
  giveUpDialog.close()
  void answer(async () => void (lost && (await dropCopy(lost))))
})
oldButton.addEventListener('click', () => {
  usesOld.add(area)
  settle()
})

export const gate = {
  start(next: Hooks): void {
    hooks = next
    storage.onLost(() => {
      states = new Map()
      settle()
      void check()
    })
    void check()
  },

  /** Another window changed this key: it can have restored what is lost, or changed a format. */
  heard(key: string): void {
    if (lost || key === FORMATS_KEY) void check()
  },

  /** Every area has its data, so that all of it can be exported and imported. */
  get allOpen(): boolean {
    return open.size === MODULES.length
  },

  /** True when the page of the gate stands in place of the area. It stays away while the first check runs. */
  covers(name: string): boolean {
    area = name
    const closed = MODULES.some((module) => module.name === name) && !open.has(name)
    const covered = closed && (lost !== null || failure !== null || states.has(name))
    page.hidden = !covered
    if (covered) draw()
    return covered
  },

  setLang(lang: Lang): void {
    text = TEXT[lang]
    if (!page.hidden) draw()
  }
}
