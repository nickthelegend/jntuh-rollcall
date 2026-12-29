import { MongoClient } from 'mongodb'
import { check, InputError } from './domain.js'
import { publicUser } from './security.js'

const conflict = () => new InputError('The record changed in another session. Refresh and retry.', 409)
let setup
export async function connect(env) {
  if (!setup) setup = initialise(env).catch(error => { setup = null; throw error })
  return setup
}
async function initialise(env) {
  const client = new MongoClient(env.MONGODB_URI, { serverSelectionTimeoutMS: 5000, maxPoolSize: 12 })
  try {
    await client.connect()
    const db = client.db(env.LAB_DB || (env.LAB_MODE === 'campus' ? 'jntuh_lab' : 'jntuh_lab_demo'))
    const ttl = env.LAB_MODE === 'campus' ? ['sessions','limits'] : ['demo']
    for (const name of ttl) await db.collection(name).createIndex({expiresAt:1}, {expireAfterSeconds:0})
    if (env.LAB_MODE === 'campus') {
      await db.collection('attempts').createIndex({'value.studentId':1})
      await db.collection('attempts').createIndex({section:1})
      await db.collection('assignments').createIndex({'value.section':1})
    }
    return { db, client }
  } catch (error) { await client.close(); throw error }
}

export async function rateLimit(db, bucket, max, window) {
  const n = Math.floor(Date.now() / window)
  const record = await db.collection('limits').findOneAndUpdate({ _id: bucket + ':' + n },
    { $inc:{ count:1 }, $setOnInsert:{ expiresAt:new Date((n + 1) * window) } },
    { upsert:true, returnDocument:'after' })
  check(record.count <= max, 'Too many requests. Please wait and retry.', 429)
}

export async function readCampus(db, me) {
  const section = me.role === 'coordinator' ? null : me.section
  const student = me.role === 'student'
  const [users, assignments, attempts] = await Promise.all([
    db.collection('users').find({ ...(section && {section}), disabled:{$ne:true},
      ...(student && {$or:[{id:me.id},{role:{$ne:'student'}}]}) },
      {projection:{id:1,role:1,section:1,name:1}}).toArray(),
    db.collection('assignments').find(section ? {'value.section':section} : {}).sort({createdAt:-1}).toArray(),
    db.collection('attempts').find({ ...(section && {section}), ...(student && {'value.studentId':me.id}) }).toArray()
  ])
  const ids = assignments.flatMap(a => a.value.problemIds || [a.value.problemId])
  // Lecturers see their bank and the questions posted to their section.
  // Coordinators have department-wide review access.
  const assigned = {_id:{$in:ids}}
  const problemScope = student ? assigned : section ? {$or:[assigned,{ownerId:me.id}]} : {}
  const problems = await db.collection('problems').find(problemScope).toArray()
  const values = rows => rows.map(row => row.value)
  const store = { users:users.map(publicUser), assignments:values(assignments), attempts:values(attempts), problems:values(problems) }
  return { store, versions: new Map(attempts.map(a => [a._id, a.version])) }
}

export async function saveCampus(db, me, changes, versions) {
  if (changes.problems) {
    await db.collection('problems').insertMany(changes.problems.map(value =>
      ({ _id:value.id, ownerId:me.id, value })))
  }
  if (changes.assignments) {
    const [value] = changes.assignments
    const ids = [...new Set(value.problemIds || [value.problemId])]
    // Reserve each question before publication, so two concurrent faculty
    // posts cannot publish an exam question as a practice problem.
    const exam = value.kind === 'exam'
    const claim = await db.collection('problems').updateMany(
      { _id:{$in:ids}, usage: exam ? {$exists:false} : {$ne:'exam'} },
      { $set: {usage:exam ? 'exam' : 'teaching'} })
    check(claim.matchedCount === ids.length, 'Import a separate question for the exam.', 409)
    await db.collection('assignments').insertOne({ _id:value.id, ownerId:me.id, createdAt:new Date(), value })
  }
  if (changes.attempts) {
    const [value] = changes.attempts
    const version = versions.get(value.id)
    if (version === undefined) {
      try { await db.collection('attempts').insertOne({_id:value.id, version:1, section:me.section, value}) }
      catch (e) { if (e.code === 11000) throw conflict(); throw e }
    } else {
      const write = await db.collection('attempts').updateOne({ _id:value.id, version },
        { $set:{value}, $inc:{version:1} })
      if (!write.matchedCount) throw conflict()
    }
  }
}
