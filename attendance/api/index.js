import { check, InputError, mutate, project } from '../server/domain.js'
import { seed, demoAction } from '../server/demo.js'
import { database, digest, environment, identity, login, save, token } from '../server/store.js'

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
    if (current) return project(current.data, current.data.user)
    const secret = token()
    const data = seed()
    await collection.insertOne({ _id: digest(secret), expiresAt, data })
    session.set(secret)
    return project(data, data.user)
  }
  checkVersion(current, input)
  const data = structuredClone(current.data)
  const view = demoAction(data, action, input.payload)
  await save(collection, current, data, { expiresAt: current.expiresAt })
  return view
}

async function campus(db, session, action, input) {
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
  const collection = db.collection('registers')
  const current = await collection.findOne({ _id: 'active' })
  check(current?.data?.mode === 'campus', 'The campus register has not been configured.', 503)
  if (action === 'open' || action === 'login') return project(current.data, user)
  checkVersion(current, input)
  const data = structuredClone(current.data)
  mutate(data, action, input.payload, user)
  await save(collection, current, data)
  return project(data, user)
}

async function dispatch(req, res) {
  const mode = environment()
  const action = new URL(req.url, 'http://localhost').searchParams.get('action') || 'open'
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
  return mode === 'campus' ? campus(db, session, action, input) : demo(db, session, action, input)
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  try {
    const result = await dispatch(req, res)
    res.statusCode = 200
    res.end(JSON.stringify(result))
  } catch (error) {
    const expected = error instanceof InputError
    res.statusCode = expected ? error.status : 503
    if (!expected) console.error('Attendance backend failure', error.name)
    res.end(JSON.stringify({ error: expected ? error.message : 'Attendance is unavailable. Please retry.' }))
  }
}
