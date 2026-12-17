# Idea Pad

English | [简体中文](README.zh-CN.md)

Idea Pad is an Orca plugin with two areas in Orca's right sidebar:

- **Prompt** gives long prompts a roomy place: you write, preview and keep them there, and then copy them into the chat of an agent. You do not have to review a long prompt by scrolling in a small input box.
- **Tasks** is a light task list. A task has a status, a priority, a due date and details in Markdown, with steps that you can check. You can search, filter and sort the tasks, see them in a list or in a calendar, and select several to delete them together.

<p>
  <img src="docs/images/edit-en.png" width="270" alt="The editor in the dark theme, with the source of a prompt. The toolbar has History, New, Edit, Preview, Save and Copy.">
  <img src="docs/images/preview-en.png" width="270" alt="The preview of the same prompt in the light theme, with headings, a list, a table and the rules tags.">
  <img src="docs/images/history-en.png" width="270" alt="The history page with six saved prompts. The one that is open is marked.">
</p>
<p>
  <img src="docs/images/tasks-en.png" width="270" alt="The task list in the dark theme. Each task is one row: the status mark and the title on the left, the priority and the due date in two columns on the right. One task is overdue.">
  <img src="docs/images/calendar-en.png" width="270" alt="The calendar of December 2026 in the light theme. The 18th is selected, and its two tasks are listed under the month.">
  <img src="docs/images/task-en.png" width="270" alt="The page of one task, with its title, status, priority and due date, and the preview of its details. Two of the four steps are checked.">
</p>

The pictures use made-up data.

## Install

### Requirements

