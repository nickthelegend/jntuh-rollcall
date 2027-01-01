import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, dutyTally, mutate, project, queue, schedule, scheduleNotices, shift, stats, today } from '../server/domain.js'
import { seed, demoAction } from '../server/demo.js'
import { detect } from '../server/anomaly.js'
import { environment } from '../server/store.js'
import { invitation, sendMessage } from '../server/providers.js'
import { verifiedContact } from '../server/provision.js'
import handler from '../api/index.js'

const now = Date.parse('2026-07-08T12:00Z')
const date = today(now)
const faculty = { role: 'faculty', name: 'Department coordinator' }
const student = { role: 'student', name: 'Sample student', studentId: 's1' }
const guardian = { role: 'guardian', name: 'Sample guardian', studentId: 's1' }
const change = (data, action, p, actor = faculty) => mutate(data, action, p, actor, now)
const slot = { sectionId: 'regular', subject: 'Data Structures', day: 3, start: '10:00', end: '11:00',
  room: '201', teacher: 'Lecturer A' }
const enrol = (data, roll) => change(data, 'enroll', { sectionId: 'regular', name: 'Sample learner', roll })
const registration = { date, slotId: 'slot1', marks: { s1: 'absent', s2: 'late' } }
function fixture() {
  const data = blank()
  enrol(data, 'R001')
  enrol(data, 'R002')
  data.students[0].channels = ['email', 'sms']
  change(data, 'slot', slot)
  return data
}

test('sample contains seven second-year sections and daily registers, independent from an empty campus', () => {
  const state = seed(now)
  assert.equal(state.sections.length, 7)
  assert.ok(state.sections.every(s => s.year === 2 && s.department === 'CSE'))
  for (const section of state.sections) {
    const periods = schedule(state, section.id, date)
    assert.equal(periods.length, 5)
    assert.equal(Object.keys(periods[0].marks).length, 30)
    assert.equal(Object.keys(periods[1].marks).length, 0)
  }
  assert.equal(blank().students.length, 0)
  assert.throws(() => demoAction(blank(), 'switch', { role: 'faculty' }), /sample/)
})

test('IST date arithmetic, leap days and invalid input', () => {
  assert.equal(today(Date.parse('2026-12-31T18:30Z')), '2027-01-01')
  assert.equal(shift('2024-03-01', -1), '2024-02-29')
  assert.throws(() => schedule(blank(), 'regular', '2026-02-29'), /date/)
})

test('section, year, duplicate enrolment, timetable and room constraints', () => {
  const data = fixture()
  assert.throws(() => change(data, 'section', data.sections[0]), /exists/)
  change(data, 'section', { department: 'CSE', year: 4, name: 'CSE Regular' })
  assert.throws(() => enrol(data, 'r001'), /already/)
  assert.throws(() => change(data, 'slot', { ...slot, end: '09:20' }), /time/)
  assert.throws(() => change(data, 'slot', { ...slot, room: '202', sectionId: 'aiml' }), /already/)
  assert.throws(() => change(data, 'slot', { ...slot, teacher: 'Teacher B', sectionId: 'aiml' }), /already/)
  change(data, 'slot', { ...slot, start: '11:00', end: '12:00' })
  assert.throws(() => change(data, 'exception', { ...registration, start: '10:50', end: '11:30', cancelled: false }), /already/)
})

test('one-off cancellation and rescheduling leave the recurring timetable unchanged', () => {
  const data = fixture()
  change(data, 'exception', { ...registration, cancelled: true })
  assert.throws(() => change(data, 'mark', registration), /Restore/)
  change(data, 'exception', { ...registration, cancelled: false, room: '209' })
  assert.equal(schedule(data, 'regular', date)[0].room, '209')
  assert.equal(schedule(data, 'regular', shift(date, 7))[0].room, '201')
  change(data, 'mark', registration)
  assert.throws(() => change(data, 'exception', { ...registration, cancelled: true }), /completed/)
  change(data, 'slot', { ...slot, id: 'slot1', subject: 'Different subject' })
  assert.equal(schedule(data, 'regular', date)[0].subject, slot.subject)
})

