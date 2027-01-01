import { gzip } from 'node:zlib'
import { promisify } from 'node:util'
import { check, InputError, isEnrolled, mutate, project, ROUTINE } from '../server/domain.js'
import { seed, demoAction, demoView } from '../server/demo.js'
import { accountUpdates, firstLogins, guardianContacts, hashLogins, logAccounts } from '../server/provision.js'
import { edit, load, needs } from '../server/register.js'
import { database, digest, environment, identity, linkedAccounts, login, save, token } from '../server/store.js'

const LIMIT = 64 * 1024
async function readBody(req) {
  check(/^application\/json(?:;|$)/i.test(req.headers['content-type'] || ''), 'Send JSON.', 415)
  let value = req.body
  if (value === undefined) {
    const chunks = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      check(size <= LIMIT, 'Request too large.', 413)
      chunks.push(chunk)
    }
    value = Buffer.concat(chunks)
  }
  if (Buffer.isBuffer(value) || typeof value === 'string') {
    check(value.length <= LIMIT, 'Request too large.', 413)
    try { value = JSON.parse(String(value)) } catch { throw new InputError('Invalid JSON.') }
  }
  check(value && typeof value === 'object' && value.payload && typeof value.payload === 'object' &&
    !Array.isArray(value.payload), 'Invalid request.')
  check(JSON.stringify(value).length <= LIMIT, 'Request too large.', 413)
  return value
}

function cookies(req, res, mode) {
  const name = mode === 'campus' ? '__Host-rollcall' : 'sample-rollcall'
  const secret = (req.headers.cookie || '').split(/;\s*/).find(s => s.startsWith(name + '='))?.slice(name.length + 1)
  return {
    secret: /^[a-f0-9]{64}$/.test(secret || '') ? secret : null,
    set(value) {
      const secure = mode === 'campus' || process.env.VERCEL
      const age = !value ? 0 : mode === 'campus' ? 28800 : 24 * 3600
      res.setHeader('Set-Cookie', name + '=' + value + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + age +
        (secure ? '; Secure' : ''))
    }
  }
}

function checkVersion(doc, input) {
  check(doc && input.version === doc.data.version,
    'This register changed. Refresh before saving.', 409)
}

async function demo(db, session, action, input) {
  const collection = db.collection('demos')
  const current = session.secret && await collection.findOne({
    _id: digest(session.secret), expiresAt: { $gt: new Date() }
  })
  const expiresAt = new Date(Date.now() + 86_400_000)
  if (action === 'open') {
    if (current) return demoView(current.data)
    const secret = token()
    const data = seed()
    await collection.insertOne({ _id: digest(secret), expiresAt, data })
    session.set(secret)
    return demoView(data)
  }
  checkVersion(current, input)
  const data = structuredClone(current.data)
  const view = demoAction(data, action, input.payload)
  await save(collection, current, data, { expiresAt: current.expiresAt })
  return view
}

async function campusView(db, user, viewed) {
  const faculty = user.role === 'faculty'
  let only
  const loaded = await load(db, data => {
    only = !faculty ? data.students.find(s => s.id === user.studentId)?.sectionId
      : data.sections.some(s => s.id === viewed) ? viewed : data.sections[0].id
    return { sections: only ? [only] : [], audit: faculty ? 250 : 0 }
  })
  check(loaded, 'The campus register has not been configured.', 503)
  if (!faculty) return project(loaded.data, user)
  const view = project(loaded.data, user, Date.now(), only)
  return { ...view, accounts: await linkedAccounts(db, view.students.map(s => s.id)) }
}

// Staff logins grant department-wide access, so they stay with the campus
// operator's import. Faculty can manage only the two logins linked to a student.
async function accountAction(db, data, action, p, user, hashed) {
  if (action === 'logins') {
    const accounts = await firstLogins(db, data, p.role, hashed)
    logAccounts(data, user, accounts.length + ' ' + p.role + ' logins created')
    return accounts
  }
  check(['student', 'guardian'].includes(p.role), 'Choose a student or guardian login.')
  const student = data.students.find(s => s.id === p.studentId && isEnrolled(s))
  check(student, 'Unknown student.', 404)
  const { role, username, password, contact } = p
  const disabled = p.disabled === true
  const name = role === 'student' ? student.name : p.name
  const accounts = await accountUpdates(db, data,
    [{ role, name, username, password, contact, disabled, roll: student.roll }])
  logAccounts(data, user, [student.roll, role, username, disabled ? 'access closed' : 'access open'].join(' · '))
  return accounts
}

