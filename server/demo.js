import { verifiedContact } from './contacts.js'
import { blank, check, field, isEnrolled, project, mutate, queue, shift, today } from './domain.js'

const names = ['Aarav', 'Ananya', 'Arjun', 'Bhavana', 'Charan', 'Deepika', 'Farhan', 'Gayatri', 'Harsha',
  'Ishika', 'Karthik', 'Lavanya', 'Manoj', 'Meghana', 'Nikhil', 'Pooja', 'Pranav', 'Riya', 'Rohit', 'Sai',
  'Sanjana', 'Shreya', 'Siddharth', 'Sneha', 'Sreeja', 'Tarun', 'Tejas', 'Varsha', 'Vivek', 'Yash']
const surnames = ['Reddy', 'Patel', 'Kumar', 'Joshi', 'Varma', 'Shah', 'Khan', 'Rao', 'Nair', 'Bose',
  'Iyer', 'Singh', 'Devi', 'Gupta', 'Chandra', 'Das', 'Sharma', 'Naidu', 'Jain', 'Chowdary']
const times = [['09:00', '10:00'], ['10:00', '11:00'], ['11:15', '12:15'], ['13:00', '14:00'], ['14:15', '16:00']]
const subjects = ['Data Structures', 'Discrete Mathematics', 'Computer Organization', 'Java Programming',
  'Data Structures Lab']
const teachers = ['Dr. Kavya Rao', 'Prof. Arun Das', 'Dr. Asha Iyer', 'Prof. Raj Nair', 'Dr. Aya Shah',
  'Dr. Ravi Sen', 'Dr. Neha Jain', 'Prof. Nitya Roy', 'Dr. Aman Rao', 'Dr. Ritu Das', 'Dr. Shiv Patel']
const faculty = { role: 'faculty', name: 'Dr. Kavya Rao' }

export function seed(now = Date.now()) {
  const data = blank('demo')
  data.user = faculty
  const date = today(now)
  for (const [j, section] of data.sections.entries()) {
    const sectionId = section.id
    const roster = names.map((_, i) => ({
      id: 's' + (j * 30 + i + 1), sectionId,
      name: names[(i + j * 3) % names.length] + ' ' + surnames[(i + j * 7) % surnames.length],
      roll: 'DEMO-' + (j + 1) + String(i + 1).padStart(2, '0'),
      channels: i === 9 ? [] : i % 3 === 1 ? ['email', 'sms'] : ['email', 'whatsapp']
    }))
    data.students.push(...roster)
    for (let day = 1; day <= 7; day++) {
      for (const [k, [start, end]] of times.entries()) {
        const index = k === 4 ? k : (k + day - new Date(date).getUTCDay() + 8) % 4
        const id = 'slot' + (data.timetable.length + 1)
        data.timetable.push({
          id, sectionId, day, start, end, subject: subjects[index],
          room: k === 4 ? 'Lab ' + (j + 1) : 'CSE ' + (201 + j),
          teacher: teachers[index + j + (index === 4 ? -4 : 0)]
        })
      }
    }
    // Fifteen synthetic teaching days. The current register starts after period one.
    let period = 0
    for (let offset = -14; offset <= 0; offset++) {
      const d = shift(date, offset)
      const dow = new Date(d).getUTCDay() || 7
      const schedule = data.timetable.filter(t => t.sectionId === sectionId && t.day === dow)
      for (const slot of offset === 0 ? schedule.slice(0, 1) : schedule) {
        const marks = {}
        for (const [i, student] of roster.entries()) {
          const value = (period * 17 + i * 29 + j * 11) % 71
          const miss = i % 7 === 0 ? 23 + (i % 6) : i === 9 ? 21 : 2 + (i % 14)
          marks[student.id] = value < miss ? 'absent' : value === 68 ? 'late' : value === 69 ? 'excused' : 'present'
        }
        data.sessions.push({ ...slot, id: slot.id + '_' + d, slotId: slot.id, date: d, marks,
          cancelled: false, recordedAt: new Date(d + 'T' + slot.start + ':00+05:30').toISOString() })
        period++
      }
    }
    queue(data, 'threshold', sectionId, [roster[0].id, roster[7].id, roster[9].id], now - 3 * 86_400_000)
    queue(data, 'weekly', sectionId, [roster[1].id, roster[2].id], now - 5 * 86_400_000, true)
    const latest = data.notices.find(n => n.studentId === roster[1].id)
    if (latest) {
      latest.status = 'acknowledged'
      latest.acknowledgedAt = new Date(now - 4 * 86_400_000).toISOString()
    }
  }
  // A recorded event, and WhatsApp states a real provider would report.
  const [first, second] = [3, 4].map(i => data.students[i].id)
  mutate(data, 'event', { sectionId: 'regular', type: 'hackathon', title: 'Sample Smart Campus Hackathon',
    from: shift(date, -4), to: shift(date, -3), studentIds: [first, second] }, faculty, now)
  for (const notice of data.notices) {
    const sentAt = notice.createdAt
    const later = minutes => new Date(Date.parse(sentAt) + minutes * 60_000).toISOString()
    notice.deliveries = notice.channels.map(channel => ({ channel, status: 'sent', sentAt,
      ...(channel === 'whatsapp' && { deliveredAt: later(1),
        ...(Number(notice.studentId.slice(1)) % 30 === 1 && { readAt: later(42) }) }) }))
  }
  return data
}

