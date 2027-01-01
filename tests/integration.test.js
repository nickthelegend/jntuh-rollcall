import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { database, close } from '../server/store.js'
import { provision } from '../server/provision.js'
import { commit, edit, load } from '../server/register.js'
import { InputError, today } from '../server/domain.js'
import { runWorker } from '../server/worker.js'
import handler from '../api/index.js'

const mongo = process.env.TEST_MONGODB_URI
const origin = 'https://campus.example.invalid'
const password = randomUUID()

async function start(t, mode) {
  const ownDatabase = 'rollcall_test_' + randomUUID().replaceAll('-', '')
  process.env.MONGODB_URI = mongo
  process.env.MONGODB_DB = ownDatabase
  process.env.APP_MODE = mode
  process.env.CAMPUS_ORIGIN = origin
  const db = await database()
  const server = createServer(handler)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    server.close()
    if (db.databaseName === ownDatabase) await db.dropDatabase()
    await close()
  })
  const endpoint = 'http://127.0.0.1:' + server.address().port + '/api/index?action='
  async function api(action = 'open', payload = {}, session = {}, requestOrigin = origin) {
    const response = await fetch(endpoint + action, {
      method: action === 'open' ? 'GET' : 'POST',
      headers: { origin: requestOrigin, 'content-type': 'application/json', cookie: session.cookie || '' },
      body: action === 'open' ? undefined : JSON.stringify({ payload, version: session.version })
    })
    const cookie = response.headers.get('set-cookie')?.split(';')[0] || session.cookie
    const data = await response.json()
    return { ...data, cookie, httpStatus: response.status }
  }
  return { db, api }
}

test('Mongo demo isolates independent browsers and persists through role changes', { skip: !mongo }, async t => {
  const { api } = await start(t, 'demo')
  const a = await api()
  const b = await api()
  assert.notEqual(a.cookie, b.cookie)
  const switched = await api('switch', { role: 'guardian' }, a)
  assert.equal(switched.user.role, 'guardian')
  const id = switched.notices[0].id
  const ack = await api('ack', { id }, switched)
  assert.equal(ack.notices[0].status, 'acknowledged')
  assert.equal((await api('open', {}, b)).notices.find(n => n.id === id).status, 'simulated')
  assert.equal((await api('open', {}, a)).notices[0].status, 'acknowledged')
  assert.equal((await api('switch', { role: 'faculty' }, a)).httpStatus, 409)
})

const verifiedAt = '2026-01-01T00:00:00Z'
const fixture = {
  students: [{ sectionId: 'regular', roll: 'SAMPLE-1', name: 'Example student', enrolledAt: '2025-06-01' }],
  accounts: [
    { name: 'Example lecturer', role: 'faculty', username: 'faculty', password },
    { name: 'Example student', role: 'student', roll: 'SAMPLE-1', username: 'student', password },
    { name: 'Example guardian', role: 'guardian', roll: 'SAMPLE-1', username: 'parent', password,
      contact: { channels: ['email', 'sms'], email: 'guardian@example.invalid', phone: '+12025550100',
        consentAt: verifiedAt, verifiedAt } }
  ]
}
const date = today()
const slot = { sectionId: 'regular', day: new Date(date).getUTCDay() || 7, start: '00:00', end: '00:01',
  subject: 'Example', room: '1', teacher: 'Faculty' }
const marks = { slotId: 'slot1', date, marks: { s1: 'absent' } }