test('attendance rejects future, partial and forged registers, requires a reason for corrections', () => {
  const data = fixture()
  assert.throws(() => change(data, 'mark', { ...registration, date: shift(date, 7) }), /Future/)
  assert.throws(() => change(data, 'mark', { ...registration, marks: { s1: 'absent' } }), /everyone/)
  assert.throws(() => change(data, 'mark', { ...registration, marks: { s1: 'abc', s2: 'present' } }), /everyone/)
  change(data, 'mark', registration)
  assert.deepEqual(stats(data, 's2'), { held: 1, present: 1, absent: 0, excused: 0, duty: 0, late: 1, percent: 100 })
  assert.equal(data.notices.length, 1)
  assert.equal(data.notices[0].status, 'queued')
  enrol(data, 'R003')
  assert.throws(() => change(data, 'mark', registration), /reason/)
  change(data, 'mark', { ...registration, marks: { s1: 'excused', s2: 'late' }, reason: 'Approved leave' })
  assert.equal(stats(data, 's1').percent, null)
  assert.equal(stats(data, 's3').held, 0)
  assert.match(data.audit[0].detail, /Approved leave.*absent → excused/)
  assert.equal(data.sessions.length, 1)
})

test('student and guardian projections exclude other marks, audit, phone data and private follow-ups', () => {
  const data = seed(now)
  for (const actor of [student, guardian]) {
    const view = project(data, actor)
    assert.equal(view.sections.length, 1)
    assert.equal(view.students.length, 1)
    assert.deepEqual(view.students[0].channels, [])
    assert.equal(view.audit.length, 0)
    assert.ok(view.sessions.every(s => Object.keys(s.marks).every(id => id === 's1')))
    assert.throws(() => change(data, 'policy', data.policy, actor), /Faculty/)
    assert.throws(() => change(data, 'mark', registration, actor), /Faculty/)
  }
  assert.equal(project(data, student).notices.length, 0)
  const n = project(data, guardian, now).notices[0]
  assert.ok(n.needsFollowUp)
  assert.throws(() => change(data, 'ack', { id: n.id }, student), /guardian/)
  assert.throws(() => change(data, 'ack', { id: n.id }, { ...guardian, studentId: 's2' }), /private/)
  change(data, 'followup', { id: n.id, note: 'Called' })
  assert.equal(project(data, guardian).notices[0].followup, null)
  change(data, 'ack', { id: n.id }, guardian)
  const updated = project(data, guardian).notices[0]
  assert.equal(updated.status, 'acknowledged')
  assert.equal(updated.needsFollowUp, false)
  assert.ok(project(data, faculty).notices.some(x => x.id === n.id && x.followup.note === 'Called'))
})

test('notice deduplication, exact low threshold, unverified contacts, scheduled periods', () => {
  const data = fixture()
  data.sessions = ['present', 'present', 'present', 'absent'].map((mark, i) => ({
    date: shift(date, -15 - i), marks: { s1: mark, s2: 'absent' }
  }))
  assert.equal(queue(data, 'threshold', 'regular', null, now), 1)
  assert.equal(data.notices[0].studentId, 's2')
  assert.equal(data.notices[0].status, 'unverified')
  assert.equal(queue(data, 'threshold', 'regular', null, now), 0)
  change(data, 'policy', { threshold: 76, weekly: true, monthly: true })
  assert.equal(scheduleNotices(data, now), 3)
  assert.equal(scheduleNotices(data, now), 0)
  const monthly = data.notices.find(n => n.kind === 'monthly')
  assert.equal(monthly.from, '2026-06-01')
  assert.equal(monthly.to, '2026-06-30')
  const sample = seed(now)
  sample.notices = []
  scheduleNotices(sample, now)
  const weekly = sample.notices.find(n => n.kind === 'weekly')
  assert.equal(weekly.from, '2026-06-29')
  assert.equal(weekly.to, '2026-07-05')
  assert.ok(sample.notices.every(n => ['simulated', 'unverified'].includes(n.status)))
})

