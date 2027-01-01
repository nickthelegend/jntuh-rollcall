import { MongoClient, BSON } from 'mongodb'
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { isIPv4 } from 'node:net'
import { check } from './domain.js'

const derive = promisify(scrypt)
export const digest = value => createHash('sha256').update(value).digest('hex')
export const token = () => randomBytes(32).toString('hex')
let connection

// Pilot campus hosts use one local mongod, with no SRV lookup, proxies or
// replica discovery. Network egress policy remains the final boundary.
function privateMongo(uri) {
  try {
    const db = new URL(uri)
    const host = db.hostname.toLowerCase()
    const options = [...db.searchParams.keys()].map(key => key.toLowerCase())
    if (db.protocol !== 'mongodb:' || db.hash || options.some(key =>
      !['authsource', 'tls', 'tlscafile', 'tlscertificatekeyfile', 'authmechanism'].includes(key))) return false
    if (['localhost', 'mongo', '127.0.0.1', '[::1]'].includes(host)) return true
    if (!isIPv4(host)) return false
    const [a, b] = host.split('.').map(Number)
    return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
  } catch {
    return false
  }
}

export function environment(config = process.env) {
  const mode = config.APP_MODE || 'demo'
  check(['demo', 'campus'].includes(mode), 'Unknown service mode.', 503)
  if (mode === 'campus') {
    check(!config.VERCEL && privateMongo(config.MONGODB_URI) && /^https:\/\/[^/\s?#@]+$/.test(config.CAMPUS_ORIGIN || ''),
      'Campus services are unavailable. Contact your department.', 503)
  }
  return mode
}

// Keep a single pool across warm Vercel invocations.
export async function database() {
  environment()
  connection ??= (async () => {
    const client = new MongoClient(process.env.MONGODB_URI, {
      maxPoolSize: 6, serverSelectionTimeoutMS: 5000,
      ...(environment() === 'campus' && { directConnection: true })
    })
    const db = client.db(process.env.MONGODB_DB || 'campus_attendance')
    try {
      await client.connect()
      const collections = environment() === 'campus' ? ['sessions', 'attempts'] : ['demos']
      for (const name of collections) {
        await db.collection(name).createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
      }
      return { client, db }
    } catch (error) {
      await client.close()
      throw error
    }
  })().catch(error => { connection = null; throw error })
  return (await connection).db
}

export async function close() {
  const current = connection
  connection = null
  await (await current)?.client.close()
}

// Demo sessions only. Campus records are stored by register.js.
export async function save(collection, before, data, extra = {}) {
  const doc = { _id: before._id, revision: token(), data, ...extra }
  check(BSON.calculateObjectSize(doc) < 15 * 1024 * 1024,
    'The semester archive is full. Ask the administrator to start a new archive.', 507)
  const result = await collection.replaceOne({
    _id: before._id, revision: before.revision ?? null, 'data.version': before.data.version
  }, doc)
  check(result.matchedCount, 'Another person saved changes. Refresh and review this register.', 409)
}

export async function passwordHash(password, salt = token()) {
  const key = await derive(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 })
  return { salt, hash: key.toString('hex') }
}

export async function login(db, input) {
  check(typeof input.username === 'string' && /^[a-zA-Z0-9._@-]{1,100}$/.test(input.username) &&
    typeof input.password === 'string' && input.password.length <= 256, 'Check your username and password.', 401)
  const username = input.username.toLowerCase()
  const key = digest(username)
  const attempts = db.collection('attempts')
  const now = new Date()
  await attempts.deleteOne({ _id: key, expiresAt: { $lte: now } })
  const limit = await attempts.findOneAndUpdate({ _id: key }, {
    $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(+now + 15 * 60_000) }
  }, { upsert: true, returnDocument: 'after' })
  check(limit.count <= 8, 'Too many attempts. Try again in 15 minutes.', 429)
  const account = await db.collection('accounts').findOne({ _id: username })
  const { hash } = await passwordHash(input.password, account?.salt)
  check(account?.hash && !account.disabled && timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(account.hash, 'hex')),
    'Check your username and password.', 401)
  await attempts.deleteOne({ _id: key })
  const secret = token()
  await db.collection('sessions').insertOne({
    _id: digest(secret), username, revision: account.revision, expiresAt: new Date(Date.now() + 8 * 3_600_000)
  })
  return secret
}

// Faculty see which logins exist. Contact details and secrets stay in the database.
export async function linkedAccounts(db, studentIds) {
  const rows = await db.collection('accounts').find({ studentId: { $in: studentIds } }).toArray()
  return rows.map(({ _id, name, role, studentId, disabled, hash }) =>
    ({ username: _id, name, role, studentId, disabled: !!disabled, ready: !!hash }))
}

export async function identity(db, secret) {
  if (!secret) return null
  const session = await db.collection('sessions').findOne({ _id: digest(secret), expiresAt: { $gt: new Date() } })
  if (!session) return null
  const account = await db.collection('accounts').findOne({ _id: session.username, revision: session.revision })
  if (!account || account.disabled) return null
  const { name, role, studentId } = account
  return { username: session.username, name, role, ...(studentId && { studentId }) }
}
