// The tasks area: the list, the calendar, and the page of one task.
import { byId, isBusy, NOTE_MS, RETRY_MS, setLabel } from './dom'
import { AutosaveTimer } from './lib/autosave'
import { addMonths, isDay, monthCells, monthOf, today, type Day, type Month } from './lib/dates'
import { dueText, fullDay, monthName, reasonText, shortDay, TEXT, tinyDay, weekdayName, type Lang, type Text } from './lib/i18n'
import {
  compareTasks,
  conditions,
  DEFAULT_SORT,
  filterTasks,
  NEW_TASK,
  NO_FILTER,
  PRIORITIES,
  searchTasks,
  SORT_KEYS,
  STATUSES,
  TaskGoneError,
  TaskStore,
  type Filter,
  type Sort,
  type SortKey,
  type Status,
  type Task,
  type TaskFields
} from './lib/tasks'
import { findMark } from './lib/markdown'
import { ReadError } from './lib/text-store'
import { onLink, showMarkdown } from './preview'
import { storage } from './storage'

type Failure = { doing: 'load' | 'save' | 'delete' | 'link'; error: unknown; retry: () => void }

const area = document.querySelector<HTMLElement>('[data-area="tasks"]')!
const boardTools = byId('board-tools')
const newButton = byId<HTMLButtonElement>('new-task')
const filterButton = byId<HTMLButtonElement>('filter')
const selectButton = byId<HTMLButtonElement>('select-tasks')
const listButton = byId<HTMLButtonElement>('as-list')
const calendarButton = byId<HTMLButtonElement>('as-calendar')
const findBar = byId('find-bar')
const searchInput = byId<HTMLInputElement>('search')
const sortPick = byId<HTMLSelectElement>('sort')
const reverseButton = byId<HTMLButtonElement>('reverse')
const selectBar = byId('select-bar')
const selectAllButton = byId<HTMLButtonElement>('select-all')
const selectedCount = byId('selected-count')
const deleteSelectedButton = byId<HTMLButtonElement>('delete-selected')
const taskTools = byId('task-tools')
const backButton = byId<HTMLButtonElement>('leave-task')
const deleteButton = byId<HTMLButtonElement>('delete-task')
const createButton = byId<HTMLButtonElement>('create-task')
const notice = byId('task-notice')
const retryButton = byId<HTMLButtonElement>('task-retry')

const filterPanel = byId('filters')
const statusFilter = byId<HTMLSelectElement>('filter-status')
const priorityFilter = byId<HTMLSelectElement>('filter-priority')
const dueFilter = byId<HTMLSelectElement>('filter-due')
const dayFilter = byId<HTMLInputElement>('filter-day')
const activeFilters = byId('active-filters')
const clearFiltersButton = byId<HTMLButtonElement>('clear-filters')

const board = byId('board')
const calendar = byId('calendar')
const monthTitle = byId('month')
const weekdays = byId('weekdays')
const days = byId('days')
const scope = byId('scope')
const clearDayButton = byId<HTMLButtonElement>('clear-day')
const taskList = byId('task-list')
const noTasks = byId('no-tasks')

const taskPage = byId('task-page')
const titleInput = byId<HTMLInputElement>('task-title')
const titleError = byId('title-error')
const statusInput = byId<HTMLSelectElement>('task-status')
const priorityInput = byId<HTMLSelectElement>('task-priority')
const dueInput = byId<HTMLInputElement>('task-due')
const dueError = byId('due-error')
const clearDueButton = byId<HTMLButtonElement>('clear-due')
const detailsInput = byId<HTMLTextAreaElement>('task-details')
const editDetailsButton = byId<HTMLButtonElement>('edit-details')
const viewDetailsButton = byId<HTMLButtonElement>('view-details')
const detailsPreview = byId('details-preview')
const deleteDialog = byId<HTMLDialogElement>('delete-dialog')
const deleteNames = byId('delete-names')
const keepButton = byId<HTMLButtonElement>('keep-task')
const confirmButton = byId<HTMLButtonElement>('confirm-delete')

