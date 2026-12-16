# Idea Pad

[English](README.md) | 简体中文

Idea Pad 是一个 Orca 插件。它在右侧栏为长提示词提供一块宽敞的区域：在这里编写、预览和保存提示词，再复制到 agent 的对话里。你不用在狭小的输入框里反复滚动来审阅长提示词。

<p>
  <img src="docs/images/edit-zh.png" width="270" alt="深色主题下的编辑区，显示一条提示词的源文本。工具栏有历史、新建、编辑、预览、保存和复制。">
  <img src="docs/images/preview-zh.png" width="270" alt="浅色主题下同一条提示词的预览，有标题、列表、表格和 rules 标签。">
  <img src="docs/images/history-zh.png" width="270" alt="历史页，有六条已保存的提示词，正在编辑的那条有标记。">
</p>

图中的数据都是编造的。

## 安装

### 需要什么

- Orca 1.4.291 或更新。插件只在 macOS 的 Orca 1.4.308 上验证过。
- Orca 的插件功能开着。关着时先执行 `orca plugin system on`。

### 安装步骤

1. 在终端里执行：

   ```sh
   orca plugin install Erizo0818/idea-pad
   ```

   这一次 Orca 不安装。它列出插件要的访问，并给出一个指纹（`ap1-` 开头）：

   - 在 Orca 里的隔离面板中显示插件自己的代码。
   - 在插件自己的存储文件夹里存数据。

   除此之外没有别的访问。插件没有 Node.js 进程，不联网，也读不到你的项目、终端和 agent。

2. 确认可以信任后，带上指纹再执行一次：

   ```sh
   orca plugin install Erizo0818/idea-pad --approve <指纹>
   ```

   指纹只对这个版本的这些文件有效。

装好后插件的 key 是 `erizo0818.idea-pad`。更新和卸载：

```sh
orca plugin update erizo0818.idea-pad
```

```sh
orca plugin uninstall erizo0818.idea-pad
```

## 使用

1. 在 Orca 的右侧栏打开 Idea Pad 面板，图标是带火花的便笺。也可以执行 `orca plugin open erizo0818.idea-pad`。
2. 编写提示词。内容会自动保存。
3. 写完后点「保存」，提示词进入历史。
4. 点「复制」，再粘贴到需要的地方。

面板顶部有两层。第一层的下拉框选择区域：「提示词」或「画板」。第二层是当前区域的工具栏。画板还没有实现，它的区域只显示一句说明。

| 按钮 | 作用 |
| --- | --- |
| 历史 | 显示已保存的提示词，最新的在最上面。点一条就在编辑区打开它。点「返回」则不做改动直接回去。 |
| ＋ | 新建一条空白提示词。 |
| 编辑 / 预览 | 在 Markdown 源文本和预览之间切换。 |
| 保存 | 把提示词存入历史。 |
| 复制 | 复制 Markdown 源文本，在预览里点也一样。 |

面板较窄时，部分按钮只显示图标，鼠标悬停时显示名称。

## 什么时候保存什么

- **草稿**是还没有点过「保存」的提示词。它会自动保存，再次打开面板时会恢复，但不在历史里。
- **已保存的提示词**在历史里。打开并编辑它时，自动保存会更新同一条记录，没有旧版本可以恢复。
- 打开另一条提示词或者新建时，面板先保存当前内容。不为空的草稿会存入历史，不会丢。保存失败时，面板停在当前内容上，并说明原因。
- 空内容不会覆盖已保存的提示词。把一条已保存的提示词清空后，历史保留它最后的内容，直到你写下新的内容。
- 自动保存的时机：停止输入 0.8 秒后、连续输入时至少每 3 秒一次、面板失去焦点时。
- 现在还不能删除提示词。

数据由 Orca 保存在你的电脑上，在插件自己的存储文件夹里。

## Markdown

预览支持标题、列表、任务列表、表格、引用、代码块、链接，以及粗体、斜体和删除线。

提示词不是网页，所以有三点和其他 Markdown 预览不同：

- `<context>` 这类标签按原文显示，标签之间的 Markdown 正常渲染。提示词里的 HTML 不会执行。
- 一个换行就是新的一行。
- 图片显示为链接，因为面板不联网。`http`、`https` 和 `mailto` 链接通过 Orca 打开，Orca 可能会先询问你。其他链接（例如文件路径）只在悬停时显示目标。

## 语言和主题

面板跟随 Orca。Orca 的界面语言是中文时显示中文，其他语言都显示英文。颜色取自 Orca 当前的主题，支持深色和浅色，切换后立即生效。语言改变后，面板下次加载时生效。

## 结构

| 文件 | 作用 |
| --- | --- |
| `orca-plugin.json` | 清单：面板、图标和访问项。 |
| `src/panel.html` | 布局和样式。每个区域是一个 `<section data-area="…">`，有自己的工具栏和页面。 |
| `src/panel.ts` | 绘制面板、响应按钮、决定何时自动保存。 |
| `src/lib/pad.ts` | 草稿、已保存提示词和历史的规则，不含 DOM 和定时器。 |
| `src/lib/text-store.ts` | 把长文本分片存储。Orca 拒绝超过 64 KB 的面板消息。 |
| `src/lib/markdown.ts` | 把 Markdown 转成预览用的 HTML。 |
| `src/lib/i18n.ts` | 所有固定文字，中文和英文。 |
| `src/vendor/marked.mjs` | Markdown 解析器，原样复制。 |

以后实现画板时，把它的工具栏和页面放进 `src/panel.html` 的 `canvas` 区域。区域下拉框已经会整块显示和隐藏它。

## 已知限制

- Orca 插件的存储最多 5 MB、1024 个 key。一条短提示词占一个 key。存储写满时，面板会提示，并把内容留在屏幕上，你仍然可以复制。
- 两个 Orca 客户端同时显示这个面板时，以最后一次写入为准。
- 一次粘贴几千行到文本框时，Chromium 本身较慢。测试中粘贴 2,000 行用了约 2 秒。

## 开发

```sh
orca plugin validate .
orca plugin test .
orca plugin dev load .
```

第一次 `dev load` 会返回 `approval_required`，并列出访问项和指纹。确认访问项后，加 `--approve <指纹>` 再执行一次。

README 里的图在 `docs/images/`。Orca 从 GitHub 安装插件时会复制仓库里除 `.git` 外的所有文件，所以安装好的插件里也有这些图（约 0.5 MB）。插件不加载它们。

### 类型检查

Orca 的类型定义不在仓库里。先把它们写进 `.orca/types`（`dev load` 也会写）：

```sh
orca plugin types .
```

插件没有自己的 `node_modules`。用任意一份 TypeScript 检查，例如：

```sh
pnpm dlx --package typescript tsc -p tsconfig.json --noEmit
```

没有输出、退出码是 0 就是通过。

`orca plugin shot` 和 `orca plugin open` 会把右侧栏切到这个面板。

## 许可证

MIT，见 [LICENSE](LICENSE)。Markdown 解析器是 [marked](https://github.com/markedjs/marked)，按它自己的 MIT 许可证使用（见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)）。