test('private campus HTTP workflow, authorisation, race protection, worker, follow-up and revocation', { skip: !mongo }, async t => {
  const { db, api } = await start(t, 'campus')
  await provision(db, fixture)
  const anon = await api()
  assert.equal(anon.user, null)
  assert.equal(anon.students, undefined)
  assert.equal((await api('mark', marks, anon)).httpStatus, 401)
  assert.equal((await api('login', { username: 'faculty', password }, {}, 'https://other.invalid')).httpStatus, 403)
  assert.equal((await api('login', { username: 'faculty', password: 'wrong' })).httpStatus, 401)
  const faculty = await api('login', { username: 'faculty', password })
  assert.equal(faculty.students.length, 1)
  assert.equal(faculty.students[0].enrolledAt, '2025-06-01')
  assert.equal(faculty.students[0].email, undefined)
  assert.doesNotMatch(JSON.stringify(faculty), /guardian@example|12025550100|salt|hash|verifiedAt|consentAt/)
  assert.equal((await api('switch', { role: 'guardian' }, faculty)).httpStatus, 404)
  const concurrent = await Promise.all([api('slot', slot, faculty), api('slot', slot, faculty)])
  assert.deepEqual(concurrent.map(r => r.httpStatus).sort(), [200, 409])
  const ready = await api('policy', { ...faculty.policy, alertTime: '00:00' }, concurrent.find(r => r.httpStatus === 200))
  const registered = await api('mark', marks, ready)
  assert.equal(registered.notices[0].status, 'queued')
  const id = registered.notices[0].id
  const student = await api('login', { username: 'student', password })
  assert.equal(student.notices.length, 0)
  assert.equal((await api('ack', { id }, student)).httpStatus, 403)
  assert.equal((await api('switch', { role: 'faculty' }, student)).httpStatus, 403)
  assert.equal((await api('mark', marks, student)).httpStatus, 403)
  const deliveries = []
  const sender = async (channel, contact) => {
    assert.equal(contact.phone, fixture.accounts[2].contact.phone)
    deliveries.push(channel)
    if (channel === 'sms' && deliveries.filter(d => d === channel).length === 1) throw new InputError('rejected')
    return 'provider-test-receipt'
  }
  const now = Date.now()
  await runWorker(db, { sender, now })
  assert.deepEqual(deliveries, [])
  await Promise.all([1, 2].map(() => runWorker(db, { sender, enabled: true, now })))
  assert.deepEqual(deliveries.sort(), ['email', 'sms'])
  await runWorker(db, { sender, enabled: true, now: now + 31 * 60_000 })
  assert.deepEqual(deliveries.sort(), ['email', 'sms', 'sms'])
  const parent = await api('login', { username: 'parent', password })
  assert.equal(parent.notices[0].status, 'sent')
  assert.equal(parent.version, registered.version, 'delivery jobs should not invalidate in-progress register forms')
  assert.doesNotMatch(JSON.stringify(parent), /provider-test-receipt/)
  const ack = await api('ack', { id }, parent)
  assert.equal(ack.notices[0].status, 'acknowledged')
  assert.ok((await api('open', {}, faculty)).notices[0].acknowledgedAt)
  assert.equal((await api('logout', {}, faculty)).user, null)
  assert.equal((await api('open', {}, faculty)).user, null)
  await provision(db, { accounts: [{ ...fixture.accounts[2], disabled: true, password: undefined }] })
  assert.equal((await api('open', {}, parent)).user, null)
})

test('worker suppresses a pending low-attendance alert after correction', { skip: !mongo }, async t => {
  const { db, api } = await start(t, 'campus')
  await provision(db, fixture)
  const faculty = await api('login', { username: 'faculty', password })
  const ready = await api('policy', { ...faculty.policy, alertTime: '00:00' }, faculty)
  const posted = await api('mark', marks, await api('slot', slot, ready))
  const corrected = await api('mark', { ...marks, marks: { s1: 'present' }, reason: 'Corrected' }, posted)
  assert.equal(corrected.sessions[0].marks.s1, 'present')
  let sends = 0
  await runWorker(db, { enabled: true, sender: async () => { sends++; return 'receipt' } })
  assert.equal(sends, 0)
  const latest = await api('open', {}, faculty)
  assert.equal(latest.notices[0].status, 'followed-up')
})