// Shows the login workflow without keeping a password, address or phone number.
function sampleAccount(data, p) {
  check(data.user.role === 'faculty', 'Faculty access is required.', 403)
  check(['student', 'guardian'].includes(p.role), 'Choose a student or guardian login.')
  const student = data.students.find(s => s.id === p.studentId && isEnrolled(s))
  check(student, 'Unknown student.', 404)
  check(typeof p.username === 'string' && /^[a-z0-9._@-]{1,100}$/.test(p.username), 'Use a lowercase username.')
  const accounts = data.accounts ?? []
  const existing = accounts.find(a => a.studentId === student.id && a.role === p.role)
  check(!existing || existing.username === p.username, 'Use the existing linked username.')
  check(existing || !accounts.some(a => a.username === p.username), 'This username is already in use.')
  check((existing && p.password === undefined) || (typeof p.password === 'string' &&
    p.password.length >= 14 && p.password.length <= 256),
    'Set a unique passphrase of 14–256 characters for every new account.')
  const disabled = p.disabled === true
  const name = p.role === 'student' ? student.name : field(p.name, 'name')
  if (p.role === 'guardian') {
    if (disabled) student.channels = []
    else if (p.contact !== undefined || !existing) student.channels = [...verifiedContact(p.contact).channels]
  }
  data.accounts = [...accounts.filter(a => a !== existing),
    { username: p.username, name, role: p.role, studentId: student.id, disabled, ready: true }]
  data.audit.unshift({ at: new Date().toISOString(), action: 'provision', actor: data.user.name,
    detail: [student.roll, p.role, p.username, disabled ? 'access closed' : 'access open'].join(' · ') })
  data.version++
}

const slug = roll => roll.toLowerCase().replace(/[^a-z0-9._-]+/g, '-')
function sampleContacts(data, p, enrolled) {
  data.accounts ??= []
  for (const { roll, guardian } of p.students) {
    const student = data.students.find(s => s.roll === roll.trim().toUpperCase())
    if (!guardian || (!p.update && enrolled.has(student.id))) continue
    const { channels } = verifiedContact(guardian)
    const name = field(guardian.name, 'guardian name')
    const existing = data.accounts.find(a => a.studentId === student.id && a.role === 'guardian')
    const open = existing?.ready && !existing.disabled
    student.channels = open ? channels : []
    data.accounts = [...data.accounts.filter(a => a !== existing), {
      username: existing?.username ?? 'parent.' + slug(student.roll), name, role: 'guardian',
      studentId: student.id, disabled: false, ready: !!open, channels }]
  }
}
function sampleLogins(data, p) {
  check(data.user.role === 'faculty', 'Faculty access is required.', 403)
  check(['student', 'guardian'].includes(p.role), 'Choose a student or guardian login.')
  check(Array.isArray(p.entries) && p.entries.length > 0 && p.entries.length <= 10, 'Create up to 10 logins at a time.')
  data.accounts ??= []
  for (const { studentId } of p.entries) {
    const student = data.students.find(s => s.id === studentId && isEnrolled(s))
    check(student, 'Unknown student.', 404)
    const existing = data.accounts.find(a => a.studentId === studentId && a.role === p.role)
    check(!existing?.ready, student.roll + ' already has a login.', 409)
    check(existing || p.role === 'student', 'Add the guardian of ' + student.roll + ' first.')
    if (existing) {
      existing.ready = true
      student.channels = [...existing.channels]
    } else data.accounts.push({ username: slug(student.roll), name: student.name, role: 'student',
      studentId, disabled: false, ready: true })
  }
  data.audit.unshift({ at: new Date().toISOString(), action: 'provision', actor: data.user.name,
    detail: p.entries.length + ' ' + p.role + ' logins created' })
  data.version++
}

function view(data) {
  const result = project(data, data.user)
  return data.user.role === 'faculty' ? { ...result, accounts: data.accounts ?? [] } : result
}
export { view as demoView }

export function demoAction(data, action, p) {
  check(data.mode === 'demo', 'This feature is available only with sample records.', 403)
  if (action === 'reset') {
    const version = data.version + 1
    delete data.accounts
    Object.assign(data, seed(), { version })
  } else if (action === 'switch') {
    check(['student', 'guardian', 'faculty'].includes(p.role), 'Choose a demo account.')
    const student = p.studentId ? data.students.find(s => s.id === p.studentId && isEnrolled(s))
      : data.students.find(isEnrolled)
    check(student, 'Unknown student.')
    data.user = p.role === 'faculty' ? faculty : { role: p.role, studentId: student.id,
      name: p.role === 'student' ? student.name : 'Guardian of ' + student.name }
    data.version++
  } else if (action === 'account') {
    sampleAccount(data, p)
  } else if (action === 'logins') {
    sampleLogins(data, p)
  } else {
    const enrolled = new Set(data.students.filter(isEnrolled).map(s => s.id))
    mutate(data, action, p, data.user)
    if (action === 'unenroll') {
      data.accounts = (data.accounts ?? []).map(a => a.studentId === p.id ? { ...a, disabled: true } : a)
    }
    if (action === 'import') sampleContacts(data, p, enrolled)
    if (action === 'student') {
      const { name } = data.students.find(s => s.id === p.id)
      data.accounts = (data.accounts ?? []).map(a =>
        a.studentId === p.id && a.role === 'student' ? { ...a, name } : a)
    }
  }
  return view(data)
}