const MARKS: Record<Status, string> = {
  open: '<circle cx="12" cy="12" r="9"/>',
  'in-progress': '<circle cx="12" cy="12" r="9"/><path class="half" d="M12 7a5 5 0 0 1 0 10z"/>',
  done: '<circle class="full" cx="12" cy="12" r="9"/><path class="tick" d="M8 12.3l2.8 2.8L16 9.5"/>'
}

const TICK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'
const LATE = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5v.5"/></svg>'

const store = new TaskStore(storage)
const autosave = new AutosaveTimer(() => void saveTask())
let lang: Lang = 'en'
let text: Text = TEXT.en
let statusChanged: () => void = () => {}
/** The area can use its data. Until then, and while a change runs that the reader must wait for, it is inert. */
let isOpen = false
let loaded = false
let failure: Failure | null = null
let note: string | null = null
let noteTimer: ReturnType<typeof setTimeout> | undefined

let filter: Filter = { ...NO_FILTER }
let query = ''
let sort: Sort = { ...DEFAULT_SORT }
let view: 'list' | 'calendar' = 'list'
let month: Month = monthOf(today())
let chosenDay: Day | null = null
/** The task on the page. `id` is null until a new task is created. `stored` is what storage has of it. */
let opened: { id: string | null; stored: TaskFields } | null = null
let boardScroll = 0
/** The tasks in the rows on screen, in their order. */
let shown: readonly Task[] = []
/** The ids that the reader selected. Null outside the select mode. */
let selection: ReadonlySet<string> | null = null
/** The row that a click with Shift selects from. */
let rangeStart: string | null = null
/** What the delete dialog asks about. */
let asked: readonly string[] = []
/** The details as the preview shows them. Null while the source is on screen. */
let previewed: string | null = null

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, content = ''): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag)
  made.className = className
  made.textContent = content
  return made
}

/* The page of one task */

function showFields(fields: TaskFields): void {
  titleInput.value = fields.title
  detailsInput.value = fields.details
  statusInput.value = fields.status
  priorityInput.value = fields.priority
  dueInput.value = fields.due
  if (previewed !== null) drawDetails()
}

/** The fields as they would be stored. An empty title and an unfinished date keep their old value. */
function readFields(old: TaskFields): TaskFields {
  return {
    title: titleInput.value.trim() || old.title,
    details: detailsInput.value,
    status: statusInput.value as TaskFields['status'],
    priority: priorityInput.value as TaskFields['priority'],
    due: dueInput.value === '' ? (dueInput.validity.badInput ? old.due : '') : isDay(dueInput.value) ? dueInput.value : old.due
  }
}

/** What the reader changed and storage does not have yet. */
function pendingChanges(): Partial<TaskFields> | null {
  if (!opened?.id) return null
  const { stored } = opened
  const changed = Object.entries(readFields(stored)).filter(([name, value]) => stored[name as keyof TaskFields] !== value)
  return changed.length ? Object.fromEntries(changed) : null
}

/** False when the page has changes that are not stored. */
async function saveTask(): Promise<boolean> {
  autosave.stop()
  const task = opened
  if (!task?.id) return true
  // Why: the task is being deleted.
  if (area.inert) return false
  const { id } = task
  // Why a loop: the reader can type while a write runs.
  for (let changes = pendingChanges(); changes && opened === task; changes = pendingChanges()) {
    const fields = changes
    const save = async (): Promise<void> => {
      await store.update(id, fields)
      task.stored = { ...task.stored, ...fields }
    }
    if (await attempt('save', save, () => void saveTask())) continue
    if (isBusy(failure?.error) && !autosave.waiting) autosave.start(RETRY_MS)
    return false
  }
  // Why: the reader can also take back a change that storage refused.
  if (failure?.doing === 'save') failure = null
  draw()
  return true
}

