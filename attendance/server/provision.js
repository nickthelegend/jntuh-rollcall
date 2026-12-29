// Run by a campus operator, outside the HTTP server. Names, verified addresses,
// credentials and permissions never come from the student-facing browser.
import { readFile, stat } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { blank, check, field, mutate, InputError, today, shift } from './domain.js'
import { close, database, environment, passwordHash, save, token } from './store.js'

export function verifiedContact(input) {
  const channels = input?.channels
  check(Array.isArray(channels) && channels.length === new Set(channels).size &&
    channels.every(c => ['email', 'sms', 'whatsapp'].includes(c)), 'List the verified contact channels.')
  if (!channels.length) return { channels: [] }
  const { verifiedAt, consentAt, email, phone } = input
  check([verifiedAt, consentAt].every(t => typeof t === 'string' && Date.parse(t) <= Date.now()),
    'Record contact verification and permission before enabling a channel.')
  const contact = { channels, verifiedAt, consentAt }
  if (channels.includes('email')) {
    check(typeof email === 'string' && email.length <= 254 &&
      /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email), 'Invalid verified guardian email.')
    contact.email = email
  }
  if (channels.some(c => c !== 'email')) {
    check(typeof phone === 'string' && /^\+[1-9]\d{7,14}$/.test(phone), 'Enter one E.164 phone number.')
    contact.phone = phone
  }
  return contact
}

async function account(db, input, data) {
  check(typeof input.username === 'string' && /^[a-z0-9._@-]{1,100}$/.test(input.username), 'Use a lowercase username.')
  const _id = input.username
  const previous = await db.collection('accounts').findOne({ _id })
  const role = input.role
  check(['faculty', 'student', 'guardian'].includes(role), 'Invalid account role.')
  const document = { _id, name: field(input.name, 'name'), role, revision: token(), disabled: input.disabled === true }
  if (role !== 'faculty') {
    const student = data.students.find(s => s.roll === field(input.roll, 'roll').toUpperCase())
    check(student, 'Enrol the student before provisioning a linked account.')
    document.studentId = student.id
    if (role === 'guardian') {
      document.contact = verifiedContact(document.disabled ? { channels: [] } : input.contact)
      student.channels = [...document.contact.channels]
    }
  }
  check(!previous || (previous.role === role && previous.studentId === document.studentId),
    'A username cannot be reassigned to another role or student.')
  if (previous && input.password === undefined) {
    document.hash = previous.hash
    document.salt = previous.salt
  } else {
    check(typeof input.password === 'string' && input.password.length >= 14 && input.password.length <= 256,
      'Set a unique passphrase of 14–256 characters for every new account.')
    Object.assign(document, await passwordHash(input.password))
  }
  return document
}

// Provision during a maintenance window. The file is a patch, not a replacement.
// A retry is safe if the register was updated but the account batch was interrupted.
export async function provision(db, input) {
  const register = db.collection('registers')
  const active = await register.findOne({ _id: 'active' })
  const data = active ? structuredClone(active.data) : blank()
  check(data.mode === 'campus', 'Campus provisioning cannot access a demo.')
  const operator = { role: 'faculty', name: 'Campus operator' }
  const { students = [], accounts = [] } = input
  check(Array.isArray(students) && Array.isArray(accounts), 'Supply students and accounts as arrays.')
  for (const entry of students) {
    const existing = data.students.find(s => s.roll === field(entry.roll, 'roll').toUpperCase())
    if (!existing) {
      mutate(data, 'enroll', entry, operator)
      if (entry.enrolledAt !== undefined) {
        const date = entry.enrolledAt
        check(typeof date === 'string' && /^\d{4}-\d\d-\d\d$/.test(date) &&
          Number.isFinite(Date.parse(date)) && shift(date, 0) === date && date <= today(),
          'Provide an enrolment date no later than today.')
        data.students.at(-1).enrolledAt = date
      }
    } else check(existing.sectionId === entry.sectionId && existing.name === entry.name &&
      (!entry.enrolledAt || entry.enrolledAt === existing.enrolledAt),
      'A roll number was already assigned to a different enrolment.')
  }
  const updates = []
  for (const entry of accounts) {
    const doc = await account(db, entry, data)
    check(!updates.some(other => other._id === doc._id), 'Duplicate username in provision file.')
    if (doc.studentId) {
      const match = { role: doc.role, studentId: doc.studentId }
      const found = await db.collection('accounts').findOne(match)
      check((!found || found._id === doc._id) && !updates.some(other =>
        other.role === doc.role && other.studentId === doc.studentId), 'Use the existing linked username.')
    }
    updates.push(doc)
  }
  if (!active) check(updates.some(a => a.role === 'faculty' && !a.disabled), 'Create a faculty account first.')
  const collection = db.collection('accounts')
  await collection.createIndex({ role: 1, studentId: 1 },
    { unique: true, partialFilterExpression: { studentId: { $exists: true } } })
  data.version++
  data.audit.unshift({ actor: operator.name, at: new Date().toISOString(), action: 'provision',
    detail: updates.length + ' accounts provisioned' })
  if (active) await save(register, active, data)
  else await register.insertOne({ _id: 'active', data })
  if (updates.length) await collection.bulkWrite(updates.map(replacement => ({
    replaceOne: { filter: { _id: replacement._id }, replacement, upsert: true }
  })))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    check(environment() === 'campus', 'Set APP_MODE=campus on the private host.')
    const file = process.argv[2]
    check(file && ((await stat(file)).mode & 0o077) === 0, 'Use a private file with mode 0600 outside the repository.')
    await provision(await database(), JSON.parse(await readFile(file, 'utf8')))
    console.log('Campus accounts and enrolments provisioned.')
  } catch (error) {
    console.error(error instanceof InputError ? error.message : 'Import failed. Check the private file and database.')
    process.exitCode = 1
  } finally {
    await close()
  }
}