test('faculty manage linked logins without seeing contacts, and removal closes access', { skip: !mongo }, async t => {
  const { db, api } = await start(t, 'campus')
  await provision(db, fixture)
  let faculty = await api('login', { username: 'faculty', password })
  const act = async (action, payload) => {
    const result = await api(action, payload, faculty)
    if (result.httpStatus === 200) faculty = result
    return result
  }
  assert.deepEqual(faculty.accounts.map(a => a.username).sort(), ['parent', 'student'])
  const stale = { ...faculty }
  await act('enroll', { sectionId: 'regular', roll: 'SAMPLE-2', name: 'Second student' })
  const contact = { channels: ['email'], email: 'second@example.invalid', verifiedAt, consentAt: verifiedAt }
  const login = { studentId: 's2', role: 'guardian', name: 'Second guardian', username: 'parent2', password, contact }
  assert.equal((await api('account', login, stale)).httpStatus, 409)
  assert.equal((await act('account', { ...login, role: 'faculty' })).httpStatus, 400)
  assert.equal((await act('account', { ...login, username: 'faculty' })).httpStatus, 400)
  assert.equal((await act('account', { ...login, username: 'parent' })).httpStatus, 400)
  assert.equal((await act('account', { ...login, password: undefined })).httpStatus, 400)
  const created = await act('account', login)
  assert.equal(created.httpStatus, 200)
  assert.deepEqual(created.students[1].channels, ['email'])
  assert.equal(created.audit[0].username, 'faculty')
  assert.doesNotMatch(JSON.stringify(created), /second@example|salt|hash|verifiedAt|consentAt/)
  const parent = await api('login', { username: 'parent2', password })
  assert.equal(parent.accounts, undefined)
  assert.equal((await api('account', login, parent)).httpStatus, 403)
  // A password reset signs out the old session and keeps the verified contact.
  const next = randomUUID()
  assert.equal((await act('account', { ...login, contact: undefined, password: next })).httpStatus, 200)
  assert.equal((await api('open', {}, parent)).user, null)
  assert.equal((await db.collection('accounts').findOne({ _id: 'parent2' })).contact.email, contact.email)
  const again = await api('login', { username: 'parent2', password: next })
  assert.equal(again.httpStatus, 200)
  const pupil = await api('login', { username: 'student', password })
  await act('student', { id: 's1', roll: 'SAMPLE-1', name: 'Renamed student' })
  assert.equal((await api('open', {}, pupil)).user.name, 'Renamed student')
  assert.equal((await act('unenroll', { id: 's2' })).httpStatus, 200)
  assert.equal((await api('open', {}, again)).user, null)
  assert.equal((await api('login', { username: 'parent2', password: next })).httpStatus, 401)
  assert.deepEqual((await db.collection('accounts').findOne({ _id: 'parent2' })).contact, { channels: [] })
})

test('WhatsApp receipts record delivery, reading and failure', { skip: !mongo }, async t => {
  const { db, api } = await start(t, 'campus')
  const input = structuredClone(fixture)
  input.accounts[2].contact.channels = ['whatsapp']
  await provision(db, input)
  let faculty = await api('login', { username: 'faculty', password })
  faculty = await api('policy', { ...faculty.policy, alertTime: '00:00' }, faculty)
  faculty = await api('mark', marks, await api('slot', slot, faculty))
  const sent = []
  const states = ['queued', 'delivered', 'read']
  const now = Date.now()
  const run = minutes => runWorker(db, { enabled: true, now: now + minutes * 60_000,
    sender: async (channel, contact, notice) => { sent.push([channel, notice]); return 'SM1' },
    checker: async receipt => ({ status: states.shift(), at: new Date(now).toISOString(), receipt }) })
  await run(0)
  assert.deepEqual(sent, [['whatsapp', { kind: 'threshold', name: 'Example student' }]])
  await run(5)
  assert.equal(states.length, 2, 'not asked again too soon')
  await run(31)
  const delivery = async () => (await api('open', {}, faculty)).notices[0].deliveries[0]
  assert.ok((await delivery()).deliveredAt)
  assert.equal((await delivery()).readAt, undefined)
  await run(62)
  assert.ok((await delivery()).readAt)
  assert.equal((await delivery()).receipt, undefined)
  await run(200)
  assert.equal(sent.length, 1)
})

test('many lecturers can save registers at the same moment, and each register is saved once', { skip: !mongo }, async t => {
  const { db, api } = await start(t, 'campus')
  await provision(db, fixture)
  let faculty = await api('login', { username: 'faculty', password })
  const minute = n => '00:' + String(n).padStart(2, '0')
  for (let i = 0; i < 12; i++) {
    faculty = await api('slot', { ...slot, start: minute(i), end: minute(i + 1), subject: 'Subject ' + i }, faculty)
    assert.equal(faculty.httpStatus, 200)
  }
  const save = i => api('mark', { ...marks, slotId: 'slot' + (i + 1), seen: null }, faculty)
  const results = await Promise.all([...Array.from({ length: 12 }, (_, i) => save(i)), save(0), save(1)])
  assert.deepEqual(results.map(r => r.httpStatus).sort(), [...Array(12).fill(200), 409, 409])
  const after = await api('open', {}, faculty)
  assert.equal(after.sessions.length, 12)
  assert.equal(after.audit.filter(a => a.action === 'mark').length, 12)
})