function openTask(task: Task | null): void {
  boardScroll = board.scrollTop
  if (failure?.doing === 'delete') failure = null
  // A task made from a day of the calendar is due on that day.
  const fields = task ?? { ...NEW_TASK, due: view === 'calendar' && chosenDay ? chosenDay : '' }
  opened = { id: task?.id ?? null, stored: fields }
  editDetails()
  showFields(fields)
  showFieldErrors(false, false)
  setNote(null)
  draw()
  taskPage.scrollTop = 0
  detailsInput.scrollTop = 0
  titleInput.focus()
}

function closeTask(nextNote: string | null, focusId = opened?.id): void {
  autosave.stop()
  opened = null
  if (failure?.doing !== 'load') failure = null
  setNote(nextNote)
  draw()
  board.scrollTop = boardScroll
  const row = focusId ? taskList.querySelector<HTMLElement>(`[data-key="open ${CSS.escape(focusId)}"]`) : null
  ;(row ?? newButton).focus({ preventScroll: row === null })
}

async function leaveTask(): Promise<void> {
  // Why a task that is gone can be left: there is no record that could take the changes.
  if ((await saveTask()) || failure?.error instanceof TaskGoneError) closeTask(null)
}

function editDetails(): void {
  previewed = null
  drawTask()
}

function viewDetails(): void {
  drawDetails()
  drawTask()
}

function drawDetails(): void {
  const source = detailsInput.value
  // Why: a click on a box is lost when the box is replaced before the release.
  if (source === previewed) return
  previewed = source
  showMarkdown(detailsPreview, source, text.previewEmpty)
  for (const box of boxesOf(detailsPreview)) {
    box.disabled = false
    box.setAttribute('aria-label', box.closest('li')?.textContent.trim().split('\n')[0] ?? '')
  }
}

const boxesOf = (page: HTMLElement): HTMLInputElement[] => [...page.querySelectorAll<HTMLInputElement>('input[type=checkbox]')]

/** A check in the preview is a change of the source, like a letter that the reader types there. */
function checkBox(box: HTMLInputElement): void {
  const at = findMark(detailsInput.value, boxesOf(detailsPreview).indexOf(box))
  if (at === null) {
    box.checked = !box.checked
    setNote(text.boxFailed)
    return
  }
  detailsInput.setRangeText(box.checked ? 'x' : ' ', at, at + 1, 'preserve')
  previewed = detailsInput.value
  fieldChanged()
}

function showFieldErrors(title: boolean, due: boolean): void {
  titleError.hidden = !title
  titleInput.setAttribute('aria-invalid', String(title))
  dueError.hidden = !due
  dueInput.setAttribute('aria-invalid', String(due))
}

async function createTask(): Promise<void> {
  const fields = readFields(NEW_TASK)
  showFieldErrors(!fields.title, dueInput.validity.badInput)
  if (!fields.title) return titleInput.focus()
  if (dueInput.validity.badInput) return dueInput.focus()
  let id = ''
  const created = await alone(() => attempt('save', async () => void (id = (await store.create(fields)).id), () => void createTask()))
  if (!created) return
  const hidden = matchingTasks().every((task) => task.id !== id)
  closeTask(hidden ? text.statusCreatedFiltered : view === 'calendar' && !fields.due ? text.statusCreatedUndated : text.statusCreated, id)
}

/** Asks about one task by its title, and about several with a list of their titles. */
function askDelete(tasks: readonly Task[]): void {
  const [first] = tasks
  if (!first) return
  asked = tasks.map((task) => task.id)
  const many = tasks.length > 1
  byId('delete-question').textContent = many ? text.confirmDeleteMany(tasks.length) : text.confirmDelete(first.title)
  deleteNames.hidden = !many
  deleteNames.replaceChildren(...(many ? tasks.map((task) => element('li', '', task.title)) : []))
  byId('delete-hint').textContent = many ? text.confirmDeleteManyHint : text.confirmDeleteHint
  confirmButton.textContent = many ? text.deleteMany(tasks.length) : text.deleteTask
  deleteDialog.showModal()
  // Why: the browser can give the focus to the list of titles, because it scrolls.
  keepButton.focus()
}

