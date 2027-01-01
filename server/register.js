// Campus storage. One small "registers" document holds the setup: sections, students,
// timetable, events and policy. Each class register, notice and activity entry is its
// own document, so a request reads and writes one section instead of a whole semester.
//
// A change can touch several documents, and a standalone MongoDB has no transactions.
// The setup document therefore works as the commit point. A commit stores the pending
// side writes in it with one atomic update, then applies them. If the process stops in
// between, the next reader applies them first. Every document carries the revision that
// wrote it, so a late or repeated write can never replace a newer one.
import { BSON } from 'mongodb'
import { check, today } from './domain.js'

const LISTS = { sessions: 'classes', notices: 'notices' }
const CORE = { _id: 'active' }
const strip = ({ _id, rev, removed, ...row }) => row

export async function prepare(db) {
  await db.collection('classes').createIndex({ sectionId: 1, date: 1 })
  await db.collection('classes').createIndex({ date: 1 })
  await db.collection('notices').createIndex({ studentId: 1 })
  await db.collection('notices').createIndex({ status: 1 })
  await db.collection('notices').createIndex({ createdAt: 1 })
  await db.collection('accounts').createIndex({ role: 1, studentId: 1 },
    { unique: true, partialFilterExpression: { studentId: { $exists: true } } })
}

async function settle(db, core) {
  const groups = Map.groupBy(core.pending, op => op.to)
  for (const [name, ops] of groups) {
    try {
      await db.collection(name).bulkWrite(ops.map(({ doc }) => ({
        replaceOne: { filter: { _id: doc._id, rev: { $lt: doc.rev } }, replacement: doc, upsert: true }
      })), { ordered: false })
    } catch (error) {
      // A duplicate key means the same or a newer revision is already stored.
      const errors = [error.writeErrors ?? error].flat()
      if (!errors.length || !errors.every(e => e.code === 11000)) throw error
    }
  }
  await db.collection('registers').updateOne({ ...CORE, rev: core.rev }, { $unset: { pending: 1 } })
}

// "pick" receives the setup and says what else to read:
//   sections  every register and notice of these sections
//   date      registers of all sections on one day, for room and lecturer clashes
//   from      registers of all sections from this day on
//   audit     how many recent activity entries
//   classes   false to read notices without registers
export async function load(db, pick = () => ({})) {
  const registers = db.collection('registers')
  for (let attempt = 0; attempt < 12; attempt++) {
    const core = await registers.findOne(CORE)
    if (!core) return null
    check(core.data.mode === 'campus' && !core.data.sessions,
      'This database is not a campus register of the current format.', 503)
    if (core.pending) {
      await settle(db, core)
      continue
    }
    const want = pick(core.data)
    const sections = new Set(want.sections ?? [])
    const members = core.data.students.filter(s => sections.has(s.sectionId))
    // Students who changed section still own the marks in their earlier registers.
    const history = new Set([...sections, ...members.flatMap(s => s.past ?? [])])
    const or = []
    if (want.classes !== false && history.size) or.push({ sectionId: { $in: [...history] } })
    if (want.date) or.push({ date: want.date })
    if (want.from) or.push({ date: { $gte: want.from } })
    const sessions = or.length
      ? await db.collection('classes').find({ $or: or, removed: null }).toArray() : []
    const notices = members.length
      ? await db.collection('notices').find({ studentId: { $in: members.map(s => s.id) }, removed: null })
        .sort({ createdAt: -1 }).toArray() : []
    const audit = want.audit
      ? await db.collection('activity').find({}).sort({ _id: -1 }).limit(want.audit).toArray() : []
    // If someone saved while we were reading, the parts may not match.
    const again = await registers.findOne(CORE, { projection: { rev: 1 } })
    if (again?.rev !== core.rev) continue
    const data = { ...core.data, sessions: sessions.map(strip), notices: notices.map(strip), audit: audit.map(strip) }
    return { rev: core.rev, data, before: snapshot(data) }
  }
  check(false, 'The register is busy. Please try again.', 503)
}

function snapshot(data) {
  const { sessions, notices, audit, ...core } = data
  const rows = list => new Map(list.map(row => [row.id, JSON.stringify(row)]))
  return {
    core: new Map(Object.entries(core).map(([key, value]) => [key, JSON.stringify(value)])),
    sessions: rows(sessions), notices: rows(notices), audit: new Set(audit)
  }
}

