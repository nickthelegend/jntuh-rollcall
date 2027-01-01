// Run by a campus operator, outside the HTTP server. Names, verified addresses,
// credentials and permissions never come from the student-facing browser.
import { readFile, stat } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { blank, check, field, isEnrolled, mutate, InputError, today, shift } from './domain.js'
import { verifiedContact } from './contacts.js'
import { close, database, environment, passwordHash, token } from './store.js'
import { create, edit, load, prepare } from './register.js'

export { verifiedContact }

async function account(db, input, data) {
  check(typeof input.username === 'string' && /^[a-z0-9._@-]{1,100}$/.test(input.username), 'Use a lowercase username.')
  const _id = input.username
  const previous = await db.collection('accounts').findOne({ _id })
  const role = input.role
  check(['faculty', 'student', 'guardian'].includes(role), 'Invalid account role.')
  const document = { _id, name: field(input.name, 'name'), role, revision: token(), disabled: input.disabled === true }
  if (role !== 'faculty') {
    const roll = field(input.roll, 'roll').toUpperCase()
    const student = data.students.find(s => s.roll === roll && isEnrolled(s))
    check(student, 'Enrol the student before provisioning a linked account.')
    document.studentId = student.id
    if (role === 'guardian') {
      // Omitting the contact on an update keeps the one already verified.
      document.contact = document.disabled ? { channels: [] }
        : input.contact === undefined && previous?.contact ? previous.contact : verifiedContact(input.contact)
      student.channels = [...document.contact.channels]
    }
  }
  check(!previous || (previous.role === role && previous.studentId === document.studentId),
    'A username cannot be reassigned to another role or student.')
  if (previous?.hash && input.password === undefined) {
    document.hash = previous.hash
    document.salt = previous.salt
  } else {
    check(typeof input.password === 'string' && input.password.length >= 14 && input.password.length <= 256,
      'Set a unique passphrase of 14–256 characters for every new account.')
    Object.assign(document, await passwordHash(input.password))
  }
  return document
}

// Contacts can be imported before a login exists. Reminders ask the guardian to sign
// in, so the student's channels stay empty until the login is ready.
const slug = roll => roll.toLowerCase().replace(/[^a-z0-9._-]+/g, '-')
export async function guardianContacts(db, data, rows) {
  const accounts = db.collection('accounts')
  const updates = []
  for (const { student, guardian } of rows) {
    try {
      const contact = verifiedContact(guardian)
      const name = field(guardian.name, 'guardian name')
      const previous = await accounts.findOne({ role: 'guardian', studentId: student.id })
      const _id = previous?._id ?? 'parent.' + slug(student.roll)
      if (!previous) {
        check(!await accounts.findOne({ _id }) && !updates.some(u => u._id === _id),
          'The username ' + _id + ' is already in use.')
      }
      // A closed login does not reopen with its old password.
      const doc = previous && !previous.disabled ? { ...previous, name, contact }
        : { _id, role: 'guardian', studentId: student.id, name, contact, revision: token(), disabled: false }
      student.channels = doc.hash ? [...contact.channels] : []
      updates.push(doc)
    } catch (error) {
      if (error instanceof InputError) error.message = student.roll + ': ' + error.message
      throw error
    }
  }
  return updates
}

// First passwords are set in small groups, because hashing is slow on purpose.
export async function hashLogins(entries) {
  check(Array.isArray(entries) && entries.length > 0 && entries.length <= 10, 'Create up to 10 logins at a time.')
  const result = []
  for (const entry of entries) {
    check(typeof entry?.password === 'string' && entry.password.length >= 14 && entry.password.length <= 256,
      'Set a unique passphrase of 14–256 characters for every new account.')
    result.push({ studentId: entry.studentId, ...await passwordHash(entry.password) })
  }
  return result
}
export async function firstLogins(db, data, role, hashed) {
  check(['student', 'guardian'].includes(role), 'Choose a student or guardian login.')
  check(new Set(hashed.map(h => h.studentId)).size === hashed.length, 'A student is listed twice.')
  const accounts = db.collection('accounts')
  const updates = []
  for (const { studentId, salt, hash } of hashed) {
    const student = data.students.find(s => s.id === studentId && isEnrolled(s))
    check(student, 'Unknown student.', 404)
    const previous = await accounts.findOne({ role, studentId })
    check(!previous?.hash, student.roll + ' already has a login.', 409)
    check(previous || role === 'student', 'Add the guardian of ' + student.roll + ' first.')
    const _id = previous?._id ?? slug(student.roll)
    check(previous || (!await accounts.findOne({ _id }) && !updates.some(u => u._id === _id)),
      'The username ' + _id + ' is already in use.')
    updates.push({ ...(previous ?? { _id, role, studentId, name: student.name, disabled: false }),
      salt, hash, revision: token() })
    if (role === 'guardian') student.channels = [...previous.contact.channels]
  }
  return updates
}

// Applies account changes to loaded data. The caller commits both together.
export async function accountUpdates(db, data, accounts) {
  const updates = []
  for (const entry of accounts) {
    const doc = await account(db, entry, data)
    check(!updates.some(other => other._id === doc._id), 'Duplicate username in provision file.')
    if (doc.studentId) {
      const found = await db.collection('accounts').findOne({ role: doc.role, studentId: doc.studentId })
      check((!found || found._id === doc._id) && !updates.some(other =>
        other.role === doc.role && other.studentId === doc.studentId), 'Use the existing linked username.')
    }
    updates.push(doc)
  }
  return updates
}
export function logAccounts(data, actor, detail) {
  data.version++
  data.setup = (data.setup ?? 0) + 1
  data.audit.unshift({ actor: actor.name, at: new Date().toISOString(), action: 'provision', detail,
    ...(actor.username && { username: actor.username }) })
}

// The file is a patch, not a replacement. Students and accounts are saved together.
export async function provision(db, input) {
  const { students = [], accounts = [] } = input
  check(Array.isArray(students) && Array.isArray(accounts), 'Supply students and accounts as arrays.')
  const operator = { role: 'faculty', name: 'Campus operator' }
  const apply = async data => {
    enrol(data, students, operator)
    const updates = await accountUpdates(db, data, accounts)
    logAccounts(data, operator, updates.length + ' accounts provisioned')
    return updates
  }
  if (await load(db)) {
    await prepare(db)
    await edit(db, undefined, async data => ({ accounts: await apply(data) }))
    return
  }
  const data = blank()
  const updates = await apply(data)
  check(updates.some(a => a.role === 'faculty' && !a.disabled), 'Create a faculty account first.')
  await create(db, data, updates)
}

function enrol(data, students, operator) {
  for (const entry of students) {
    const roll = field(entry.roll, 'roll').toUpperCase()
    const existing = data.students.find(s => s.roll === roll)
    if (!existing || !isEnrolled(existing)) {
      mutate(data, 'enroll', entry, operator)
      if (entry.enrolledAt !== undefined) {
        const date = entry.enrolledAt
        check(typeof date === 'string' && /^\d{4}-\d\d-\d\d$/.test(date) &&
          Number.isFinite(Date.parse(date)) && shift(date, 0) === date && date <= today(),
          'Provide an enrolment date no later than today.')
        data.students.find(s => s.roll === roll).enrolledAt = date
      }
    } else check(existing.sectionId === entry.sectionId && existing.name === entry.name &&
      (!entry.enrolledAt || entry.enrolledAt === existing.enrolledAt),
      'A roll number was already assigned to a different enrolment.')
  }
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
