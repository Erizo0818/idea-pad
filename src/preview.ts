// The preview of a Markdown text. The prompt and the details of a task use it.
import { renderMarkdown } from './lib/markdown'

/** `empty` stands in place of a text that says nothing. */
export function showMarkdown(page: HTMLElement, source: string, empty: string): void {
  if (source.trim()) {
    page.innerHTML = renderMarkdown(source)
    return
  }
  const note = document.createElement('p')
  note.className = 'empty'
  note.textContent = empty
  page.replaceChildren(note)
}

/** A link must not load a page in the panel. `open` gets its address. */
export function onLink(page: HTMLElement, open: (url: string) => void): void {
  page.addEventListener('click', (event) => {
    const link = event.target instanceof Element ? event.target.closest('a') : null
    if (!link) return
    event.preventDefault()
    open(link.href)
  })
}