test('campus fails closed on Vercel or missing secrets and delivery is disabled by default', async () => {
  const cfg = { APP_MODE: 'campus', MONGODB_URI: 'mongodb://localhost', CAMPUS_ORIGIN: 'https://campus.example.invalid' }
  assert.throws(() => environment({ ...cfg, VERCEL: '1' }), /unavailable/)
  assert.throws(() => environment({ ...cfg, MONGODB_URI: '' }), /unavailable/)
  assert.throws(() => environment({ ...cfg, CAMPUS_ORIGIN: 'http://test' }), /unavailable/)
  assert.throws(() => verifiedContact({ channels: ['sms'] }), /verification/)
  await assert.rejects(sendMessage('email', {}, {}, cfg), /disabled/)
  await assert.rejects(sendMessage('sms', {}, {}, { APP_MODE: 'demo', DELIVERY_ENABLED: 'true' }), /disabled/)
  const { subject, text } = invitation(cfg.CAMPUS_ORIGIN)
  assert.match(text, /guardian/)
  assert.doesNotMatch(subject + text, /attendance|student|roll number|absence|%|threshold/i)
  for (const host of ['mongo', '127.0.0.1', '[::1]', '10.11.0.15', '192.168.2.8', '172.16.2.2']) {
    assert.equal(environment({ ...cfg, MONGODB_URI: 'mongodb://user:pass@' + host + ':27017/rollcall?authSource=admin' }), 'campus')
  }
  for (const uri of ['mongodb+srv://mongo', 'mongodb://10.0.0.1.external.invalid', 'mongodb://10.0.0.1,example.org',
    'mongodb://mongo/?proxyHost=outside', 'mongodb://127.0.0.1@outside.invalid', 'mongodb://172.32.2.2']) {
    assert.throws(() => environment({ ...cfg, MONGODB_URI: uri }), /unavailable/)
  }
})

test('demo web handler never accepts cross-site requests', async () => {
  let response
  const res = { setHeader() {}, end(text) { response = JSON.parse(text) } }
  await handler({ url: '/api/index?action=mark', method: 'POST', headers: { 'sec-fetch-site': 'cross-site' } }, res)
  assert.equal(res.statusCode, 403)
  assert.match(response.error, /attendance app/)
})

test('phone adapters send a generic SMS summary and an approved WhatsApp alert without rates or dates', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, req) => {
    calls.push({ url, fields: Object.fromEntries(req.body) })
    return new Response(JSON.stringify({ sid: 'test-receipt', status: 'queued' }))
  })
  const config = {
    APP_MODE: 'campus', MONGODB_URI: 'mongodb://mongo', DELIVERY_ENABLED: 'true',
    CAMPUS_ORIGIN: 'https://campus.example.invalid', TWILIO_ACCOUNT_SID: 'AC' + '0'.repeat(32),
    TWILIO_AUTH_TOKEN: 'fake', TWILIO_SMS_FROM: '+12025550111', TWILIO_WHATSAPP_FROM: '+12025550112',
    TWILIO_WHATSAPP_ALERT_CONTENT_SID: 'alert-template'
  }
  const contact = verifiedContact({ channels: ['sms', 'whatsapp'], phone: '+12025550100',
    verifiedAt: '2020-01-01', consentAt: '2020-01-01' })
  assert.equal(await sendMessage('sms', contact, { kind: 'weekly' }, config), 'test-receipt')
  await assert.rejects(sendMessage('whatsapp', contact, { kind: 'weekly', name: 'Asha' }, config), /alerts only/)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].fields.Body, invitation(config.CAMPUS_ORIGIN).text)
  assert.equal(calls[0].fields.To, contact.phone)
  // Low attendance alerts name the student.
  const alert = { kind: 'threshold', name: 'Asha "A" Rao' }
  assert.equal(await sendMessage('whatsapp', contact, alert, config), 'test-receipt')
  assert.equal(calls[1].fields.ContentSid, 'alert-template')
  assert.equal(calls[1].fields.Body, undefined)
  assert.equal(calls[1].fields.To, 'whatsapp:' + contact.phone)
  assert.deepEqual(JSON.parse(calls[1].fields.ContentVariables), { 1: alert.name })
  await sendMessage('sms', contact, alert, config)
  assert.match(calls[2].fields.Body, /attendance of Asha "A" Rao is currently below/)
  assert.doesNotMatch(calls[2].fields.Body, /%|\d{2,}/)
})

