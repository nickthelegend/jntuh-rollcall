// Shared by the browser demo, campus API and the offline scheduler.
// No credentials, contact addresses or network access belong in this module.
const DAY = 86_400_000
const MARKS = ['present', 'late', 'absent', 'excused']
const IST = 19_800_000

export class InputError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}
export function check(condition, message, status) {
  if (!condition) throw new InputError(message, status)
}
export function field(value, label, max = 80) {
  check(typeof value === 'string' && value.trim() && value.trim().length <= max &&
    !/[\x00-\x1f\x7f]/.test(value), `Enter a valid ${label} (up to ${max} characters).`)
  return value.trim()
}
export function today(now = Date.now()) {
  return new Date(+new Date(now) + IST).toISOString().slice(0, 10)
}
export function shift(date, days) {
  return new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10)
}
function weekday(date) {
  check(typeof date === 'string' && /^\d{4}-\d\d-\d\d$/.test(date) &&
    Number.isFinite(Date.parse(date)) && shift(date, 0) === date, 'Choose a valid date.')
  return new Date(date).getUTCDay() || 7
}
function find(rows, id, label) {
  const row = rows.find(item => item.id === id)
  check(row, `Unknown ${label}.`, 404)
  return row
}

export function schedule(view, sectionId, date) {
  const day = weekday(date)
  const records = view.sessions.filter(row => row.sectionId === sectionId && row.date === date)
  const bySlot = new Map(records.map(row => [row.slotId, row]))
  for (const slot of view.timetable) {
    if (slot.sectionId !== sectionId || slot.day !== day || bySlot.has(slot.id)) continue
    bySlot.set(slot.id, {
      ...slot, date, slotId: slot.id, id: slot.id + '_' + date, marks: {}, cancelled: false
    })
  }
  return [...bySlot.values()].sort((a, b) => a.start.localeCompare(b.start))
}

// Late counts as attendance. Absences alone reduce the rate. Exemptions,
// cancellations and sessions held before enrolment never change the denominator.
export function stats(view, studentId, subject, from = '', to = '9999-12-31') {
  const result = { held: 0, present: 0, absent: 0, late: 0, excused: 0, percent: null }
  for (const session of view.sessions) {
    if (session.cancelled || (subject && subject !== session.subject) ||
        session.date < from || session.date > to) continue
    const mark = session.marks[studentId]
    if (MARKS.includes(mark)) result[mark]++
  }
  result.present += result.late
  result.held = result.present + result.absent
  if (result.held) result.percent = Math.round(result.present * 1000 / result.held) / 10
  return result
}

export const initialSections = [
  ['regular', 'CSE Regular'], ['aiml', 'CSE AIML'], ['cyber', 'CSE Cyber Security'],
  ['idmp', 'CSE IDMP'], ['idp', 'CSE IDP'], ['ibp', 'IBP (Germany)'], ['iddmp', 'IDDMP (Sweden)']
]

export function blank(mode = 'campus') {
  return {
    mode, version: 0, sections: initialSections.map(([id, name]) => ({
      id, name, year: 2, department: 'CSE'
    })),
    students: [], timetable: [], sessions: [], notices: [], audit: [],
    policy: { threshold: 75, weekly: true, monthly: true }
  }
}

