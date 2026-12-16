import { assert, test } from 'orca/testing'
import { addMonths, daysBetween, formatDay, isDay, monthCells, monthOf, today } from './dates'

test('today is the day on the clock of the reader, at both ends of the day', () => {
  assert.equal(today(new Date(2026, 11, 16, 0, 0, 1)), '2026-12-16')
  assert.equal(today(new Date(2026, 11, 16, 23, 59, 59)), '2026-12-16')
  assert.equal(today(new Date(2027, 0, 1)), '2027-01-01')
})

test('only whole days that exist are days', () => {
  for (const day of ['2026-12-16', '2028-02-29', '0202-01-01']) assert.ok(isDay(day), day)
  for (const day of ['', '2026-02-29', '2026-02-30', '2026-13-01', '2026-1-1', '12026-01-01', null, 20261216]) assert.ok(!isDay(day), String(day))
})

test('months go over the end of a year and stop at the last year', () => {
  assert.equal(addMonths('2026-12', 1), '2027-01')
  assert.equal(addMonths('2027-01', -1), '2026-12')
  assert.equal(addMonths('2026-12', -24), '2024-12')
  assert.equal(addMonths('9999-12', 1), '9999-12')
  assert.equal(addMonths('0001-01', -1), '0001-01')
  assert.equal(monthOf('2026-12-16'), '2026-12')
})

test('days between two dates do not depend on a clock change', () => {
  assert.equal(daysBetween('2026-12-16', '2026-12-16'), 0)
  assert.equal(daysBetween('2026-12-31', '2027-01-01'), 1)
  assert.equal(daysBetween('2026-03-31', '2026-03-28'), -3)
})

test('a month is drawn in whole weeks from Monday', () => {
  const december = monthCells('2026-12')
  assert.deepEqual(december.slice(0, 3), [null, '2026-12-01', '2026-12-02'])
  assert.equal(december.length, 35)
  assert.equal(december.filter(Boolean).length, 31)
  assert.equal(monthCells('2027-02').length, 28)
  assert.equal(monthCells('2028-02').filter(Boolean).at(-1), '2028-02-29')
  // 1 August 2027 is a Sunday: the last cell of the first week.
  assert.equal(monthCells('2027-08').indexOf('2027-08-01'), 6)
  assert.equal(monthCells('2027-08').length, 42)
  assert.equal(monthCells('9999-12').filter(Boolean).length, 31)
})

test('many days share one format, and each language and style has its own', () => {
  const { DateTimeFormat } = Intl
  let made = 0
  Intl.DateTimeFormat = new Proxy(DateTimeFormat, {
    construct: (target, args) => {
      made += 1
      return Reflect.construct(target, args)
    }
  })
  try {
    const days = monthCells('2031-03').filter((day) => day !== null)
    const short = { month: 'short', day: 'numeric' } as const
    assert.deepEqual(days.map((day) => formatDay('en-GB', day, short)), days.map((day) => `${Number(day.slice(8))} Mar`))
    assert.equal(made, 1)
    assert.equal(formatDay('de', '2031-03-05', short), '5. März')
    assert.equal(formatDay('en-GB', '2031-03-05', { ...short, year: 'numeric' }), '5 Mar 2031')
    assert.equal(made, 3)
  } finally {
    Intl.DateTimeFormat = DateTimeFormat
  }
})
