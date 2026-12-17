import { assert, test } from 'orca/testing'
import { MODULES } from './modules'
import { dueText, fullDay, monthName, reasonText, resolveLang, TEXT, tinyDay } from './i18n'

test('Chinese for every zh locale, English for the rest', () => {
  for (const locale of ['zh', 'zh-CN', 'ZH-Hant-TW', 'zh_CN']) assert.equal(resolveLang(locale), 'zh')
  for (const locale of ['en', 'en-SG', 'ja-JP', 'zhx', '', null, undefined]) assert.equal(resolveLang(locale), 'en')
})

test('a full storage has its own sentence; other reasons stay as they are', () => {
  assert.equal(reasonText(TEXT.zh, new Error('storage exceeds 5242880 bytes')), '插件的存储空间已满')
  assert.equal(reasonText(TEXT.en, new Error('storage exceeds the 1024-key limit')), 'the storage of the plugin is full')
  assert.equal(reasonText(TEXT.en, new Error('too many panel requests')), 'too many panel requests')
})

test('a due date near today has a name; a missed one says so, unless the task is done', () => {
  const now = '2026-12-16'
  assert.equal(dueText('en', '2026-12-16', now, false), 'Today')
  assert.equal(dueText('en', '2026-12-17', now, false), 'Tomorrow')
  assert.equal(dueText('en', '2026-12-15', now, false), 'Yesterday, overdue')
  assert.equal(dueText('en', '2026-12-15', now, true), 'Yesterday')
  assert.equal(dueText('en', '2026-12-20', now, false), 'Dec 20')
  assert.equal(dueText('en', '2027-01-02', now, false), 'Jan 2, 2027')
  assert.equal(dueText('zh', '2026-12-20', now, false), '12月20日')
  assert.equal(dueText('zh', '2026-12-01', now, false), '12月1日（已逾期）')
})

test('months and days are named in the language of the panel', () => {
  assert.equal(monthName('zh', '2026-12'), '2026年12月')
  assert.equal(monthName('en', '2026-12'), 'December 2026')
  assert.equal(fullDay('en', '2026-12-16'), 'Wednesday, December 16, 2026')
})

test('the short date of a narrow panel cannot be read as another day', () => {
  const now = '2026-12-16'
  assert.equal(tinyDay('en', '2026-03-05', now), 'Mar 5')
  assert.equal(tinyDay('en', '2027-03-05', now), 'Mar 5 ’27')
  assert.equal(tinyDay('zh', '2026-03-05', now), '3/5')
  assert.equal(tinyDay('zh', '2027-03-05', now), '27/3/5')
})

test('the question before the copy is deleted names what goes', () => {
  assert.match(TEXT.en.giveUpText(TEXT.en.counts({ prompt: 4, tasks: 1 })), /this content: 4 prompts and 1 task\. After .* cannot bring it back/)
  assert.match(TEXT.zh.giveUpText(TEXT.zh.counts({ prompt: 4, tasks: 1 })), /这些内容：4 条提示词、1 条任务。.*无法再恢复/)
  assert.match(TEXT.en.giveUpText(''), /this content\. /)
  assert.match(TEXT.zh.giveUpText(''), /这些内容。/)
})

test('every module has a name for its records', () => {
  for (const text of Object.values(TEXT)) {
    for (const { name } of MODULES) assert.notEqual(text.counts({ [name]: 2 }), text.counts({}))
  }
  assert.equal(TEXT.en.counts({ prompt: 1, tasks: 2 }), '1 prompt and 2 tasks')
  assert.equal(TEXT.zh.counts({ prompt: 0, tasks: 2 }), '2 条任务')
  assert.equal(TEXT.zh.counts({ prompt: 0, tasks: 0 }), '没有内容')
})