async function deleteTasks(ids: readonly string[]): Promise<void> {
  autosave.stop()
  if (!(await alone(() => attempt('delete', () => store.remove(ids), () => void deleteTasks(ids))))) {
    if (pendingChanges()) autosave.typed()
    return
  }
  const done = ids.length > 1 ? text.statusDeletedMany(ids.length) : text.statusDeleted
  if (opened) return closeTask(done)
  stopSelecting()
  setNote(done)
}

/* The select mode */

/** What Delete takes. Why only rows on screen: the reader has to see a task that goes. */
const selectedTasks = (): Task[] => shown.filter((task) => selection?.has(task.id))

function select(next: ReadonlySet<string> | null): void {
  selection = next
  // Why: the retry button would delete the tasks of an older selection.
  if (failure?.doing === 'delete') failure = null
  draw()
}

function startSelecting(): void {
  rangeStart = null
  setNote(null)
  select(new Set())
}

function stopSelecting(): void {
  select(null)
  // A row keeps the focus. The other buttons of the mode are gone.
  if (!taskList.contains(document.activeElement)) (selectButton.disabled ? newButton : selectButton).focus()
}

/** With `range`, every row from the last click to this one gets the new state of this one. */
function toggleSelected(id: string, range: boolean): void {
  const next = new Set(selection)
  const ids = shown.map((task) => task.id)
  const from = range && rangeStart ? ids.indexOf(rangeStart) : -1
  const to = ids.indexOf(id)
  const on = !next.has(id)
  for (const each of from < 0 ? [id] : ids.slice(Math.min(from, to), Math.max(from, to) + 1)) {
    if (on) next.add(each)
    else next.delete(each)
  }
  rangeStart = id
  select(next)
}

function toggleAll(): void {
  const all = selectedTasks().length === shown.length
  select(new Set(all ? [] : [...(selection ?? []), ...shown.map((task) => task.id)]))
}

/** Takes no clicks while a task is created or deleted: a second click would do it twice. */
async function alone<T>(job: () => Promise<T>): Promise<T> {
  const focused = document.activeElement
  area.inert = true
  try {
    return await job()
  } finally {
    area.inert = !isOpen
    if (focused instanceof HTMLElement) focused.focus({ preventScroll: true })
  }
}

async function toggleDone(id: string): Promise<void> {
  const status = store.get(id)?.status === 'done' ? 'open' : 'done'
  await attempt('save', () => store.update(id, { status }), () => void toggleDone(id))
}

/** Runs work on storage. False when it failed; the notice then says why. */
async function attempt(doing: Failure['doing'], job: () => Promise<unknown>, retry: () => void): Promise<boolean> {
  try {
    await job()
    // Why: the list can be read, or a link opened, while the page still has changes that were refused.
    if (doing === 'save' || doing === 'delete' || failure?.doing === doing) failure = null
    return true
  } catch (error) {
    failure = { doing, error, retry }
    return false
  } finally {
    draw()
  }
}

async function openLink(url: string): Promise<void> {
  await attempt('link', async () => void (await orca.shell?.openExternal(url)), () => void openLink(url))
}

async function load(): Promise<void> {
  if (!(await attempt('load', () => store.load(), () => void load()))) return
  loaded = true
  const task = opened?.id ? store.get(opened.id) : undefined
  // Another window can have changed the task on the page. What the reader typed here stays.
  if (opened && task && !pendingChanges()) {
    opened.stored = task
    if (titleInput.value.trim() && !dueInput.validity.badInput) showFields(task)
  }
  draw()
}

/* What is on screen */

function setNote(next: string | null): void {
  clearTimeout(noteTimer)
  note = next
  if (next) noteTimer = setTimeout(() => setNote(null), NOTE_MS)
  statusChanged()
}

function status(): string {
  if (note) return note
  if (!opened) return ''
  if (!opened.id) return text.statusNotCreated
  if (!titleInput.value.trim()) return text.statusTitleHeld
  if (failure && failure.doing !== 'link') return ''
  return pendingChanges() ? text.statusPending : text.statusTaskSaved
}

