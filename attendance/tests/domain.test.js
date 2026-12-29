import test from 'node:test'
import assert from 'node:assert/strict'
import { blank, mutate, project, queue, schedule, scheduleNotices, shift, stats, today } from '../server/domain.js'
import { seed, demoAction } from '../server/demo.js'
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
  assert.deepEqual(stats(data, 's2'), { held: 1, present: 1, absent: 0, excused: 0, late: 1, percent: 100 })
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
  await assert.rejects(sendMessage('email', {}, cfg), /disabled/)
  await assert.rejects(sendMessage('sms', {}, { APP_MODE: 'demo', DELIVERY_ENABLED: 'true' }), /disabled/)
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

test('phone adapters send a generic SMS or approved static WhatsApp template with no variable report data', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, req) => {
    calls.push({ url, fields: Object.fromEntries(req.body) })
    return new Response(JSON.stringify({ sid: 'test-receipt', status: 'queued' }))
  })
  const config = {
    APP_MODE: 'campus', MONGODB_URI: 'mongodb://mongo', DELIVERY_ENABLED: 'true',
    CAMPUS_ORIGIN: 'https://campus.example.invalid', TWILIO_ACCOUNT_SID: 'AC' + '0'.repeat(32),
    TWILIO_AUTH_TOKEN: 'fake', TWILIO_SMS_FROM: '+12025550111', TWILIO_WHATSAPP_FROM: '+12025550112',
    TWILIO_WHATSAPP_CONTENT_SID: 'approved-test-template'
  }
  const contact = verifiedContact({ channels: ['sms', 'whatsapp'], phone: '+12025550100',
    verifiedAt: '2020-01-01', consentAt: '2020-01-01' })
  assert.equal(await sendMessage('sms', contact, config), 'test-receipt')
  assert.equal(await sendMessage('whatsapp', contact, config), 'test-receipt')
  assert.equal(calls.length, 2)
  assert.equal(calls[0].fields.Body, invitation(config.CAMPUS_ORIGIN).text)
  assert.equal(calls[0].fields.To, contact.phone)
  assert.equal(calls[1].fields.ContentSid, config.TWILIO_WHATSAPP_CONTENT_SID)
  assert.equal(calls[1].fields.Body, undefined)
  assert.equal(calls[1].fields.ContentVariables, undefined)
  assert.equal(calls[1].fields.To, 'whatsapp:' + contact.phone)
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
