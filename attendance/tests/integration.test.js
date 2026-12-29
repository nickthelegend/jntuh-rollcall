import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { database, close } from '../server/store.js'
import { provision } from '../server/provision.js'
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
  const registered = await api('mark', marks, concurrent.find(r => r.httpStatus === 200))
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
  const posted = await api('mark', marks, await api('slot', slot, faculty))
  const corrected = await api('mark', { ...marks, marks: { s1: 'present' }, reason: 'Corrected' }, posted)
  assert.equal(corrected.sessions[0].marks.s1, 'present')
  let sends = 0
  await runWorker(db, { enabled: true, sender: async () => { sends++; return 'receipt' } })
  assert.equal(sends, 0)
  const latest = await api('open', {}, faculty)
  assert.equal(latest.notices[0].status, 'followed-up')
})