- Orca 1.4.291 or newer. Versions 1.1.1 and 1.2.0 are tested with Orca 1.4.308 on macOS. [What is tested](#what-is-tested) says what that covers, and what it does not.
- Orca plugins must be on. If they are off, run `orca plugin system on` first.

### Steps

1. Run this in a terminal:

   ```sh
   orca plugin install Erizo0818/idea-pad
   ```

   This first time, Orca does not install anything. It lists the access that the plugin asks for, and gives a fingerprint that starts with `ap1-`. The plugin asks to:

   - Show its own code in a sandboxed panel inside Orca.
   - Store data in its own storage folder.

   It asks for nothing else. It has no Node.js process, and it does not use the network. It cannot read your projects, terminals or agents.

2. When you trust the plugin, run the command again with the fingerprint:

   ```sh
   orca plugin install Erizo0818/idea-pad --approve <fingerprint>
   ```

   The fingerprint is valid only for these files of this version.

After the install, the plugin key is `erizo0818.idea-pad`. To update and to uninstall:

```sh
orca plugin update erizo0818.idea-pad
```

```sh
orca plugin uninstall erizo0818.idea-pad
```

## Use

Open the Idea Pad panel in Orca's right sidebar. Its icon is a note with a spark. You can also run `orca plugin open erizo0818.idea-pad`.

The panel has two rows at the top. The menu in the first row selects the area: **Prompt**, **Tasks** or **Canvas**. The second row is the toolbar of that area. The canvas is not built yet, so its area shows only a note.

In a narrow panel, some buttons show only their icon. The tooltip names the button.

### Prompts

1. Write a prompt. The text is saved as you type.
2. Click **Save** when the prompt is ready. It goes into the history.
3. Click **Copy**, and paste the prompt where you need it.

| Button | What it does |
| --- | --- |
| History | Shows the saved prompts, newest first. Click one to open it in the editor. Click **Back** to return without a change. |
| + | Starts a new, empty prompt. |
| Edit / Preview | Changes between the Markdown source and the preview. |
| Save | Puts the prompt into the history. |
| Copy | Copies the Markdown source, also from the preview. |

### Tasks

1. Click **New task**, give it a title, and click **Create**. A new task is Open, and has no priority and no due date, unless you set them.
2. Click a task to see and change its title, status, priority, due date and details.
3. Click the circle before a task to mark it as done. Click it again to open it again.

| Part | What it does |
| --- | --- |
| Search | Finds the tasks that have every word in the title or in the details. |
| Order | Sorts by priority, due date, status, title or time of creation. The arrow reverses the order. Done tasks stay at the end, except in the order by status. In the order by due date, tasks without a date come after the others. |
| Filter | Filters by status, by priority, and by due date: no date, or one date. A task must meet every condition. The line under the filters shows the conditions. **Clear filters** removes all of them and does not change a task or the search. |
| List | Shows each task as one row. In a narrow panel the priority is only a coloured dot, and the due date is always a short date, such as Dec 16; the tooltip of the row has all the words. |
| Calendar | Shows how many tasks are due on each day of a month. Click a day to list only its tasks. Click it again, or click **Clear day**, to see the whole month. |
| Select | Selects several tasks, to delete them together. See below. |
| Delete task | On the page of a task. Asks first, and then deletes the task for good. Done tasks stay until you delete them. |

The list and the calendar show the same tasks and use the same search, filters and order. The calendar adds the selected day to the filters. A task without a due date is only in the list. When a day is selected, a new task gets that day as its due date; you can change it.

The details of a task are Markdown. **Edit** shows the source and **Preview** draws it, as for a prompt. Write a step as `- [ ] step`, and click its box in the preview to check it. The source then has `- [x] step`. Everything else in the source stays as it was.

To delete several tasks:

1. Click **Select**. A box comes before each task, and a click on a row now selects it and does not open it. Hold Shift and click to select every row from your last click to this one.
2. **Select all** selects the tasks on screen. With a search, a filter or a day of the calendar, only the tasks that they show.
3. Click **Delete**. The panel lists the titles and asks first. Then it deletes all of these tasks, or none when the storage refuses.

Only tasks on screen are deleted. When a search, a filter or another month hides a selected task, the panel says how many are hidden, and **Delete** leaves them out. They are still selected when they come back. Click **Cancel** or press Escape to leave without a change.

## What is saved, and when

- **A draft** is a prompt that you did not save yet. It is autosaved and comes back when you open the panel again, but it is not in the history.
- **A saved prompt** is in the history. When you open it and edit it, autosave updates the same record. There are no older versions to go back to.
- When you open another prompt or start a new one, the current text is saved first. A draft that is not empty goes into the history, so it is never lost. When the save fails, the panel stays on the current text and says why.
- An empty text does not replace a saved prompt. When you clear a saved prompt, the history keeps its last text until you write something new.
- Autosave runs 0.8 seconds after you stop typing, at least every 3 seconds while you type, and when the panel loses the focus.
- You cannot delete a prompt yet.
- **A new task** is saved when you click **Create**. **Cancel** drops it.
- **Changes to a task** are autosaved at the same moments as a prompt, and when you click **Back** or select another area. There are no older versions. When you clear the title, the task keeps its old title.
- The search, the filters, the order, the month, the selected day and the selected tasks are not saved. They start fresh when the panel loads again.

## Where your data is

Orca keeps the data on your computer, in the storage folder of the plugin. An update replaces only the code and leaves that folder alone, so you do not have to move your data after an update.

- **Automatic copy.** The panel keeps a copy in its own browser storage. When Orca's data file is damaged or empty, the panel asks first: restore the data, export the copy, or delete the copy. Until you choose, it writes nothing. Before it deletes the copy, it asks once more. The copy is on the same computer, so it does not replace a backup.
- **Export and import.** Click the data button at the top right. **Export** saves all prompts, the draft and all tasks as one JSON file. **Import** only adds: it replaces and deletes nothing. When an item differs from yours, both versions stay. The same file a second time adds nothing.
- **Data of a newer version.** When a newer Idea Pad has changed the format of the data, an older version does not open that area, does not change the new data, and asks you to update. The other areas work as usual.
- **Uninstalling deletes the data and the copy.** Export first when you want to keep them.

## Markdown

Prompts and the details of tasks have the same preview. It shows headings, lists, task lists, tables, quotes, code blocks, links, and bold, italic and struck text.

Four things differ from other Markdown previews, because prompts are not web pages:

- Task boxes can be checked only in the details of a task. In the preview of a prompt they are read-only.
- Tags such as `<context>` stay visible as text, and the Markdown between them is drawn. HTML in a prompt never runs.
- One line break starts a new line.
- Images show as links, because the panel has no network. Links to `http`, `https` and `mailto` addresses open through Orca, which can ask you first. Other links, such as file paths, only show their target in a tooltip.

## Language and theme

The panel follows Orca. It is in Chinese when Orca's interface language is Chinese, and in English for every other language. The colours come from the active Orca theme, light or dark, and change with it at once. A new language shows the next time the panel loads.

## Structure

| File | What it does |
| --- | --- |
| `orca-plugin.json` | The manifest: the panel, its icon and the access. |
| `src/panel.html` | The layout and the styles. Each area is one `<section data-area="…">` with its own toolbar and pages. |
| `src/panel.ts` | Draws the prompt area, changes between the areas, and follows the language and the theme. |
| `src/tasks-area.ts` | Draws the tasks area: the list, the calendar, the search, the filters, the order, the select mode and the page of one task. |
| `src/gate.ts` | What is checked before the data is opened: lost data, a new format, and data that this version cannot use. |
| `src/data-dialog.ts` | The dialog for export and import. |
| `src/export-button.ts` | A button that saves the data as a file. |
| `src/storage.ts` | The one storage that all areas use. |
| `src/preview.ts` | Puts a Markdown preview on the page, for prompts and for tasks. |
| `src/dom.ts` | Small helpers that both areas use. |
| `src/lib/pad.ts` | The rules for drafts, saved prompts and the history. It has no DOM and no timers. |
| `src/lib/tasks.ts` | What a task is, the search, the filters, the order, and how the tasks are stored. It has no DOM and no timers. |
| `src/lib/dates.ts` | Days and months without a time zone, and the weeks of a month. |
| `src/lib/autosave.ts` | The pause before an autosave. |
| `src/lib/text-store.ts` | Stores long texts in parts. Orca refuses a panel message over 64 KB. |
| `src/lib/shared-storage.ts` | Orca's storage with the automatic copy. It stops all writes when data is lost, and hears the changes of other windows. |
| `src/lib/copy.ts` | The copy in the browser storage. |
| `src/lib/modules.ts` | What each module stores, how to read and write it, and the steps to a new format. |
| `src/lib/formats.ts` | Brings the data of a module to the current format, and takes in changes made during a rollback. |
| `src/lib/merge.ts` | Merges two sets of data by id, without losing a record. |
| `src/lib/backup.ts` | The export file, the import, and the search for lost data. |
| `src/lib/lock.ts` | Lets several windows write one after another. |
| `src/lib/markdown.ts` | Turns Markdown into HTML for the preview, and finds the place of a task box in the source. |
| `src/lib/i18n.ts` | Every fixed text, in Chinese and in English. |
| `src/vendor/marked.mjs` | The Markdown parser, copied without changes. |

To build the canvas, put its toolbar and its pages into the `canvas` section of `src/panel.html`. The area menu already shows and hides the whole section.

### Rules for a change of the data

Every update must be able to use the old data. So:

1. Add, and change nothing that is there: not a key, not a field, not a meaning. The panel keeps fields of a task that it does not know, but 1.1.x drops them when it writes. So put a new field of a task into another key, such as `tasks@fields`, by the id of the task.
2. A new module has its own key prefix, and is in `MODULES` in `src/lib/modules.ts`. That gives it export, import, the copy and the recovery. Delete data only with `delete` of `src/storage.ts`: it deletes from the copy first. Otherwise the deleted data looks lost the next time.
3. When a format has to change, add a step to the `steps` of the module. It writes the new data to new keys that start with `<module>@<format>`, and leaves the old keys alone. It must check that every record is there. `src/lib/formats.ts` does the rest: it writes, reads back, starts again after an interruption, and runs several steps when a version was skipped.
4. Do not add access or a panel. Orca then waits for a review by the user, and does not update by itself.
5. Do not change `src/lib/released-data.ts`. Version 1.1.1 wrote that data, and the tests use it to show that old data still opens.

## Known limits

- The storage of an Orca plugin holds at most 5 MB and 1024 keys. A short prompt uses one key, and all tasks together use one key while they are short. When the storage is full, the panel says so and keeps your text on screen, so that you can still copy it.
- When two Orca windows show the panel, what one of them saves appears in the other. When both change the same prompt at the same time, the last write wins. Tasks are read again before each change, so only changes to the same field of the same task can replace each other.
- A task that you delete during a rollback to an older version comes back with the next update to a version with a new format. What you add and change during a rollback is kept.
- The panel loads again when Orca updates it. Up to about 3 seconds of typing that is not autosaved yet can be lost.
- An export reads the data item by item, and Orca limits how fast. 300 prompts took up to about 1 minute in a test, with the time to build the copy on the first start.
- Tasks have no reminders, no repeats and no archive, and they do not sync with other calendars.
- Chromium is slow to paste thousands of lines into a text box at once. 2,000 lines took about 2 seconds in a test.

## What is tested

This is about version 1.2.0.

**In Orca 1.4.308 on macOS**, as the plugin from the community catalog:

- An update from 1.1.1 to 1.2.0 with `orca plugin update`. Orca did not ask for a new approval, and the data stayed as it was.

**In Orca 1.4.308 on macOS**, as a development plugin with an ID of its own and made-up data:

- A change from 1.1.1 to 1.2.0 under the same plugin ID, back to 1.1.1, and forward again. This replaced the files of the plugin folder.
- A data file that is damaged, deleted, empty, or without its tasks: the question, the recovery, and the second question before the copy is deleted.
- Export with the save dialog of the system, and import of the same file with the file picker.
- Two panels in one Orca window, with changes at the same time.
- 300 prompts, and data of a newer version.

**Only outside Orca**, in a browser with the storage code of Orca and made-up data:

- The change from 1.0.0 and 1.1.0 to 1.2.0.
- The new pages and dialogs in the dark theme and in Chinese.
- A storage that is full, or that refuses a write.
- Two windows that show the panel.

**Not tested:**

- An update that Orca installs by itself, and the rollback of Orca itself.
- Two Orca windows.
- Windows and Linux.
- Other versions of Orca, also 1.4.291, the oldest one that the plugin accepts.

## Development

```sh
orca plugin validate .
orca plugin test .
orca plugin dev load .
```

The first `dev load` returns `approval_required`, with the access and a fingerprint. After you check the access, run it again with `--approve <fingerprint>`.

The pictures of this README are in `docs/images/`, and those of the store page are in `docs/store/`. Orca installs a plugin from GitHub with every file of its repository except `.git`, so the pictures (about 1.6 MB) are in an installed copy too. The plugin does not load them.

### Type check

The Orca type definitions are not in the repository. First write them to `.orca/types` (`dev load` also writes them):

```sh
orca plugin types .
```

The plugin has no `node_modules` of its own. Use any TypeScript, for example:

```sh
pnpm dlx --package typescript tsc -p tsconfig.json --noEmit
```

No output and exit code 0 means that the check passed.

`orca plugin shot` and `orca plugin open` switch the right sidebar to this panel.

## License

MIT, see [LICENSE](LICENSE). The Markdown parser is [marked](https://github.com/markedjs/marked), under its own MIT License (see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)).
