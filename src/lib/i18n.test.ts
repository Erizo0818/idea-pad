import { assert, test } from 'orca/testing'
import { reasonText, resolveLang, TEXT } from './i18n'

test('Chinese for every zh locale, English for the rest', () => {
  for (const locale of ['zh', 'zh-CN', 'ZH-Hant-TW', 'zh_CN']) assert.equal(resolveLang(locale), 'zh')
  for (const locale of ['en', 'en-SG', 'ja-JP', 'zhx', '', null, undefined]) assert.equal(resolveLang(locale), 'en')
})

test('a full storage has its own sentence; other reasons stay as they are', () => {
  assert.equal(reasonText(TEXT.zh, new Error('storage exceeds 5242880 bytes')), '插件的存储空间已满')
  assert.equal(reasonText(TEXT.en, new Error('storage exceeds the 1024-key limit')), 'the storage of the plugin is full')
  assert.equal(reasonText(TEXT.en, new Error('too many panel requests')), 'too many panel requests')
})