function draw(): void {
  boardTools.hidden = findBar.hidden = board.hidden = opened !== null
  selectBar.hidden = opened !== null || selection === null
  taskTools.hidden = taskPage.hidden = opened === null
  if (opened) drawTask()
  else drawBoard()
  drawNotice()
  statusChanged()
}

function drawNotice(): void {
  notice.hidden = failure === null
  if (!failure) return
  const { doing, error, retry } = failure
  const reason = reasonText(text, error)
  const gone = error instanceof TaskGoneError
  notice.querySelector('span')!.textContent = gone
    ? text.taskGone
    : error instanceof ReadError
      ? text.readFailed(reason)
      : doing === 'delete'
        ? text.deleteFailed(reason)
        : doing === 'link'
          ? text.linkFailed(reason)
          : text.writeFailed(reason)
  retryButton.hidden = gone
  retryButton.onclick = retry
}

function drawTask(): void {
  const isNew = opened?.id === null
  setLabel(backButton, isNew ? text.cancel : text.back, isNew ? text.cancel : text.backToTasks)
  deleteButton.hidden = isNew
  createButton.hidden = !isNew
  detailsInput.hidden = previewed !== null
  detailsPreview.hidden = previewed === null
  editDetailsButton.setAttribute('aria-pressed', String(previewed === null))
  viewDetailsButton.setAttribute('aria-pressed', String(previewed !== null))
}

/** The tasks that the list and the calendar show: the search and every filter let them through. */
const matchingTasks = (): Task[] => searchTasks(filterTasks(store.tasks, filter), query)

function drawBoard(): void {
  const active = conditions(filter)
  setLabel(newButton, text.newTask, text.newTask)
  setLabel(filterButton, active.length ? `${text.filter} ${active.length}` : text.filter, text.filter)
  newButton.disabled = !loaded
  filterButton.setAttribute('aria-expanded', String(!filterPanel.hidden))
  listButton.setAttribute('aria-pressed', String(view === 'list'))
  calendarButton.setAttribute('aria-pressed', String(view === 'calendar'))
  sortPick.value = sort.key
  sortPick.title = text.condition(text.sortBy, text.sortNames[sort.key])
  reverseButton.setAttribute('aria-pressed', String(sort.reversed))
  drawFilters(active)

  const now = today()
  const narrowed = active.length > 0 || query.trim() !== ''
  const tasks = matchingTasks().sort(compareTasks(sort))
  shown = tasks
  calendar.hidden = view !== 'calendar'
  if (view === 'list') {
    noTasks.textContent = store.tasks.length ? text.noMatch : text.tasksEmpty
  } else {
    shown = tasks.filter((task) => (chosenDay ? task.due === chosenDay : task.due !== '' && monthOf(task.due) === month))
    drawCalendar(tasks, shown.length, now)
    noTasks.textContent = chosenDay
      ? narrowed ? text.noMatchDay : text.dayEmpty
      : narrowed ? text.noMatchMonth : text.monthEmpty
  }
  // Why: the retry button must not delete a task that left the screen after the reader agreed.
  const selected = new Set(selectedTasks().map((task) => task.id))
  if (failure?.doing === 'delete' && !asked.every((id) => selected.has(id))) failure = null
  drawSelection()
  drawRows(shown, now)
  noTasks.hidden = !loaded || shown.length > 0
}

function drawSelection(): void {
  const selecting = selection !== null
  setLabel(selectButton, selecting ? text.cancel : text.select, selecting ? text.cancel : text.selectTitle)
  selectButton.classList.toggle('done', selecting)
  selectButton.disabled = !selecting && store.tasks.length === 0
  taskList.classList.toggle('selecting', selecting)
  const count = selectedTasks().length
  const hidden = store.tasks.filter((task) => selection?.has(task.id)).length - count
  selectAllButton.textContent = shown.length > 0 && count === shown.length ? text.selectNone : text.selectAll
  selectAllButton.disabled = shown.length === 0
  selectedCount.textContent = text.selectedCount(count, hidden)
  deleteSelectedButton.disabled = count === 0
}