// Account changes that follow from a change to the register itself.
async function followingAccounts(db, data, action, p, enrolled) {
  const linked = filter => db.collection('accounts').find(filter).toArray()
  if (action === 'unenroll') {
    // Closes both logins, ends their sessions and forgets the guardian's contact.
    return (await linked({ studentId: p.id })).map(a => ({ ...a, disabled: true, revision: token(),
      ...(a.role === 'guardian' && { contact: { channels: [] } }) }))
  }
  const rename = async ids => (await linked({ role: 'student', studentId: { $in: ids } }))
    .map(a => ({ ...a, name: data.students.find(s => s.id === a.studentId).name }))
  if (action === 'student') return rename([p.id])
  if (action !== 'import') return []
  const rows = p.students.map(({ roll, guardian }) =>
    ({ guardian, student: data.students.find(s => s.roll === roll.trim().toUpperCase()) }))
    .filter(row => p.update || !enrolled.has(row.student.id))
  return [...await rename(rows.map(row => row.student.id)),
    ...await guardianContacts(db, data, rows.filter(row => row.guardian))]
}

// One change at a time in this process. The worker is separate, and register.js
// detects its saves and tries again.
let last = Promise.resolve()
function exclusive(task) {
  const run = last.then(task)
  last = run.catch(() => {})
  return run
}

async function campus(db, session, action, input, viewed) {
  const anon = { mode: 'campus', user: null }
  const sessions = db.collection('sessions')
  if (action === 'logout') {
    if (session.secret) await sessions.deleteOne({ _id: digest(session.secret) })
    session.set('')
    return anon
  }
  let secret = session.secret
  if (action === 'login') {
    secret = await login(db, input.payload)
    if (session.secret) await sessions.deleteOne({ _id: digest(session.secret) })
    session.set(secret)
  }
  const user = await identity(db, secret)
  if (!user && action === 'open') return anon
  check(user, 'Sign in again to continue.', 401)
  if (action === 'open' || action === 'login') return campusView(db, user, viewed)
  const p = input.payload
  const accountsOnly = ['account', 'logins'].includes(action)
  check(!accountsOnly || user.role === 'faculty', 'Faculty access is required.', 403)
  const hashed = action === 'logins' ? await hashLogins(p.entries) : null
  await exclusive(() => edit(db, data => needs(data, action, p, viewed), async data => {
    // A register names the saved version it replaces. Other routine actions add to
    // the record and cannot overwrite anyone, so only setup changes need this check.
    if (!ROUTINE.includes(action) || (action === 'mark' && p.seen === undefined)) {
      check(input.version === (data.setup ?? 0), 'The class setup changed. Refresh before saving.', 409)
    }
    if (accountsOnly) return { accounts: await accountAction(db, data, action, p, user, hashed) }
    const enrolled = new Set(data.students.filter(isEnrolled).map(s => s.id))
    mutate(data, action, p, user)
    return { accounts: await followingAccounts(db, data, action, p, enrolled) }
  }))
  return campusView(db, user, viewed)
}

async function dispatch(req, res) {
  const mode = environment()
  const query = new URL(req.url, 'http://localhost').searchParams
  const action = query.get('action') || 'open'
  check(req.method === (action === 'open' ? 'GET' : 'POST'), 'Method not allowed.', 405)
  if (req.method === 'POST') {
    check(!req.headers['sec-fetch-site'] || req.headers['sec-fetch-site'] === 'same-origin',
      'Send requests from the attendance app.', 403)
    if (mode === 'campus') {
      check(req.headers.origin === process.env.CAMPUS_ORIGIN, 'Incorrect campus origin.', 403)
    }
  }
  if (mode === 'demo' && !process.env.MONGODB_URI) {
    check(action === 'open', 'This demo uses browser storage.', 405)
    return { mode: 'demo-local' }
  }
  const input = req.method === 'POST' ? await readBody(req) : null
  const session = cookies(req, res, mode)
  const db = await database()
  return mode === 'campus' ? campus(db, session, action, input, input?.view ?? query.get('section')) : demo(db, session, action, input)
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  try {
    const result = await dispatch(req, res)
    let body = JSON.stringify(result)
    // A section's semester is repetitive text and shrinks to a small fraction.
    if (body.length > 4096 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
      body = await promisify(gzip)(body, { level: 4 })
      res.setHeader('Content-Encoding', 'gzip')
    }
    res.setHeader('Vary', 'Accept-Encoding')
    res.statusCode = 200
    res.end(body)
  } catch (error) {
    const expected = error instanceof InputError
    res.statusCode = expected ? error.status : 503
    if (!expected) console.error('Attendance backend failure', error.name)
    res.end(JSON.stringify({ error: expected ? error.message : 'Attendance is unavailable. Please retry.' }))
  }
}
