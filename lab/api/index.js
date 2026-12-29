import { seed } from '../server/demo.js'
import { check, InputError, mutate, runRequest, view } from '../server/domain.js'
import { connect, rateLimit, readCampus, saveCampus } from '../server/database.js'
import { authenticate, digest, examReady, publicUser, token, verifyCampus } from '../server/security.js'
import { judge } from '../runner/judge.js'

const reading = action => ['state','login','logout'].includes(action)
const running = action => ['run','submit'].includes(action)
function getToken(req, name) {
  const cookie = (req.headers.cookie || '').split(';').map(v => v.trim()).find(v => v.startsWith(name + '='))
  const value = cookie?.slice(name.length + 1)
  return value && /^[a-f0-9]{64}$/.test(value) ? value : null
}
function setToken(res, name, value, age, secure = true) {
  res.setHeader('Set-Cookie', name + '=' + value + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + age +
    (secure ? '; Secure' : ''))
}

async function demo(req, res, action, data, env) {
  if (!env.MONGODB_URI) {
    check(action === 'state', 'Use browser storage for the sample.', 409)
    return {local:true}
  }
  const {db} = await connect(env)
  const sample = db.collection('demo')
  const cookie = getToken(req, 'lab_sample')
  let record = cookie && await sample.findOne({_id:digest(cookie), expiresAt:{$gt:new Date()}})
  if (!record) {
    const id = token()
    record = {_id:digest(id), owner:'student', store:seed(), version:1, expiresAt:new Date(Date.now()+7*86400000)}
    await sample.insertOne(record)
    setToken(res, 'lab_sample', id, 7*86400, !!env.VERCEL || req.headers.origin?.startsWith('https://'))
  }
  const {store} = record
  if (action === 'login') {
    check(store.users.some(u => u.id === data.id), 'Unknown demo account.', 401)
    record.owner = data.id
  }
  if (action === 'logout') record.owner = null
  const ctx = { mode:'demo', me:store.users.find(u => u.id === record.owner) || null, now:Date.now(), examReady:true }
  const changes = !reading(action) && mutate(store, ctx, action, data, data.outputs)
  if (action !== 'state') {
    check(Buffer.byteLength(JSON.stringify(store)) < 4000000, 'The sample is full. Use a fresh browser profile.', 409)
    const saved = await sample.updateOne({ _id:record._id, version:record.version },
      {$set:{owner:record.owner,store}, $inc:{version:1}})
    check(saved.matchedCount, 'Demo changed in another tab. Refresh and retry.', 409)
  }
  return {...view(store,ctx), result:changes.result}
}

async function campus(req, res, action, data, env) {
  verifyCampus(env)
  check(req.headers.origin === env.LAB_ORIGIN, 'Use the university HTTPS site.', 403)
  const { db } = await connect(env)
  const sessions = db.collection('sessions')
  const users = db.collection('users')
  const name = '__Host-lab'
  const current = getToken(req, name)
  let me = null
  if (action === 'login') {
    check(typeof data.id === 'string' && /^[a-zA-Z0-9_-]{1,60}$/.test(data.id), 'Invalid ID or password.', 401)
    await rateLimit(db, 'login-' + digest(data.id), 8, 300000)
    me = await authenticate(await users.findOne({_id:data.id}), data.password)
    const id = token()
    await sessions.insertOne({_id:digest(id), userId:me.id, expiresAt:new Date(Date.now()+8*3600000)})
    if (current) await sessions.deleteOne({_id:digest(current)})
    setToken(res, name, id, 8*3600)
  } else if (action === 'logout') {
    if (current) await sessions.deleteOne({_id:digest(current)})
    setToken(res, name, '', 0)
  } else if (current) {
    const session = await sessions.findOne({_id:digest(current), expiresAt:{$gt:new Date()}})
    const account = session && await users.findOne({_id:session.userId, disabled:{$ne:true}})
    if (account) me = publicUser(account)
  }
  const ctx = {mode:'campus', me, now:Date.now(), examReady:examReady(req,env)}
  if (!me) {
    check(reading(action), 'Sign in to continue.', 401)
    return view(null, ctx)
  }
  const { store, versions } = await readCampus(db, me)
  let result
  if (!reading(action)) {
    let outputs
    if (running(action)) {
      const request = runRequest(store, ctx, data)
      await rateLimit(db, 'judge-' + me.id, 15, 60000)
      outputs = await judge(request, env)
    }
    // Admit the request using server receipt time. A private runner queue may
    // finish after the deadline, but no subsequent request can change the code.
    const changes = mutate(store, ctx, action, data, outputs)
    await saveCampus(db, me, changes, versions)
    result = changes.result
  }
  return {...view(store, {...ctx,now:Date.now()}), result}
}

async function readBody(req) {
  let body = req.body
  if (body === undefined) {
    const chunks = []
    let length = 0
    for await (const chunk of req) {
      length += chunk.length
      check(length <= 512000, 'Payload too large.', 413)
      chunks.push(chunk)
    }
    body = Buffer.concat(chunks).toString('utf8')
  }
  if (typeof body === 'string') {
    try { body = JSON.parse(body) } catch { throw new InputError('Invalid JSON.') }
  }
  check(body && typeof body === 'object' && !Array.isArray(body), 'Expected an object.')
  check(Buffer.byteLength(JSON.stringify(body)) <= 512000, 'Payload too large.', 413)
  return body
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  try {
    const mode = process.env.LAB_MODE || 'demo'
    check(mode === 'demo' || mode === 'campus', 'Invalid lab mode.', 503)
    check(req.method === 'POST', 'Use POST.', 405)
    check(req.headers['content-type']?.split(';')[0] === 'application/json', 'Use JSON.', 415)
    const action = new URL(req.url, 'http://localhost').searchParams.get('action')
    check(action && /^[a-z]{3,12}$/.test(action), 'Unknown action.')
    const payload = await readBody(req)
    const response = await (mode === 'demo' ? demo : campus)(req, res, action, payload, process.env)
    res.statusCode = 200
    res.end(JSON.stringify(response))
  } catch (error) {
    const known = error instanceof InputError
    res.statusCode = known ? error.status : 503
    res.end(JSON.stringify({ error:known ? error.message : 'Lab service unavailable. Check your university server configuration.' }))
  }
}
