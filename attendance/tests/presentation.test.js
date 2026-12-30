import { test } from 'node:test'
import assert from 'node:assert/strict'
import { targetAdvice, activityDetail, newestFirst } from '../src/presentation.js'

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
