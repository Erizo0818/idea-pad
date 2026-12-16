import { assert, test } from 'orca/testing'
import { renderMarkdown } from './markdown'

const has = (source: string, ...parts: string[]): void => {
  const html = renderMarkdown(source)
  for (const part of parts) assert.ok(html.includes(part), `${JSON.stringify(part)} is not in ${html}`)
}

test('common Markdown is drawn', () => {
  has('# Title', '<h1>Title</h1>')
  has('**bold** and `code`', '<strong>bold</strong>', '<code>code</code>')
  has('- a\n- b', '<li>a</li>', '<li>b</li>')
  has('- [x] done', 'type="checkbox"', 'checked')
  has('| a | b |\n| - | - |\n| 1 | 2 |', '<table>', '<td>1</td>')
  has('```ts\nif (a < b) {}\n```', '<pre><code', 'if (a &lt; b) {}')
  has('line one\nline two', 'line one<br>line two')
})

test('tags stay visible, and Markdown inside them is drawn', () => {
  const html = renderMarkdown('<rules>\n- be **brief**\n- use pnpm\n</rules>\n<task id="1">\nDo it.\n</task>')
  assert.ok(html.includes('<div class="tag">&lt;rules&gt;</div>'))
  assert.ok(html.includes('<li>be <strong>brief</strong></li>'))
  assert.ok(html.includes('<li>use pnpm</li>\n</ul>\n<div class="tag">&lt;/rules&gt;</div>'))
  assert.ok(html.includes('<div class="tag">&lt;task id=&quot;1&quot;&gt;</div>\n<p>Do it.</p>'))
  has('Put it in <answer> tags', '&lt;answer&gt; tags')
  has('<!-- note -->', '&lt;!-- note --&gt;')
})

test('tags in a code block stay as they are', () => {
  has('```xml\n<a>\ntext\n<b>\n```', '&lt;a&gt;\ntext\n&lt;b&gt;')
  has('- step\n  ```xml\n  text\n  <b>\n  ```', 'text\n&lt;b&gt;')
})

test('markup in a prompt never becomes HTML', () => {
  const sources = [
    '<img src=x onerror=alert(1)>',
    'a <img src=x onerror=alert(1)> b',
    '<script>alert(1)</script>',
    '<svg/onload=alert(1)>',
    '- <iframe src="https://a.b">',
    '| <img src=x onerror=alert(1)> |\n| - |\n| <b onclick=alert(1)>x</b> |',
    '![<img src=x onerror=alert(1)>](x)',
    '[<img src=x onerror=alert(1)>](https://a.b)',
    '[a](https://a.b/"onmouseover="alert(1))',
    '[a](https://a.b "x\\" onmouseover=\\"alert(1)")',
    '```"><img src=x onerror=alert(1)>\nx\n```'
  ]
  for (const source of sources) {
    const tags = renderMarkdown(source).match(/<[a-z][^>]*>/gi) ?? []
    for (const tag of tags) {
      assert.ok(!/^<(?:img|script|svg|iframe|b)\b/i.test(tag), `${tag} from ${source}`)
      assert.ok(!/\son\w+=/i.test(tag.replace(/"[^"]*"/g, '""')), `${tag} from ${source}`)
    }
  }
})

test('only web and mail addresses are links; images show as links', () => {
  has('[docs](https://a.b/c?d=1&e=2)', '<a href="https://a.b/c?d=1&amp;e=2"')
  has('[me](mailto:a@b.c)', '<a href="mailto:a@b.c"')
  has('[file](./src/a.ts)', '<span class="ref" title="./src/a.ts">file</span>')
  has('![shot](https://a.b/c.png)', '<a href="https://a.b/c.png"', '>shot</a>')
  for (const href of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,x', 'file:///etc/passwd', '&#106;avascript:alert(1)']) {
    assert.ok(!renderMarkdown(`[x](${href})`).includes('<a '), href)
  }
})

test('a long text is drawn in reasonable time', () => {
  const started = Date.now()
  renderMarkdown('## 标题\n正文 <tag> 一行\n- 列表\n- 列表\n</tag>\n\n'.repeat(10_000))
  assert.ok(Date.now() - started < 5_000)
})