test('local demo persists a guardian receipt even when browser storage is unavailable', async t => {
  const { open, send } = await import('../server/client.js')
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ mode: 'demo-local' })))
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: undefined })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else delete globalThis.localStorage
  })
  const start = await open()
  assert.equal(start.mode, 'demo')
  assert.match(start.storageWarning, /unavailable/)
  const account = await send('switch', { role: 'guardian' })
  await send('ack', { id: account.notices[0].id })
  const facultyView = await send('switch', { role: 'faculty' })
  assert.ok(facultyView.notices.find(n => n.id === account.notices[0].id).acknowledgedAt)
})

test('a removed student keeps past marks, leaves new registers and can return', () => {
  const data = fixture()
  for (const s of data.students) s.enrolledAt = '2026-01-01'
  change(data, 'mark', registration)
  const [alert] = data.notices
  assert.equal(alert.status, 'queued')
  change(data, 'unenroll', { id: 's1' })
  assert.equal(alert.status, 'followed-up')
  assert.deepEqual(data.students[0].channels, [])
  assert.throws(() => project(data, student), /enrolment/)
  assert.throws(() => change(data, 'unenroll', { id: 's1' }), /already/)
  assert.equal(queue(data, 'weekly', 'regular', null, now), 1)
  // Correcting the old register must keep the removed student's mark.
  change(data, 'mark', { ...registration, marks: { s1: 'absent', s2: 'present' }, reason: 'Typo' })
  assert.equal(data.sessions[0].marks.s1, 'absent')
  assert.throws(() => change(data, 'mark', { slotId: 'slot1', date: shift(date, -7),
    marks: { s1: 'present', s2: 'present' } }), /everyone/)
  change(data, 'mark', { slotId: 'slot1', date: shift(date, -7), marks: { s2: 'present' } })
  change(data, 'enroll', { sectionId: 'aiml', name: 'Sample', roll: 'R001' })
  assert.deepEqual(data.students[0].past, ['regular'])
  assert.equal(data.students.length, 2)
  assert.equal(stats(data, 's1').absent, 1)
  // IDs are never reused, so an old login cannot open a new student's record.
  change(data, 'unenroll', { id: 's2' })
  enrol(data, 'R003')
  assert.equal(data.students.at(-1).id, 's3')
})

test('student details can be corrected without creating duplicates', () => {
  const data = fixture()
  change(data, 'student', { id: 's1', name: 'Correct name', roll: 'r009' })
  assert.equal(data.students[0].roll, 'R009')
  assert.throws(() => change(data, 'student', { id: 's1', name: 'Correct name', roll: 'R002' }), /in use/)
  assert.throws(() => change(data, 'student', { id: 's1', name: 'x', roll: 'R1' }, student), /Faculty/)
})

test('class list import is all or nothing and skips students already enrolled', () => {
  const data = fixture()
  const list = (...rolls) => ({ sectionId: 'regular', students: rolls.map(roll => ({ roll, name: 'Learner' })) })
  // The API discards the snapshot when a row fails.
  const attempt = p => mutate(structuredClone(data), 'import', p, faculty, now)
  assert.throws(() => attempt(list('R010', 'r010')), /Student 2: R010 is listed twice/)
  assert.throws(() => attempt(list('R010', '')), /Student 2/)
  assert.throws(() => attempt(list('R001')), /already enrolled/)
  assert.throws(() => attempt({ ...list('R001'), sectionId: 'aiml' }), /another section/)
  assert.throws(() => attempt(list(...Array(301).fill('R1'))), /300/)
  change(data, 'import', list('R001', 'R010', 'R011'))
  assert.deepEqual(data.students.map(s => s.id), ['s1', 's2', 's3', 's4'])
})

test('removing a period ends the series but keeps registers and frees the time', () => {
  const data = fixture()
  for (const s of data.students) s.enrolledAt = '2026-01-01'
  change(data, 'mark', { ...registration, date: shift(date, -7) })
  change(data, 'exception', { slotId: 'slot1', date: shift(date, 7), cancelled: true })
  change(data, 'unslot', { id: 'slot1' })
  assert.equal(schedule(data, 'regular', shift(date, -7)).length, 1)
  assert.equal(schedule(data, 'regular', date).length, 0)
  assert.equal(schedule(data, 'regular', shift(date, 7)).length, 0)
  assert.throws(() => change(data, 'slot', { ...slot, id: 'slot1' }), /removed/)
  change(data, 'slot', slot)
  assert.equal(data.timetable.at(-1).id, 'slot2')
  change(data, 'unslot', { id: 'slot2' })
  assert.equal(schedule(data, 'regular', shift(date, -14)).length, 1, 'only the original series')
})