function overlaps(a, b) {
  return a.start < b.end && b.start < a.end && (
    a.sectionId === b.sectionId || a.teacher.toLowerCase() === b.teacher.toLowerCase() ||
    a.room.toLowerCase() === b.room.toLowerCase()
  )
}
function collision(rows, candidate) {
  check(!rows.some(other => !other.cancelled && overlaps(other, candidate)),
    'The class, room or lecturer already has a session then.')
}
function slotFields(input) {
  const { start, end } = input
  const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/
  check(typeof start === 'string' && typeof end === 'string' && time.test(start) &&
    time.test(end) && start < end, 'Choose a start time before the end time.')
  return { start, end, teacher: field(input.teacher, 'lecturer'), room: field(input.room, 'room'),
    subject: field(input.subject, 'subject') }
}
function audit(data, user, action, detail, now) {
  data.audit.unshift({ at: new Date(now).toISOString(), action, actor: user.name, detail,
    ...(user.username ? { username: user.username } : {}) })
}
function slot(data, p, now) {
  const section = find(data.sections, p.sectionId, 'section')
  check(Number.isInteger(p.day) && p.day >= 1 && p.day <= 7, 'Choose a weekday.')
  const existing = p.id ? find(data.timetable, p.id, 'period') : null
  check(!existing || existing.sectionId === section.id, 'Cannot transfer a period between sections.')
  const id = existing?.id ?? 'slot' + (data.timetable.length + 1)
  const row = { id, sectionId: section.id, day: p.day, ...slotFields(p) }
  collision(data.timetable.filter(s => s.id !== id && s.day === row.day), row)
  // A recurring change never rewrites a recorded session or override.
  collision(data.sessions.filter(s => s.slotId !== id && weekday(s.date) === row.day &&
    s.date >= today(now) && !data.sessions.some(ex => ex.slotId === id && ex.date === s.date)), row)
  if (existing) Object.assign(existing, row)
  else data.timetable.push(row)
  return section.name + ' · ' + row.subject + ' · ' + row.start
}
function record(data, action, p, now) {
  const period = find(data.timetable, p.slotId, 'period')
  const section = find(data.sections, period.sectionId, 'section')
  const row = schedule(data, period.sectionId, p.date).find(s => s.slotId === period.id)
  check(row, 'That period does not meet on this date.')
  const detail = [section.name, p.date, row.start, row.subject]
  const existing = data.sessions.findIndex(s => s.id === row.id)
  const marked = Object.keys(row.marks).length > 0
  if (action === 'exception') {
    check(!marked, 'A completed register cannot be cancelled or moved.')
    check(typeof p.cancelled === 'boolean', 'Choose whether this session is cancelled.')
    Object.assign(row, slotFields({ ...row, ...p }), { cancelled: p.cancelled })
    if (!row.cancelled) {
      const others = data.sections.flatMap(s => schedule(data, s.id, p.date))
      collision(others.filter(s => s.slotId !== period.id), row)
    }
    detail.push(row.cancelled ? 'Cancelled' : 'Rescheduled to ' + row.start)
  } else {
    check(!row.cancelled, 'Restore this session before recording attendance.')
    check(p.date <= today(now), 'Future sessions cannot be marked.')
    if (data.mode === 'campus') {
      check(Date.parse(p.date + 'T' + row.start + ':00+05:30') <= now, 'This class has not started yet.')
    }
    const students = data.students.filter(s => s.sectionId === section.id &&
      (marked ? Object.hasOwn(row.marks, s.id) : (!s.enrolledAt || s.enrolledAt <= p.date)))
    check(students.length, 'Enrol students before marking this class.')
    check(p.marks && typeof p.marks === 'object' && !Array.isArray(p.marks) &&
      Object.keys(p.marks).length === students.length && students.every(s => MARKS.includes(p.marks[s.id])),
      'Mark everyone enrolled in this session before saving.')
    if (marked) {
      detail.push('Correction · ' + field(p.reason, 'correction reason', 240))
      for (const { id, roll } of students) {
        if (row.marks[id] !== p.marks[id]) detail.push(roll + ' ' + row.marks[id] + ' → ' + p.marks[id])
      }
    }
    row.marks = Object.fromEntries(students.map(s => [s.id, p.marks[s.id]]))
    row.recordedAt = new Date(now).toISOString()
  }
  if (existing === -1) data.sessions.push(row)
  else data.sessions[existing] = row
  if (action === 'mark') {
    // Pending alerts are checked again by the worker before delivery.
    const absent = Object.keys(row.marks).filter(id => row.marks[id] === 'absent')
    if (absent.length) queue(data, 'threshold', section.id, absent, now)
  }
  return detail.join(' · ')
}

function reportDates(kind, date, closed) {
  if (kind === 'weekly') {
    const monday = shift(date, 1 - weekday(date))
    return closed ? [shift(monday, -7), shift(monday, -1)] : [monday, date]
  }
  if (kind === 'monthly') {
    const first = date.slice(0, 8) + '01'
    const end = shift(first, -1)
    return closed ? [end.slice(0, 8) + '01', end] : [first, date]
  }
  return ['', date]
}

export function queue(data, kind, sectionId, studentIds, now, closed = false) {
  check(['threshold', 'weekly', 'monthly'].includes(kind), 'Choose a valid report type.')
  find(data.sections, sectionId, 'section')
  const roster = data.students.filter(s => s.sectionId === sectionId)
  check(studentIds == null || (Array.isArray(studentIds) &&
    studentIds.every(id => roster.some(s => s.id === id))), 'Select students from the same section.')
  const [from, to] = reportDates(kind, today(now), closed)
  let count = 0
  for (const student of roster) {
    if (studentIds && !studentIds.includes(student.id)) continue
    const { id: studentId, channels } = student
    const { percent, held, present } = stats(data, studentId, null, from, to)
    if (!held || (kind === 'threshold' && present * 100 >= held * data.policy.threshold)) continue
    const id = [studentId, kind, from, to].join('_')
    if (data.notices.some(n => n.id === id && n.status !== 'unverified')) continue
    if (data.notices.some(n => n.id === id)) {
      if (!channels.length) continue
      data.notices = data.notices.filter(n => n.id !== id)
    }
    // A scheduled catch-up should not send another low alert after a run
    // of present marks. A newly verified guardian can still receive a reminder.
    if (closed && kind === 'threshold' && data.notices.some(n =>
      n.studentId === studentId && n.kind === kind && n.held - n.present === held - present &&
      (n.status !== 'unverified' || !channels.length))) continue
    const status = !channels.length ? 'unverified' : data.mode === 'demo' ? 'simulated' : 'queued'
    data.notices.unshift({
      id, studentId, kind, from, to, percent, held, present, threshold: data.policy.threshold,
      createdAt: new Date(now).toISOString(), channels: [...channels], status,
      acknowledgedAt: null, followup: null,
      ...(status === 'queued' && { deliveries: channels.map(channel => ({ channel, attempts: 0, status: 'pending' })) })
    })
    count++
  }
  return count
}