function drawFilters(active: ReturnType<typeof conditions>): void {
  statusFilter.value = filter.status
  priorityFilter.value = filter.priority
  dueFilter.value = filter.due
  dayFilter.hidden = filter.due !== 'day'
  activeFilters.hidden = active.length === 0
  activeFilters.querySelector('span')!.textContent = active
    .map((name) =>
      name === 'status' && filter.status !== 'all'
        ? text.condition(text.status, text.statusNames[filter.status])
        : name === 'priority' && filter.priority !== 'all'
          ? text.condition(text.priority, text.priorityNames[filter.priority])
          : text.condition(text.due, filter.due === 'day' && filter.day ? shortDay(lang, filter.day, today()) : text.filterDueNone)
    )
    .join(' · ')
}

function drawCalendar(tasks: readonly Task[], count: number, now: Day): void {
  monthTitle.textContent = monthName(lang, month)
  scope.textContent = chosenDay ? text.dayTasks(shortDay(lang, chosenDay, now), count) : text.monthTasks(monthName(lang, month), count)
  clearDayButton.hidden = chosenDay === null
  redraw(
    days,
    monthCells(month).map((day) => {
      if (!day) return element('span', 'day')
      const due = tasks.filter((task) => task.due === day)
      const cell = element('button', 'day')
      cell.dataset.key = day
      cell.setAttribute('aria-pressed', String(day === chosenDay))
      cell.setAttribute('aria-label', text.dayCount(fullDay(lang, day), due.length))
      if (day === now) cell.setAttribute('aria-current', 'date')
      cell.append(element('span', 'number', String(Number(day.slice(8)))))
      if (due.length) {
        const left = due.filter((task) => task.status !== 'done').length
        cell.append(element('span', left === 0 ? 'count done' : day < now ? 'count late' : 'count', String(due.length)))
      }
      cell.addEventListener('click', () => {
        chosenDay = day === chosenDay ? null : day
        draw()
      })
      return cell
    })
  )
}

function drawRows(tasks: readonly Task[], now: Day): void {
  redraw(taskList, tasks.length ? [columnNames(), ...tasks.map((task) => taskRow(task, now))] : [])
}

/** For the eye only: the label of a row says what each value is. */
function columnNames(): HTMLElement {
  const names = element('li', 'heads')
  names.setAttribute('aria-hidden', 'true')
  names.append(element('span', 'title', text.sortNames.title), element('span', 'priority-cell', text.priority), element('span', 'due', text.due))
  return names
}