test('demo logins never store passwords or contact details', () => {
  const data = seed(now)
  const contact = { channels: ['sms'], phone: '+12025550100', verifiedAt: '2026-01-01', consentAt: '2026-01-01' }
  const login = { studentId: 's10', role: 'guardian', name: 'Sample', username: 'sample', password: 'x'.repeat(14), contact }
  assert.throws(() => demoAction(data, 'account', { ...login, role: 'faculty' }), /student or guardian/)
  assert.throws(() => demoAction(data, 'account', { ...login, password: 'short' }), /14/)
  const view = demoAction(data, 'account', login)
  assert.equal(view.accounts.length, 1)
  assert.deepEqual(data.students[9].channels, ['sms'])
  assert.doesNotMatch(JSON.stringify(data), /2025550100|xxxxxxxxxxxxxx/)
  assert.equal(demoAction(data, 'unenroll', { id: 's10' }).accounts[0].disabled, true)
})

test('daily alerts wait for the alert time, update on a second absence and need a rate below the threshold', () => {
  const morning = Date.parse('2026-07-08T06:00Z')
  const data = fixture()
  mutate(data, 'slot', { ...slot, start: '09:00', end: '09:50' }, faculty, morning)
  mutate(data, 'mark', { slotId: 'slot2', date, marks: { s1: 'absent', s2: 'present' } }, faculty, morning)
  const [alert] = data.notices
  assert.equal(data.notices.length, 1)
  assert.equal(alert.absentOn, date)
  assert.equal(alert.notBefore, '2026-07-08T11:30:00.000Z')
  mutate(data, 'mark', { slotId: 'slot1', date, marks: { s1: 'absent', s2: 'present' } }, faculty, morning)
  assert.equal(data.notices.length, 1)
  assert.equal(alert.held, 2)
  change(data, 'policy', { ...data.policy, daily: false })
  data.notices = []
  change(data, 'mark', { slotId: 'slot1', date: shift(date, 0), marks: { s1: 'absent', s2: 'absent' }, reason: 'Check' })
  assert.equal(data.notices.length, 0)
  assert.throws(() => change(data, 'policy', { ...data.policy, alertTime: '25:00' }), /time/)
})

test('summaries never use WhatsApp', () => {
  const data = fixture()
  data.students[0].channels = ['whatsapp']
  data.students[1].channels = ['whatsapp', 'email']
  change(data, 'mark', { ...registration, marks: { s1: 'absent', s2: 'absent' } })
  assert.deepEqual(data.notices.map(n => n.channels), [['whatsapp', 'email'], ['whatsapp']])
  data.notices = []
  queue(data, 'weekly', 'regular', null, now)
  assert.deepEqual(data.notices.map(n => [n.status, n.channels]), [['queued', ['email']], ['portal', []]])
})

test('event days are left out of the rate, tallied separately and reversible', () => {
  const data = fixture()
  assert.throws(() => change(data, 'mark', { ...registration, marks: { s1: 'duty', s2: 'present' } }), /Record the event/)
  change(data, 'mark', { ...registration, marks: { s1: 'absent', s2: 'present' } })
  const event = { sectionId: 'regular', type: 'hackathon', title: 'Hackathon', from: date, to: date, studentIds: ['s1', 's2'] }
  assert.throws(() => change(data, 'event', { ...event, type: 'party' }), /type/)
  assert.throws(() => change(data, 'event', { ...event, to: shift(date, -1) }), /end date/)
  assert.throws(() => change(data, 'event', { ...event, studentIds: ['s9'] }), /Select/)
  assert.throws(() => change(data, 'event', event, student), /Faculty/)
  change(data, 'event', event)
  assert.deepEqual(data.sessions[0].marks, { s1: 'duty', s2: 'present' }, 'an attended class stays attended')
  assert.equal(stats(data, 's1').held, 0)
  assert.equal(dutyTally(data, 's1').total, 1)
  assert.equal(dutyTally(data, 's1').events[0].missed, 1)
  assert.deepEqual(project(data, student).events[0].studentIds, ['s1'])
  change(data, 'unevent', { id: 'event1' })
  assert.equal(data.sessions[0].marks.s1, 'absent')
  assert.equal(dutyTally(data, 's1').events.length, 0)
})