test('an interrupted save is completed later and an old write never replaces a newer one', { skip: !mongo }, async t => {
  const { db } = await start(t, 'campus')
  await provision(db, fixture)
  const row = { id: 'slot1_x', sectionId: 'regular', date, slotId: 'slot1', marks: { s1: 'absent' } }
  const pick = () => ({ sections: ['regular'] })
  await edit(db, pick, data => { data.sessions.push(row); return {} })
  const core = await db.collection('registers').findOne({ _id: 'active' })
  const stored = await db.collection('classes').findOne({ _id: row.id })
  // The process stopped after the commit, before writing the register itself.
  const rev = core.rev + 1
  await db.collection('registers').updateOne({ _id: 'active' }, { $set: { rev, pending: [
    { to: 'classes', doc: { ...stored, marks: { s1: 'present' }, rev } }] } })
  const loaded = await load(db, pick)
  assert.equal(loaded.data.sessions[0].marks.s1, 'present')
  assert.equal((await db.collection('registers').findOne({ _id: 'active' })).pending, undefined)
  // Two saves from the same starting point: only the first can win.
  const rival = await load(db, pick)
  loaded.data.sessions[0].marks.s1 = 'late'
  rival.data.sessions[0].marks.s1 = 'excused'
  assert.equal(await commit(db, loaded), true)
  assert.equal(await commit(db, rival), false)
  // A delayed repeat of the interrupted write arrives after a newer save.
  await db.collection('registers').updateOne({ _id: 'active' }, { $set: { pending: [
    { to: 'classes', doc: { ...stored, marks: { s1: 'absent' }, rev } }] } })
  assert.equal((await load(db, pick)).data.sessions[0].marks.s1, 'late')
})

test('CSV rows with guardians wait for a login before any reminder, and sections stay separate', { skip: !mongo }, async t => {
  const { db, api } = await start(t, 'campus')
  await provision(db, fixture)
  let faculty = await api('login', { username: 'faculty', password })
  const act = async (action, payload) => {
    const result = await api(action, payload, faculty)
    if (result.httpStatus === 200) faculty = result
    return result
  }
  const guardian = { name: 'Parent two', channels: ['whatsapp'], phone: '+919876543210', verifiedAt, consentAt: verifiedAt }
  const row = { roll: 'S/2', name: 'Second', sectionId: 'regular', guardian }
  const bad = await act('import', { sectionId: 'regular', students: [{ ...row, guardian: { ...guardian, phone: '98' } }] })
  assert.match(bad.error, /S\/2: .*phone/)
  assert.equal((await api('open', {}, faculty)).students.length, 1, 'nothing is saved when a contact is wrong')
  assert.equal((await act('import', { sectionId: 'regular', students: [row, { roll: 'S3', name: 'Third', sectionId: 'aiml' }] })).httpStatus, 200)
  assert.equal(faculty.students.length, 2, 'only the section on screen')
  assert.deepEqual(faculty.students[1].channels, [])
  assert.doesNotMatch(JSON.stringify(faculty), /9876543210/)
  const pending = faculty.accounts.find(a => a.username === 'parent.s-2')
  assert.equal(pending.ready, false)
  assert.equal((await api('login', { username: 'parent.s-2', password: 'undefined' })).httpStatus, 401)
  const entries = [{ studentId: 's2', password }]
  assert.equal((await act('logins', { role: 'faculty', entries })).httpStatus, 400)
  assert.equal((await act('logins', { role: 'guardian', entries: [{ studentId: 's3', password }] })).httpStatus, 400)
  assert.equal((await act('logins', { role: 'guardian', entries })).httpStatus, 200)
  assert.deepEqual(faculty.students[1].channels, ['whatsapp'])
  assert.equal((await act('logins', { role: 'guardian', entries })).httpStatus, 409, 'an existing password is never replaced')
  const parent = await api('login', { username: 'parent.s-2', password })
  assert.equal(parent.students[0].name, 'Second')
  assert.equal((await api('logins', { role: 'guardian', entries }, parent)).httpStatus, 403)
  assert.equal((await api('event', { sectionId: 'regular' }, parent)).httpStatus, 403)
})
