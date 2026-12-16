// Draws Markdown for the preview. Prompts are full of tags such as <context>, so a tag is text
// here, never HTML. This also keeps markup that was pasted into a prompt from running in the panel.
import { Marked } from '../vendor/marked.mjs'

const TAG_LINE = /^ {0,3}(<\/?[A-Za-z][\w:.-]*(?:\s[^<>\n]*)?>)[ \t]*(?:\n+|$)/
const FENCE = /^\s*(`{3,}|~{3,})/
const OPENABLE = /^(?:https?:\/\/|mailto:)/i

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (char) => ENTITIES[char]!)

/** A link that Orca can open. Any other target, such as a file path, is shown but is no link. */
function linkHtml(href: string, inner: string): string {
  const title = `title="${escapeHtml(href)}"`
  return OPENABLE.test(href) ? `<a href="${escapeHtml(href)}" ${title}>${inner}</a>` : `<span class="ref" ${title}>${inner}</span>`
}

const marked = new Marked({
  gfm: true,
  // A line break in a prompt is meant as one.
  breaks: true,
  tokenizer: { html: () => undefined, tag: () => undefined },
  renderer: {
    link({ href, tokens }) {
      return linkHtml(href, this.parser.parseInline(tokens))
    },
    // The panel has no network, so an image shows as a link to it.
    image: ({ href, text }) => linkHtml(href, escapeHtml(text || href))
  },
  extensions: [
    {
      name: 'tagLine',
      level: 'block',
      tokenizer(src) {
        const match = TAG_LINE.exec(src)
        return match ? { type: 'tagLine', raw: match[0], text: match[1]! } : undefined
      },
      renderer: ({ text }) => `<div class="tag">${escapeHtml(text)}</div>\n`
    }
  ]
})

/** Puts a blank line before a line with only a tag, or Markdown joins it to the list or text above. */
function separateTagLines(source: string): string {
  const lines: string[] = []
  let fence = ''
  for (const line of source.split('\n')) {
    const mark = FENCE.exec(line)?.[1]
    if (fence) {
      if (mark?.startsWith(fence) && line.trim() === mark) fence = ''
    } else if (mark) {
      fence = mark
    } else if (TAG_LINE.test(line) && lines.at(-1)?.trim()) {
      lines.push('')
    }
    lines.push(line)
  }
  return lines.join('\n')
}

export function renderMarkdown(source: string): string {
  return marked.parse(separateTagLines(source), { async: false })
}