test('a register saved by someone else is not overwritten', () => {
  const data = fixture()
  change(data, 'mark', { ...registration, seen: null })
  assert.throws(() => change(data, 'mark', { ...registration, seen: null, reason: 'Late form' }), /Someone else/)
})

test('changing section keeps earlier attendance in both views', () => {
  const data = fixture()
  change(data, 'mark', registration)
  change(data, 'student', { id: 's1', name: 'Sample learner', roll: 'R001', sectionId: 'aiml' })
  assert.equal(stats(project(data, faculty, now, 'aiml'), 's1').absent, 1)
  assert.equal(stats(project(data, student), 's1').absent, 1)
  const old = project(data, faculty, now, 'regular')
  assert.ok(old.students.some(s => s.id === 's1'), 'needed to correct the old register')
  assert.deepEqual(project(data, faculty, now, 'aiml').sessions[0].marks, { s1: 'absent' }, 'no classmates of the old section')
  change(data, 'mark', { ...registration, marks: { s1: 'present', s2: 'late' }, reason: 'Typo' })
  assert.equal(stats(data, 's1').percent, 100)
})

test('import updates existing students only when asked', () => {
  const data = fixture()
  const row = { sectionId: 'regular', students: [{ roll: 'R001', name: 'New name', sectionId: 'aiml' }, { roll: 'R3', name: 'Third' }] }
  assert.throws(() => mutate(structuredClone(data), 'import', row, faculty, now), /another section/)
  change(data, 'import', { ...row, update: true })
  assert.equal(data.students[0].name, 'New name')
  assert.equal(data.students[0].sectionId, 'aiml')
  assert.match(data.audit[0].detail, /1 added · 1 updated/)
})

test('patterns: leaving mid-day, a sharp drop and an odd register are flagged, ordinary days are not', () => {
  const students = Array.from({ length: 30 }, (_, i) => ({ id: 's' + (i + 1), sectionId: 'regular' }))
  const sessions = []
  const add = (offset, k, mark) => sessions.push({ sectionId: 'regular', slotId: 'slot' + k, subject: 'Subject ' + k,
    date: shift(date, offset), start: (9 + k) + ':00', cancelled: false,
    marks: Object.fromEntries(students.map((s, i) => [s.id, mark(i)])) })
  for (let offset = -30; offset <= 0; offset++) {
    for (let k = 1; k <= 3; k++) add(offset, k, i => {
      if (i === 0 && offset === 0 && k > 1) return 'absent'
      if (i === 1 && offset > -4) return 'absent'
      if (i === 2 && offset === -1 && k > 1) return 'duty'
      // A student who is often away for whole days is not leaving mid-day.
      return i === 3 && offset % 3 === 0 ? 'absent' : 'present'
    })
  }
  const view = { students, sessions, reviewed: [] }
  let flags = detect(view, 'regular', date)
  assert.deepEqual(flags.map(f => f.id), ['drop_s2_' + shift(date, -2), 'left_s1_' + date])
  assert.ok(flags[1].chance < 0.1, 'unexpected for a student who is never absent')
  assert.deepEqual(flags[1].periods.map(p => p.absent), [false, true, true])
  view.reviewed = [flags[1].id]
  add(0, 4, i => i < 5 ? 'present' : 'absent')
  flags = detect(view, 'regular', date)
  assert.equal(flags[0].id, 'register_slot4_' + date)
  assert.ok(!flags.some(f => f.id === 'left_s1_' + date))
  const data = fixture()
  change(data, 'review', { id: 'left_s1_' + date })
  assert.equal(data.reviewed.length, 1)
  assert.throws(() => change(data, 'review', { id: 'anything' }), /Unknown/)
  assert.throws(() => change(data, 'review', { id: 'left_s1_' + date }, student), /Faculty/)
})