function taskRow(task: Task, now: Day): HTMLElement {
  const done = task.status === 'done'
  const mark = element(selection ? 'span' : 'button', `mark ${task.status}`)
  mark.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${MARKS[task.status]}</svg>`

  const priority = element('span', 'priority-cell')
  priority.append(element('span', `priority ${task.priority}`), element('span', 'word', text.priorityNames[task.priority]))
  const late = task.due !== '' && task.due < now && !done
  const due = element('span', late ? 'due late' : 'due')
  if (late) due.innerHTML = LATE
  if (task.due) due.append(element('span', 'long', dueText(lang, task.due, now, true)), element('span', 'tiny', tinyDay(lang, task.due, now)))
  else due.append('–')

  const entry = element('button', 'entry')
  entry.dataset.key = `open ${task.id}`
  const facts = [
    task.title,
    text.statusNames[task.status],
    text.priorityLabels[task.priority],
    task.due ? text.condition(text.due, dueText(lang, task.due, now, done)) : text.dueNone
  ]
  entry.title = facts.join('\n')
  entry.setAttribute('aria-label', facts.join(', '))
  entry.append(element('b', 'title', task.title), priority, due)

  const row = element('li', done ? 'task done' : 'task')
  if (selection) {
    const box = element('span', 'box')
    box.innerHTML = TICK
    entry.prepend(box, mark)
    entry.setAttribute('role', 'checkbox')
    entry.setAttribute('aria-checked', String(selection.has(task.id)))
    row.classList.toggle('selected', selection.has(task.id))
    entry.addEventListener('click', (event) => toggleSelected(task.id, event.shiftKey))
    row.append(entry)
  } else {
    mark.dataset.key = `mark ${task.id}`
    mark.title = done ? text.markOpen(task.title) : text.markDone(task.title)
    mark.setAttribute('aria-label', mark.title)
    mark.addEventListener('click', () => void toggleDone(task.id))
    entry.addEventListener('click', () => openTask(store.get(task.id) ?? task))
    row.append(mark, entry)
  }
  return row
}

/** Replaces the children, and keeps the focus on the one that stands for the same thing. */
function redraw(parent: HTMLElement, children: HTMLElement[]): void {
  // Why: the press of a first click gives the panel its focus, and the tasks are read again. The
  // click is lost when its button is replaced before the release.
  if (children.length === parent.children.length && children.every((child, index) => child.isEqualNode(parent.children[index]!))) return
  const focused = document.activeElement
  const key = focused instanceof HTMLElement && parent.contains(focused) ? focused.dataset.key : undefined
  parent.replaceChildren(...children)
  if (key) parent.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true })
}

function fillSelect(select: HTMLSelectElement, options: [value: string, label: string][]): void {
  const { value } = select
  select.replaceChildren(...options.map(([optionValue, label]) => new Option(label, optionValue)))
  select.value = value || options[0]![0]
}

/* Answers to the reader */

function showMonth(next: Month): void {
  month = next
  // Why: the list under the calendar belongs to what the calendar shows.
  chosenDay = null
  draw()
}

function showView(next: typeof view): void {
  view = next
  draw()
  board.scrollTop = 0
}

function setFilter(changes: Partial<Filter>): void {
  filter = { ...filter, ...changes }
  draw()
}

newButton.addEventListener('click', () => openTask(null))
filterButton.addEventListener('click', () => {
  filterPanel.hidden = !filterPanel.hidden
  draw()
})
selectButton.addEventListener('click', () => (selection ? stopSelecting() : startSelecting()))
selectAllButton.addEventListener('click', toggleAll)
deleteSelectedButton.addEventListener('click', () => askDelete(selectedTasks()))
document.addEventListener('keydown', (event) => {
  // Why the last condition: Escape empties the search and closes a menu.
  if (event.key !== 'Escape' || !selection || opened || area.hidden || deleteDialog.open) return
  if (!(event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement)) stopSelecting()
})
listButton.addEventListener('click', () => showView('list'))
calendarButton.addEventListener('click', () => showView('calendar'))

statusFilter.addEventListener('change', () => setFilter({ status: statusFilter.value as Filter['status'] }))
priorityFilter.addEventListener('change', () => setFilter({ priority: priorityFilter.value as Filter['priority'] }))
dueFilter.addEventListener('change', () => {
  const due = dueFilter.value as Filter['due']
  if (due === 'day') dayFilter.value = today()
  setFilter({ due, day: due === 'day' ? dayFilter.value : '' })
})
dayFilter.addEventListener('input', () => setFilter({ day: isDay(dayFilter.value) ? dayFilter.value : '' }))
clearFiltersButton.addEventListener('click', () => {
  setFilter(NO_FILTER)
  filterButton.focus()
})

function searchFor(next: string): void {
  if (next === query) return
  query = next
  draw()
  board.scrollTop = 0
}

// Why `isComposing`: the letters of a Chinese word that is not chosen yet are no search.
searchInput.addEventListener('input', (event) => {
  if (!(event instanceof InputEvent && event.isComposing)) searchFor(searchInput.value)
})
searchInput.addEventListener('compositionend', () => searchFor(searchInput.value))
sortPick.addEventListener('change', () => {
  sort = { key: sortPick.value as SortKey, reversed: false }
  draw()
})
reverseButton.addEventListener('click', () => {
  sort = { ...sort, reversed: !sort.reversed }
  draw()
})

byId('previous-month').addEventListener('click', () => showMonth(addMonths(month, -1)))
byId('next-month').addEventListener('click', () => showMonth(addMonths(month, 1)))
byId('this-month').addEventListener('click', () => showMonth(monthOf(today())))
clearDayButton.addEventListener('click', () => {
  const day = chosenDay
  chosenDay = null
  draw()
  days.querySelector<HTMLElement>(`[data-key="${day}"]`)?.focus({ preventScroll: true })
})

backButton.addEventListener('click', () => void (opened?.id ? leaveTask() : closeTask(null)))
createButton.addEventListener('click', () => void createTask())
deleteButton.addEventListener('click', () => {
  const task = opened?.id ? store.get(opened.id) : undefined
  if (task) askDelete([task])
})
keepButton.addEventListener('click', () => deleteDialog.close())
confirmButton.addEventListener('click', () => {
  deleteDialog.close()
  void deleteTasks(asked)
})

function fieldChanged(): void {
  setNote(null)
  // An error goes when the field is right. A new one shows only after Create.
  showFieldErrors(!titleError.hidden && !titleInput.value.trim(), !dueError.hidden && dueInput.validity.badInput)
  if (pendingChanges()) autosave.typed()
  drawTask()
}
for (const input of [titleInput, detailsInput, statusInput, priorityInput, dueInput]) input.addEventListener('input', fieldChanged)
editDetailsButton.addEventListener('click', () => {
  editDetails()
  detailsInput.focus()
})
viewDetailsButton.addEventListener('click', viewDetails)
detailsPreview.addEventListener('change', (event) => checkBox(event.target as HTMLInputElement))
onLink(detailsPreview, (url) => void openLink(url))
titleInput.addEventListener('keydown', (event) => {
  // Why `isComposing`: Enter also accepts a word of a Chinese input method.
  if (event.key !== 'Enter' || event.isComposing) return
  event.preventDefault()
  void (opened?.id ? saveTask() : createTask())
})
clearDueButton.addEventListener('click', () => {
  dueInput.value = ''
  fieldChanged()
  dueInput.focus()
})

export const tasksArea = {
  status,

  /** `listener` hears when `status` has a new answer. */
  start(listener: () => void): void {
    statusChanged = listener
  },

  /** The area can use its data. `isShown`: the reader looks at it. */
  open(isShown: boolean): void {
    isOpen = true
    area.inert = false
    if (isShown) void load()
    // What the reader typed before the area had to close.
    if (pendingChanges()) autosave.typed()
  },

  close(): void {
    isOpen = false
    area.inert = true
    autosave.stop()
    deleteDialog.close()
  },

  /** The reader came to the area, or back to Orca: another window can have changed the tasks. */
  enter(): void {
    if (isOpen) void load()
  },

  /** Stores what the reader typed. */
  save: saveTask,

  setLang(next: Lang): void {
    lang = next
    text = TEXT[lang]
    const statuses = STATUSES.map((value): [string, string] => [value, text.statusNames[value]])
    const priorities = PRIORITIES.map((value): [string, string] => [value, text.priorityNames[value]])
    fillSelect(statusInput, statuses)
    fillSelect(priorityInput, priorities)
    fillSelect(statusFilter, [['all', text.all], ...statuses])
    fillSelect(priorityFilter, [['all', text.all], ...priorities])
    fillSelect(dueFilter, [['all', text.all], ['none', text.filterDueNone], ['day', text.filterDueDay]])
    fillSelect(sortPick, SORT_KEYS.map((key): [string, string] => [key, text.sortNames[key]]))
    searchInput.placeholder = text.searchHint
    searchInput.title = text.search
    detailsInput.placeholder = text.detailsPlaceholder
    titleInput.placeholder = text.taskTitle
    // 1 June 2026 is a Monday.
    weekdays.replaceChildren(...Array.from({ length: 7 }, (_, index) => element('span', '', weekdayName(lang, `2026-06-0${index + 1}`))))
    draw()
  }
}