function changes(before, data, rev) {
  const writes = []
  for (const [list, to] of Object.entries(LISTS)) {
    const left = new Map(before[list])
    for (const row of data[list]) {
      const text = JSON.stringify(row)
      if (left.get(row.id) !== text) writes.push({ to, doc: { ...JSON.parse(text), _id: row.id, rev } })
      left.delete(row.id)
    }
    // Keep a marker instead of deleting, so a delayed older write cannot bring it back.
    for (const id of left.keys()) writes.push({ to, doc: { _id: id, rev, removed: true } })
  }
  const entries = data.audit.filter(entry => !before.audit.has(entry)).reverse()
  for (const [i, entry] of entries.entries()) {
    const _id = String(rev).padStart(12, '0') + '-' + String(i).padStart(4, '0')
    writes.push({ to: 'activity', doc: { ...JSON.parse(JSON.stringify(entry)), _id, rev } })
  }
  return writes
}

// Returns false when someone else saved first. The caller loads again and retries.
export async function commit(db, loaded, accounts = []) {
  const { data, before } = loaded
  const rev = loaded.rev + 1
  const pending = [...changes(before, data, rev), ...accounts.map(doc => ({ to: 'accounts', doc: { ...doc, rev } }))]
  const { sessions, notices, audit, ...core } = data
  const update = { rev, ...(pending.length && { pending }) }
  for (const [key, value] of Object.entries(core)) {
    const text = JSON.stringify(value)
    if (before.core.get(key) !== text) update['data.' + key] = JSON.parse(text)
  }
  check(BSON.calculateObjectSize({ core, pending }) < 15 * 1024 * 1024,
    'This change is too large to save. Contact the administrator.', 507)
  const result = await db.collection('registers')
    .updateOne({ ...CORE, rev: loaded.rev, pending: null }, { $set: update })
  if (!result.matchedCount) return false
  if (pending.length) await settle(db, { rev, pending })
  return true
}

export async function create(db, data, accounts) {
  await prepare(db)
  const { sessions, notices, audit, ...core } = data
  const empty = { sessions: new Map(), notices: new Map(), audit: new Set() }
  const pending = [...changes(empty, data, 1), ...accounts.map(doc => ({ to: 'accounts', doc: { ...doc, rev: 1 } }))]
  await db.collection('registers').insertOne({ ...CORE, rev: 1, data: JSON.parse(JSON.stringify(core)), pending })
  await settle(db, { rev: 1, pending })
}

// Runs "change" on fresh data and saves it, starting over if another save got in first.
// "change" returns { accounts } to store, or null to leave everything as it is.
export async function edit(db, pick, change) {
  for (let attempt = 0; attempt < 12; attempt++) {
    const loaded = await load(db, pick)
    check(loaded, 'The campus register has not been configured.', 503)
    const result = await change(loaded.data)
    if (!result) return null
    if (await commit(db, loaded, result.accounts)) return result
    await new Promise(done => setTimeout(done, 10 + Math.random() * 40 * attempt))
  }
  check(false, 'The register is busy. Please try again.', 503)
}

// Which records an action must see. Rates, clashes and event days are only correct on
// complete data, so each action loads the section it changes, not just the one on screen.
export function needs(data, action, p, viewed) {
  const sections = new Set()
  const add = id => { if (typeof id === 'string') sections.add(id) }
  const homeOf = id => add(data.students.find(s => s.id === id)?.sectionId)
  if (['mark', 'exception'].includes(action)) add(data.timetable.find(s => s.id === p.slotId)?.sectionId)
  if (['notify', 'event', 'slot'].includes(action)) add(p.sectionId)
  if (action === 'unslot') add(data.timetable.find(s => s.id === p.id)?.sectionId)
  if (['unenroll', 'student'].includes(action)) homeOf(p.id)
  if (['ack', 'followup'].includes(action) && typeof p.id === 'string') homeOf(p.id.split('_')[0])
  if (action === 'unevent') {
    const event = data.events?.find(e => e.id === p.id)
    add(event?.sectionId)
    event?.studentIds.forEach(homeOf)
  }
  if (!sections.size) add(viewed)
  return {
    sections: [...sections],
    ...(action === 'exception' && typeof p.date === 'string' && { date: p.date }),
    ...(action === 'slot' && { from: today() })
  }
}
