// Shared by the browser demo, campus API and the offline scheduler.
// No credentials, contact addresses or network access belong in this module.
const DAY = 86_400_000
const MARKS = ['present', 'late', 'absent', 'excused', 'duty']
export const EVENT_TYPES = ['hackathon', 'sports', 'placement', 'other']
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
// Removed students and ended periods stay in the register so that earlier marks,
// notices and the activity log still resolve, and their IDs are never reused.
export const isEnrolled = student => !student.removedAt
export const isRunning = slot => slot.until === undefined
const hasMarks = session => Object.keys(session.marks).length > 0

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
    if (slot.sectionId !== sectionId || slot.day !== day || bySlot.has(slot.id) ||
        (!isRunning(slot) && date >= slot.until)) continue
    bySlot.set(slot.id, {
      ...slot, date, slotId: slot.id, id: slot.id + '_' + date, marks: {}, cancelled: false
    })
  }
  return [...bySlot.values()].sort((a, b) => a.start.localeCompare(b.start))
}

export const eventsOf = (view, studentId) =>
  (view.events ?? []).filter(e => !e.removedAt && e.studentIds.includes(studentId))
export const onDuty = (view, studentId, date) =>
  eventsOf(view, studentId).some(e => e.from <= date && date <= e.to)

// Classes missed for approved events. They never change the percentage. The
// department decides separately whether to give credit for them.
export function dutyTally(view, studentId) {
  const events = eventsOf(view, studentId)
  const missed = view.sessions.filter(s => !s.cancelled && s.marks[studentId] === 'duty').map(s => s.date)
  return {
    total: missed.length,
    events: events.map(e => ({ ...e, missed: missed.filter(d => e.from <= d && d <= e.to).length }))
  }
}