export function scheduleNotices(data, now = Date.now()) {
  let count = 0
  for (const section of data.sections) {
    for (const kind of ['threshold', 'weekly', 'monthly']) {
      if (kind !== 'threshold' && !data.policy[kind]) continue
      count += queue(data, kind, section.id, null, now, true)
    }
  }
  if (count) audit(data, { name: 'Scheduler' }, 'notify', count + ' scheduled notices', now)
  return count
}

function change(data, action, p, user, now) {
  if (action === 'ack') {
    check(user.role === 'guardian', 'Only a guardian can acknowledge a report.', 403)
    const notice = find(data.notices, p.id, 'notice')
    check(user.studentId === notice.studentId, 'This notice is private.', 403)
    notice.acknowledgedAt ??= new Date(now).toISOString()
    notice.status = 'acknowledged'
    return p.id
  }
  check(user.role === 'faculty', 'Faculty access is required.', 403)
  switch (action) {
    case 'section': {
      const name = field(p.name, 'section name')
      const department = field(p.department, 'department')
      check(Number.isInteger(p.year) && p.year >= 1 && p.year <= 5, 'Select a year from 1 to 5.')
      check(!data.sections.some(s => s.year === p.year && s.name.toLowerCase() === name.toLowerCase() &&
        s.department.toLowerCase() === department.toLowerCase()), 'This section already exists.')
      data.sections.push({ id: 'section' + (data.sections.length + 1), name, department, year: p.year })
      return department + ' · Year ' + p.year + ' · ' + name
    }
    case 'enroll': {
      const { id: sectionId } = find(data.sections, p.sectionId, 'section')
      const roll = field(p.roll, 'roll number', 32).toUpperCase()
      const name = field(p.name, 'student name')
      check(!data.students.some(s => s.roll === roll), 'This roll number is already enrolled.')
      const id = 's' + (data.students.length + 1)
      data.students.push({ id, sectionId, name, roll, channels: [], enrolledAt: today(now) })
      return roll + ' · ' + sectionId
    }
    case 'slot': return slot(data, p, now)
    case 'mark':
    case 'exception': return record(data, action, p, now)
    case 'notify': {
      const count = queue(data, p.kind, p.sectionId, p.studentIds, now)
      check(count, 'No new eligible notices. Check the report dates and existing notices.')
      return count + ' ' + p.kind + ' reports'
    }
    case 'policy': {
      check(Number.isInteger(p.threshold) && p.threshold > 0 && p.threshold <= 100 &&
        typeof p.weekly === 'boolean' && typeof p.monthly === 'boolean', 'Choose a threshold from 1% to 100%.')
      data.policy = { threshold: p.threshold, weekly: p.weekly, monthly: p.monthly }
      return p.threshold + '% · weekly ' + p.weekly + ' · monthly ' + p.monthly
    }
    case 'followup': {
      const notice = find(data.notices, p.id, 'notice')
      const note = field(p.note, 'follow-up note', 300)
      notice.followup = { at: new Date(now).toISOString(), note }
      if (!notice.acknowledgedAt) notice.status = 'followed-up'
      return p.id + ' · ' + note
    }
    default: throw new InputError('Unknown request.', 404)
  }
}

// Operates on an unpublished snapshot. The caller saves with a version check.
export function mutate(data, action, p, user, now = Date.now()) {
  check(p && typeof p === 'object' && !Array.isArray(p), 'Invalid request.')
  const detail = change(data, action, p, user, now)
  audit(data, user, action, detail, now)
  data.version++
}

export function project(data, user, now = Date.now()) {
  const faculty = user.role === 'faculty'
  const students = data.students.filter(s => faculty || s.id === user.studentId)
  check(faculty || students.length === 1, 'No matching enrolment.', 403)
  const visible = row => faculty || row.sectionId === students[0].sectionId
  const base = { mode: data.mode, version: data.version, user, policy: data.policy,
    sections: data.sections.filter(s => faculty || s.id === students[0].sectionId),
    timetable: data.timetable.filter(visible), audit: faculty ? data.audit.slice(0, 250) : [] }
  return {
    ...base,
    students: faculty ? students : students.map(s => ({ ...s, channels: [] })),
    sessions: faculty ? data.sessions : data.sessions.filter(visible).map(s => ({
      ...s, marks: s.marks[user.studentId] ? { [user.studentId]: s.marks[user.studentId] } : {}
    })),
    notices: data.notices.filter(n => faculty || (user.role === 'guardian' &&
      n.studentId === user.studentId)).map(({ deliveries, ...n }) => ({
        ...n, ...(!faculty && { followup: null }),
        needsFollowUp: !n.acknowledgedAt && !n.followup && (['failed', 'unverified', 'partial'].includes(n.status)
          || now - Date.parse(n.createdAt) >= 2 * DAY)
      }))
  }
}
