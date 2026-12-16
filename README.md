# Idea Pad

English | [简体中文](README.zh-CN.md)

Idea Pad is an Orca plugin. It gives long prompts a roomy place in Orca's right sidebar: you write, preview and keep them there, and then copy them into the chat of an agent. You do not have to review a long prompt by scrolling in a small input box.

<p>
  <img src="docs/images/edit-en.png" width="270" alt="The editor in the dark theme, with the source of a prompt. The toolbar has History, New, Edit, Preview, Save and Copy.">
  <img src="docs/images/preview-en.png" width="270" alt="The preview of the same prompt in the light theme, with headings, a list, a table and the rules tags.">
  <img src="docs/images/history-en.png" width="270" alt="The history page with six saved prompts. The one that is open is marked.">
</p>

The pictures use made-up data.

## Install

### Requirements

- Orca 1.4.291 or newer. The plugin is tested only with Orca 1.4.308 on macOS.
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

1. Open the Idea Pad panel in Orca's right sidebar. Its icon is a note with a spark. You can also run `orca plugin open erizo0818.idea-pad`.
2. Write a prompt. The text is saved as you type.
3. Click **Save** when the prompt is ready. It goes into the history.
4. Click **Copy**, and paste the prompt where you need it.

The panel has two rows at the top. The menu in the first row selects the area: **Prompt** or **Canvas**. The second row is the toolbar of that area. The canvas is not built yet, so its area shows only a note.

| Button | What it does |
| --- | --- |
| History | Shows the saved prompts, newest first. Click one to open it in the editor. Click **Back** to return without a change. |
| + | Starts a new, empty prompt. |
| Edit / Preview | Changes between the Markdown source and the preview. |
| Save | Puts the prompt into the history. |
| Copy | Copies the Markdown source, also from the preview. |

In a narrow panel, some buttons show only their icon. The tooltip names the button.

## What is saved, and when

- **A draft** is a prompt that you did not save yet. It is autosaved and comes back when you open the panel again, but it is not in the history.
- **A saved prompt** is in the history. When you open it and edit it, autosave updates the same record. There are no older versions to go back to.
- When you open another prompt or start a new one, the current text is saved first. A draft that is not empty goes into the history, so it is never lost. When the save fails, the panel stays on the current text and says why.
- An empty text does not replace a saved prompt. When you clear a saved prompt, the history keeps its last text until you write something new.
- Autosave runs 0.8 seconds after you stop typing, at least every 3 seconds while you type, and when the panel loses the focus.
- You cannot delete a prompt yet.

Orca keeps the data on your computer, in the storage folder of the plugin.

## Markdown

The preview shows headings, lists, task lists, tables, quotes, code blocks, links, and bold, italic and struck text.

Three things differ from other Markdown previews, because prompts are not web pages:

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
| `src/panel.ts` | Draws the panel, answers the buttons, and decides when to autosave. |
| `src/lib/pad.ts` | The rules for drafts, saved prompts and the history. It has no DOM and no timers. |
| `src/lib/text-store.ts` | Stores long texts in parts. Orca refuses a panel message over 64 KB. |
| `src/lib/markdown.ts` | Turns Markdown into HTML for the preview. |
| `src/lib/i18n.ts` | Every fixed text, in Chinese and in English. |
| `src/vendor/marked.mjs` | The Markdown parser, copied without changes. |

To build the canvas, put its toolbar and its pages into the `canvas` section of `src/panel.html`. The area menu already shows and hides the whole section.

## Known limits

- The storage of an Orca plugin holds at most 5 MB and 1024 keys. A short prompt uses one key. When the storage is full, the panel says so and keeps your text on screen, so that you can still copy it.
- When two Orca clients show the panel at the same time, the last write wins.
- Chromium is slow to paste thousands of lines into a text box at once. 2,000 lines took about 2 seconds in a test.

## Development

```sh
orca plugin validate .
orca plugin test .
orca plugin dev load .
```

The first `dev load` returns `approval_required`, with the access and a fingerprint. After you check the access, run it again with `--approve <fingerprint>`.

The pictures of this README are in `docs/images/`. Orca installs a plugin from GitHub with every file of its repository except `.git`, so the pictures (about 0.5 MB) are in an installed copy too. The plugin does not load them.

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
