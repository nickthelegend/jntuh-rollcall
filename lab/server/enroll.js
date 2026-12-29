import { connect } from './database.js'
import { check } from './domain.js'
import { provision, verifyCampus } from './security.js'

// JSON supplied over stdin only. Insert-only: never changes existing roles or passwords.
async function main() {
  check(process.env.LAB_MODE === 'campus', 'Set LAB_MODE=campus.')
  verifyCampus(process.env)
  let raw = ''
  for await (const chunk of process.stdin) raw += chunk
  const users = JSON.parse(raw)
  check(Array.isArray(users) && users.length && new Set(users.map(u => u.id)).size === users.length, 'Expected unique IDs.')
  const records = []
  for (const user of users) records.push(await provision(user))
  const { db, client } = await connect(process.env)
  try {
    const exists = await db.collection('users').findOne({_id:{$in:records.map(u => u.id)}})
    check(!exists, 'One or more IDs already exist.')
    const {insertedCount} = await db.collection('users').insertMany(records)
    console.log('Enrolled', insertedCount, 'lab users.')
  } finally { await client.close() }
}
main().catch(error => {
  console.error(error.status ? error.message : 'Enrollment failed. Check JSON and database connectivity.')
  process.exitCode = 1
})
