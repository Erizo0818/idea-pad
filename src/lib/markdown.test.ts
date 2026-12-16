import { assert, test } from 'orca/testing'
import { findMark, renderMarkdown } from './markdown'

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

/** Every task box of these texts is followed by its number, in the order in which they are drawn. */
const BOXES = [
  '- [ ] #0\n- [x] #1\n- [X] #2\n- no box',
  '* [ ] #0\n+ [x] #1\n\n1. [ ] #2\n2) [x] #3',
  '- [ ] #0\n  - [x] #1\n    - [ ] #2\n  - [ ] #3\n- [x] #4',
  '- [ ] #0\n\n- [x] #1\n\n  more text\n\n  - [ ] #2\n',
  '> - [ ] #0\n>   - [x] #1\n>\n> > - [ ] #2',
  '- [ ] #0 [ ] [x] not a box\n- [x] #1 `[ ]`',
  'Use [ ] or [x] here.\n\n```\n- [ ] code\n```\n\n    - [ ] code\n\n- [ ] #0\n- [x] #1',
  '- [ ] #0\n  ```\n  - [ ] code\n  ```\n- [ ] #1',
  '-\n  [ ] no box\n- [ ]\n- [ ] #0',
  '<steps>\n- [ ] #0\n- [x] #1\n</steps>\n<next id="1">\n- [ ] #2\n</next>',
  '| [ ] | [x] |\n| - | - |\n| [ ] | [x] |\n\n- [ ] #0',
  '[x]: https://a.b\n\n- [x] #0\n- [ ] [x] #1',
  '- [ ] **#0** 中文 💡\n- [ ] [link](https://a.b) #1\n\n---\n\n# [ ] title\n\n- [ ] #2'
]

test('every task box finds its own mark in the source', () => {
  for (const source of BOXES) {
    const drawn = renderMarkdown(source).match(/type="checkbox"/g)?.length ?? 0
    assert.equal(drawn, new Set(source.match(/#\d/g)).size, source)
    for (let index = 0; index < drawn; index += 1) {
      const at = findMark(source, index)
      assert.ok(at !== null, `box ${index} of ${source}`)
      assert.equal(source[at - 1]! + source[at + 1]!, '[]')
      const line = source.slice(at).split('\n')[0]!
      assert.ok(line.includes(`#${index}`), `box ${index} went to ${line}`)
    }
  }
})

test('a box that is not there has no mark', () => {
  assert.equal(findMark('- [ ] one', 1), null)
  assert.equal(findMark('[ ] no list', 0), null)
  assert.equal(findMark('', 0), null)
})

test('boxes with the same words are told apart', () => {
  const source = '- [ ] same\n- [ ] same\n- [ ] same'
  assert.deepEqual([0, 1, 2].map((index) => findMark(source, index)), [3, 14, 25])
})

test('a box is found in a long text in reasonable time', () => {
  const source = '## 标题\n正文 [ ] 一行\n- [ ] 列表\n- [x] 列表\n\n'.repeat(400)
  const started = Date.now()
  assert.equal(source.slice(findMark(source, 799)!).split('\n')[0], 'x] 列表')
  const used = Date.now() - started
  assert.ok(used < 1_000, `${used} ms`)
})