// Late counts as attendance. Absences alone reduce the rate. Exemptions,
// cancellations and sessions held before enrolment never change the denominator.
export function stats(view, studentId, subject, from = '', to = '9999-12-31') {
  const result = { held: 0, present: 0, absent: 0, late: 0, excused: 0, duty: 0, percent: null }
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
    students: [], timetable: [], sessions: [], notices: [], audit: [], events: [], reviewed: [],
    policy: { threshold: 75, weekly: true, monthly: true, daily: true, alertTime: '17:00' }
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
function audit(data, user, action, detail, now, label) {
  data.audit.unshift({ at: new Date(now).toISOString(), action, actor: user.name, detail,
    ...(label && { label }),
    ...(user.username ? { username: user.username } : {}) })
}
function slot(data, p, now) {
  const section = find(data.sections, p.sectionId, 'section')
  check(Number.isInteger(p.day) && p.day >= 1 && p.day <= 7, 'Choose a weekday.')
  const existing = p.id ? find(data.timetable, p.id, 'period') : null
  check(!existing || existing.sectionId === section.id, 'Cannot transfer a period between sections.')
  check(!existing || isRunning(existing), 'This period was removed from the timetable.')
  const id = existing?.id ?? 'slot' + (data.timetable.length + 1)
  const row = { id, sectionId: section.id, day: p.day, ...slotFields(p) }
  collision(data.timetable.filter(s => isRunning(s) && s.id !== id && s.day === row.day), row)
  // A recurring change never rewrites a recorded session or override.
  collision(data.sessions.filter(s => s.slotId !== id && weekday(s.date) === row.day &&
    s.date >= today(now) && !data.sessions.some(ex => ex.slotId === id && ex.date === s.date)), row)
  if (existing) Object.assign(existing, row)
  else data.timetable.push(row)
  return section.name + ' · ' + row.subject + ' · ' + row.start
}
// Ends the series from today. Saved registers and earlier dates are kept. A period
// that never had a register was a mistake, so it disappears from every date.
function unslot(data, p, now) {
  const period = find(data.timetable, p.id, 'period')
  check(isRunning(period), 'This period was already removed.')
  const date = today(now)
  const recorded = data.sessions.some(s => s.slotId === period.id && hasMarks(s))
  period.until = recorded ? date : ''
  data.sessions = data.sessions.filter(s => s.slotId !== period.id || hasMarks(s) || s.date < period.until)
  const section = find(data.sections, period.sectionId, 'section')
  return section.name + ' · ' + period.subject + ' · ' + period.start
}

function rosterFields(input) {
  const roll = field(input?.roll, 'roll number', 32).toUpperCase()
  return { roll, name: field(input.name, 'student name') }
}
// Earlier marks stay in the old section's registers and still count. "past" tells
// storage which other sections hold this student's history.
function place(student, sectionId) {
  if (student.sectionId === sectionId) return
  student.past = [...new Set([...(student.past ?? []), student.sectionId])].filter(id => id !== sectionId)
  student.sectionId = sectionId
}
function enroll(data, sectionId, input, now) {
  const { roll, name } = rosterFields(input)
  const previous = data.students.find(s => s.roll === roll)
  check(!previous || !isEnrolled(previous), 'This roll number is already enrolled.')
  if (!previous) {
    const id = 's' + (data.students.length + 1)
    data.students.push({ id, sectionId, name, roll, channels: [], enrolledAt: today(now) })
    return roll
  }
  place(previous, sectionId)
  Object.assign(previous, { name, enrolledAt: today(now) })
  delete previous.removedAt
  return roll
}
function importRoster(data, p, now) {
  const { id: sectionId, name } = find(data.sections, p.sectionId, 'section')
  check(Array.isArray(p.students) && p.students.length && p.students.length <= 300,
    'Import between 1 and 300 students at a time.')
  check(p.update === undefined || typeof p.update === 'boolean', 'Choose whether to update existing students.')
  const seen = new Set()
  let count = 0, updated = 0
  for (const [i, entry] of p.students.entries()) {
    try {
      const { roll, name } = rosterFields(entry)
      const target = find(data.sections, entry.sectionId ?? sectionId, 'section').id
      check(!seen.has(roll), roll + ' is listed twice.')
      seen.add(roll)
      const existing = data.students.find(s => s.roll === roll)
      if (existing && isEnrolled(existing)) {
        if (!p.update) {
          check(existing.sectionId === target, roll + ' is enrolled in another section.')
          continue
        }
        if (existing.name === name && existing.sectionId === target && !entry.guardian) continue
        existing.name = name
        place(existing, target)
        updated++
        continue
      }
      enroll(data, target, entry, now)
      count++
    } catch (error) {
      if (error instanceof InputError) error.message = 'Student ' + (i + 1) + ': ' + error.message
      throw error
    }
  }
  check(count || updated, 'Everyone on this list is already enrolled.')
  return name + ' · ' + count + ' added · ' + updated + ' updated'
}
function editStudent(data, p) {
  const student = find(data.students, p.id, 'student')
  check(isEnrolled(student), 'This student was removed.')
  const { roll, name } = rosterFields(p)
  check(!data.students.some(s => s.id !== student.id && s.roll === roll), 'This roll number is already in use.')
  const section = find(data.sections, p.sectionId ?? student.sectionId, 'section')
  const describe = () => [student.roll, student.name,
    data.sections.find(s => s.id === student.sectionId)?.name].join(' ')
  const before = describe()
  Object.assign(student, { roll, name })
  place(student, section.id)
  check(before !== describe(), 'Nothing has changed.')
  return before + ' → ' + describe()
}
function unenroll(data, p, now) {
  const student = find(data.students, p.id, 'student')
  check(isEnrolled(student), 'This student was already removed.')
  student.removedAt = today(now)
  student.channels = []
  // Closing the notices also stops any reminder the worker has not sent yet.
  for (const notice of data.notices) {
    if (notice.studentId !== student.id || notice.acknowledgedAt || notice.followup) continue
    notice.followup = { at: new Date(now).toISOString(), note: 'Closed when the student was removed.' }
    notice.status = 'followed-up'
  }
  return student.roll + ' · ' + student.name
}
function dates(p) {
  weekday(p.from)
  weekday(p.to)
  check(p.from <= p.to && shift(p.from, 60) >= p.to, 'Choose an end date within 60 days of the start.')
}
// Turns absences on event days into "on duty", or back when an event is removed.
// Marks of present or late are what the lecturer saw, so they never change.
function remark(data, studentIds, from, to, now) {
  let count = 0
  for (const session of data.sessions) {
    if (session.date < from || session.date > to) continue
    for (const id of studentIds) {
      const covered = onDuty(data, id, session.date)
      if (session.marks[id] !== (covered ? 'absent' : 'duty')) continue
      session.marks[id] = covered ? 'duty' : 'absent'
      session.recordedAt = new Date(now).toISOString()
      count++
    }
  }
  return count
}
function addEvent(data, p, user, now) {
  const section = find(data.sections, p.sectionId, 'section')
  check(EVENT_TYPES.includes(p.type), 'Choose the type of event.')
  const title = field(p.title, 'event name', 120)
  dates(p)
  check(Array.isArray(p.studentIds) && p.studentIds.length && new Set(p.studentIds).size === p.studentIds.length &&
    p.studentIds.every(id => data.students.some(s => s.id === id && s.sectionId === section.id && isEnrolled(s))),
    'Select students from this section.')
  const events = data.events ??= []
  events.push({ id: 'event' + (events.length + 1), sectionId: section.id, type: p.type, title,
    from: p.from, to: p.to, studentIds: [...p.studentIds], by: user.name, createdAt: new Date(now).toISOString() })
  const changed = remark(data, p.studentIds, p.from, p.to, now)
  const rolls = p.studentIds.map(id => data.students.find(s => s.id === id).roll).join(', ')
  return [section.name, title, p.from + ' to ' + p.to, rolls, changed + ' absences moved to on duty'].join(' · ')
}
function removeEvent(data, p, now) {
  const event = find(data.events ?? [], p.id, 'event')
  check(!event.removedAt, 'This event was already removed.')
  event.removedAt = new Date(now).toISOString()
  const changed = remark(data, event.studentIds, event.from, event.to, now)
  return event.title + ' · ' + changed + ' classes returned to absent'
}
function review(data, p, now) {
  const [, kind, subject, date] = /^(left|drop|register)_(\w{1,40})_(\d{4}-\d\d-\d\d)$/.exec(p.id) ?? []
  check(kind, 'Unknown pattern.')
  // Old patterns are no longer shown, so their review marks can go.
  data.reviewed = [...new Set([...(data.reviewed ?? []), p.id])].filter(id => id.slice(-10) >= shift(today(now), -60))
  const student = data.students.find(s => s.id === subject)
  const slot = data.timetable.find(s => s.id === subject)
  return [student ? student.roll + ' ' + student.name : slot?.subject, date].filter(Boolean).join(' · ')
}
function record(data, action, p, now) {
  const period = find(data.timetable, p.slotId, 'period')
  const section = find(data.sections, period.sectionId, 'section')
  const row = schedule(data, period.sectionId, p.date).find(s => s.slotId === period.id)
  check(row, 'That period does not meet on this date.')
  const detail = [section.name, p.date, row.start, row.subject]
  const existing = data.sessions.findIndex(s => s.id === row.id)
  const marked = hasMarks(row)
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
    check(p.seen === undefined || p.seen === (row.recordedAt ?? null),
      'Someone else saved this register. Refresh and review it before saving.', 409)
    // A correction keeps the original class, including students who left since.
    const students = data.students.filter(s => marked ? Object.hasOwn(row.marks, s.id) :
      s.sectionId === section.id && isEnrolled(s) && (!s.enrolledAt || s.enrolledAt <= p.date))
    check(students.length, 'Enrol students before marking this class.')
    check(p.marks && typeof p.marks === 'object' && !Array.isArray(p.marks) &&
      Object.keys(p.marks).length === students.length && students.every(s => MARKS.includes(p.marks[s.id])),
      'Mark everyone enrolled in this session before saving.')
    const uncovered = students.find(s => p.marks[s.id] === 'duty' && !onDuty(data, s.id, p.date))
    check(!uncovered, 'Record the event for ' + uncovered?.name + ' before marking them on duty.')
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
    const absent = data.students.filter(s => s.sectionId === section.id && isEnrolled(s) &&
      row.marks[s.id] === 'absent').map(s => s.id)
    if (absent.length && data.policy.daily !== false) {
      queue(data, 'threshold', section.id, absent, now, false, p.date)
    }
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

// Daily alerts wait until this time, so that corrections made during the day count.
export const alertAt = (policy, now) =>
  Date.parse(today(now) + 'T' + (policy.alertTime ?? '17:00') + ':00+05:30')

// "absentOn" marks an automatic daily alert, raised by an absence on that date.
export function queue(data, kind, sectionId, studentIds, now, closed = false, absentOn) {
  check(['threshold', 'weekly', 'monthly'].includes(kind), 'Choose a valid report type.')
  find(data.sections, sectionId, 'section')
  const roster = data.students.filter(s => s.sectionId === sectionId && isEnrolled(s))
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
    const issued = data.notices.find(n => n.id === id)
    if (issued && issued.status !== 'unverified') {
      // A second absence on the same day updates an alert that has not left yet.
      if (absentOn && issued.absentOn && issued.status === 'queued' &&
          issued.deliveries.every(d => !d.attempts)) Object.assign(issued, { percent, held, present, absentOn })
      continue
    }
    if (issued) {
      if (!channels.length) continue
      data.notices = data.notices.filter(n => n.id !== id)
    }
    // A scheduled catch-up should not send another low alert after a run
    // of present marks. A newly verified guardian can still receive a reminder.
    if (closed && kind === 'threshold' && data.notices.some(n =>
      n.studentId === studentId && n.kind === kind && n.held - n.present >= held - present &&
      (n.status !== 'unverified' || !channels.length))) continue
    // WhatsApp carries low attendance alerts only. Summaries use the other channels,
    // and stay in the portal inbox when there are none.
    const outbound = channels.filter(channel => kind === 'threshold' || channel !== 'whatsapp')
    const status = !channels.length ? 'unverified' : data.mode === 'demo' ? 'simulated'
      : outbound.length ? 'queued' : 'portal'
    data.notices.unshift({
      id, studentId, kind, from, to, percent, held, present, threshold: data.policy.threshold,
      createdAt: new Date(now).toISOString(), channels: outbound, status,
      acknowledgedAt: null, followup: null,
      ...(absentOn && { absentOn }),
      ...(absentOn && alertAt(data.policy, now) > now &&
        { notBefore: new Date(alertAt(data.policy, now)).toISOString() }),
      ...(status === 'queued' && { deliveries: outbound.map(channel => ({ channel, attempts: 0, status: 'pending' })) })
    })
    count++
  }
  return count
}

export function scheduleNotices(data, now = Date.now(), sections = data.sections) {
  let count = 0
  for (const section of sections) {
    for (const kind of ['threshold', 'weekly', 'monthly']) {
      if (data.policy[kind === 'threshold' ? 'daily' : kind] === false) continue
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
      return enroll(data, sectionId, p, now) + ' · ' + sectionId
    }
    case 'import': return importRoster(data, p, now)
    case 'student': return editStudent(data, p)
    case 'unenroll': return unenroll(data, p, now)
    case 'event': return addEvent(data, p, user, now)
    case 'unevent': return removeEvent(data, p, now)
    case 'review': return review(data, p, now)
    case 'slot': return slot(data, p, now)
    case 'unslot': return unslot(data, p, now)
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
      const daily = p.daily ?? data.policy.daily ?? true
      const alertTime = p.alertTime ?? data.policy.alertTime ?? '17:00'
      check(typeof daily === 'boolean' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(alertTime), 'Choose a time for daily alerts.')
      data.policy = { threshold: p.threshold, weekly: p.weekly, monthly: p.monthly, daily, alertTime }
      return p.threshold + '% · daily ' + (daily ? alertTime : 'off') + ' · weekly ' + p.weekly + ' · monthly ' + p.monthly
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

// Saving a register must not invalidate forms open in other classrooms. These
// actions carry their own checks, and everything else counts as a setup change.
export const ROUTINE = ['mark', 'ack', 'followup', 'notify', 'event', 'unevent', 'review']

function noticeLabel(data, id) {
  const notice = data.notices.find(n => n.id === id)
  const student = data.students.find(s => s.id === notice?.studentId)
  const section = data.sections.find(s => s.id === student?.sectionId)
  return notice && { student: student?.name, section: section?.name, kind: notice.kind, percent: notice.percent }
}

// Operates on an unpublished snapshot. The caller saves with a version check.
export function mutate(data, action, p, user, now = Date.now()) {
  check(p && typeof p === 'object' && !Array.isArray(p), 'Invalid request.')
  const detail = change(data, action, p, user, now)
  audit(data, user, action, detail, now, ['ack', 'followup'].includes(action) && noticeLabel(data, p.id))
  data.version++
  if (!ROUTINE.includes(action)) data.setup = (data.setup ?? 0) + 1
}

// With "only", faculty receive one section. A whole department would be slow to
// send after every change and to hold on a phone.
export function project(data, user, now = Date.now(), only) {
  const faculty = user.role === 'faculty'
  const students = data.students.filter(s => faculty
    ? !only || s.sectionId === only || s.past?.includes(only)
    : s.id === user.studentId && isEnrolled(s))
  check(faculty || students.length === 1, 'No matching enrolment.', 403)
  const all = faculty && !only
  const sectionId = only ?? students[0]?.sectionId
  const people = new Set(students.filter(s => s.sectionId === sectionId).map(s => s.id))
  const events = (data.events ?? []).filter(e => !e.removedAt)
  const sessions = all ? data.sessions : data.sessions.flatMap(s => {
    if (faculty && s.sectionId === only) return [s]
    const marks = Object.fromEntries(Object.entries(s.marks).filter(([id]) => people.has(id)))
    return s.sectionId === sectionId || Object.keys(marks).length ? [{ ...s, marks }] : []
  })
  return {
    mode: data.mode, user, policy: data.policy,
    // Campus forms depend on setup changes only. A demo has a single user.
    version: data.mode === 'campus' ? data.setup ?? 0 : data.version,
    ...(only && { viewing: only }),
    sections: data.sections.filter(s => faculty || s.id === sectionId),
    timetable: data.timetable.filter(s => all || s.sectionId === sectionId),
    audit: faculty ? data.audit.slice(0, 250) : [],
    students: faculty ? students : students.map(({ past, ...s }) => ({ ...s, channels: [] })),
    sessions,
    events: all ? events : events.filter(e => e.studentIds.some(id => people.has(id)) ||
      (faculty && e.sectionId === only)).map(e => faculty ? e : { ...e, by: undefined, studentIds: [user.studentId] }),
    reviewed: faculty ? data.reviewed ?? [] : [],
    notices: data.notices.filter(n => all || (faculty ? people.has(n.studentId) :
      user.role === 'guardian' && n.studentId === user.studentId)).map(({ deliveries, ...n }) => ({
        ...n, ...(!faculty && { followup: null }),
        // Provider receipt numbers stay on the server.
        ...(faculty && deliveries && { deliveries: deliveries.map(({ channel, status, sentAt, deliveredAt, readAt }) =>
          ({ channel, status, sentAt, deliveredAt, readAt })) }),
        needsFollowUp: !n.acknowledgedAt && !n.followup && (['failed', 'unverified', 'partial'].includes(n.status)
          || now - Date.parse(n.createdAt) >= 2 * DAY)
      }))
  }
}
