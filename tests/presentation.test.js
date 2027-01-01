import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseRoster } from '../src/roster.js'
import { sortStudents, toCsv, targetAdvice, activityDetail, newestFirst } from '../src/presentation.js'

test('target guidance counts classes with exact totals and handles impossible targets', () => {
  assert.equal(targetAdvice({ held: 71, present: 47 }, 75), 'Attend the next 25 classes to reach 75%.')
  assert.equal(targetAdvice({ held: 3, present: 2 }, 75), 'Attend the next class to reach 75%.')
  assert.equal(targetAdvice({ held: 4, present: 3 }, 75), 'Attendance meets the 75% target.')
  assert.equal(targetAdvice({ held: 2001, present: 1500 }, 75), 'Attend the next 3 classes to reach 75%.')
  assert.match(targetAdvice({ held: 0, present: 0 }, 75), /No counted/)
  assert.match(targetAdvice({ held: 2, present: 1 }, 100), /prevents a 100%/)
})

test('receipt history renders student, class and report instead of exposing internal notice IDs', () => {
  const entry = { action: 'ack', detail: 's1_threshold__2026-12-30' }
  const v = {
    students: [{ name: 'Aarav Reddy', id: 's1', sectionId: 'regular' }],
    sections: [{ name: 'CSE Regular', id: 'regular' }],
    notices: [{ kind: 'threshold', id: entry.detail, studentId: 's1', percent: 66.2 }]
  }
  assert.equal(activityDetail(entry, v), 'Aarav Reddy · CSE Regular · Low attendance · 66.2%')
  assert.equal(
    activityDetail({ ...entry, action: 'followup', detail: entry.detail + ' · Called guardian' }, v),
    'Aarav Reddy · CSE Regular · Low attendance · 66.2% · Called guardian'
  )
  assert.equal(activityDetail(entry, { notices: [] }), 'Archived guardian notice')
})

test('notices use newest date first without changing the source register', () => {
  const notices = [{ createdAt: '2026-12-01T00:00:00Z' }, { createdAt: '2026-12-03T00:00:00Z' }]
  assert.equal(newestFirst(notices)[0], notices[1])
})

test('class lists are read from CSV or spreadsheet cells and unclear rows are reported', () => {
  const read = (text) => parseRoster(text).map((r) => [r.roll, r.name, r.issue])
  assert.deepEqual(read('\uFEFFS.No,Hall Ticket No,Student Name,Father Name\r\n1,22011a0501,"Rao, Asha",B Rao\r\n,,,\r\n'), [
    ['22011A0501', 'Rao, Asha', '']
  ])
  assert.deepEqual(read('1\t22011A0501\tAsha\n2\t22011A0502\tRavi'), [
    ['22011A0501', 'Asha', ''],
    ['22011A0502', 'Ravi', '']
  ])
  assert.match(read('22011A0501,Rao,Asha')[0][2], /Unclear/)
  assert.match(read('Roll number,Name\n22011A0501,Rao,Asha')[0][2], /Unclear/)
  assert.deepEqual(
    read('22011A0501,Asha\n22011a0501,Asha\n22011A0502,\nRavi').map((r) => r[2]),
    ['', 'Listed twice', 'No name', 'No roll number']
  )
  assert.deepEqual(parseRoster(' \n'), [])
})

test('guardian contacts are read only from complete, clearly labelled columns', () => {
  const sections = [{ id: 'aiml', name: 'CSE AIML' }]
  const now = Date.parse('2026-07-08T12:00Z')
  const titles = 'Roll number,Name,Section,Student phone,Guardian name,Guardian phone,Guardian email,Contact verified on,Permission given on\n'
  const one = (row) => parseRoster(titles + row, sections, now)[0]
  const good = one('A101,Asha,cse aiml,9000000000,B Rao,98765 43210,,01/07/2026,2026-07-08')
  assert.equal(good.issue, '')
  assert.equal(good.sectionId, 'aiml')
  assert.deepEqual(good.guardian, { name: 'B Rao', channels: ['whatsapp'], phone: '+919876543210',
    verifiedAt: '2026-07-01T00:00:00+05:30', consentAt: '2026-07-08T00:00:00+05:30' })
  assert.equal(one('A101,Asha,,9000000000,,,,,').guardian, undefined, 'the student phone is ignored')
  assert.equal(one('A101,Asha,,,B Rao,,,,').issue, '')
  assert.match(one('A101,Asha,Civil,,,,,,').issue, /Unknown section/)
  assert.match(one('A101,Asha,,,B Rao,9.19877E+11,,01/07/2026,01/07/2026').issue, /phone/)
  assert.match(one('A101,Asha,,,B Rao,9876543210,,31/02/2026,01/07/2026').issue, /dates/)
  assert.match(one('A101,Asha,,,B Rao,9876543210,,01/07/2026,09/07/2026').issue, /future/)
  assert.match(one('A101,Asha,,,,9876543210,,01/07/2026,01/07/2026').issue, /guardian name/)
})

test('roll numbers sort in university order and exports cannot run formulas', () => {
  const order = ['22011A05A1', '22011A0599', '22011A0501', '22011A05B0'].map((roll) => ({ roll }))
  assert.deepEqual(sortStudents(order, 'roll').map((s) => s.roll), ['22011A0501', '22011A0599', '22011A05A1', '22011A05B0'])
  assert.equal(toCsv([['=1+1', 'a"b', null, 5]]), '\uFEFF\'=1+1,"a""b",,5\r\n')
})
