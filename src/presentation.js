// Counts, never a rounded percentage, decide whether a target is reached.
export function targetAdvice({ held, present }, threshold) {
  if (!held) return 'No counted classes yet.'
  const deficit = threshold * held - 100 * present
  if (deficit <= 0) return 'Attendance meets the ' + threshold + '% target.'
  if (threshold === 100) return 'A recorded absence prevents a 100% result this term.'
  const count = Math.ceil(deficit / (100 - threshold))
  return 'Attend the next ' + (count === 1 ? 'class' : count + ' classes') + ' to reach ' + threshold + '%.'
}

export const kinds = { threshold: 'Low attendance', weekly: 'Weekly summary', monthly: 'Monthly summary' }

export const channelNames = { email: 'Email', sms: 'SMS', whatsapp: 'WhatsApp' }

export const markNames = {
  present: 'Present',
  absent: 'Absent',
  late: 'Late',
  excused: 'Excused',
  duty: 'On duty'
}
export const eventNames = { hackathon: 'Hackathon', sports: 'Sports', placement: 'Placement', other: 'Other' }

// University roll numbers have a fixed length and continue from 99 to A0, so plain
// character order is right where "natural" number sorting would not be.
const byRoll = (a, b) => (a.roll < b.roll ? -1 : a.roll > b.roll ? 1 : 0)
export const sortNames = { roll: 'Roll number', name: 'Name', rate: 'Lowest attendance' }
export function sortStudents(students, order) {
  const compare = {
    roll: byRoll,
    name: (a, b) => a.name.localeCompare(b.name) || byRoll(a, b),
    rate: (a, b) => (a.stats.percent ?? 101) - (b.stats.percent ?? 101) || byRoll(a, b)
  }[order]
  return [...students].sort(compare)
}

export function toCsv(rows) {
  const cell = (value) => {
    let text = String(value ?? '')
    // Stops a spreadsheet from running a name that starts like a formula.
    if (/^[=+\-@\t\r]/.test(text)) text = "'" + text
    return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text
  }
  return '\uFEFF' + rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n'
}
export function downloadCsv(name, rows) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv' }))
  link.download = name.replace(/[^\w-]+/g, '-').toLowerCase() + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

export const activityLabels = {
  ack: 'Receipt confirmed',
  followup: 'Follow-up recorded',
  mark: 'Register saved',
  exception: 'Class updated',
  notify: 'Reports created',
  policy: 'Settings updated',
  suppressed: 'Reminder cancelled',
  section: 'Section created',
  slot: 'Timetable updated',
  enroll: 'Student enrolled',
  import: 'Class list imported',
  student: 'Student details changed',
  unenroll: 'Student removed',
  unslot: 'Class removed from timetable',
  provision: 'Login updated',
  event: 'Event recorded',
  unevent: 'Event removed',
  review: 'Pattern checked'
}

// Preserve audit entries as written and resolve IDs only in the authorised faculty view.
export function activityDetail(entry, v) {
  if (!['ack', 'followup', 'suppressed'].includes(entry.action)) return entry.detail
  const [id, ...note] = entry.detail.split(' · ')
  if (entry.label) {
    const { student, section, kind, percent } = entry.label
    return [student, section, kinds[kind], percent + '%', ...note].filter(Boolean).join(' · ')
  }
  const notice = v.notices.find((n) => n.id === id)
  if (!notice) return note.join(' · ') || 'Archived guardian notice'
  const student = v.students.find((s) => s.id === notice.studentId)
  const section = v.sections.find((s) => s.id === student?.sectionId)
  return [student?.name, section?.name, kinds[notice.kind], notice.percent + '%', ...note]
    .filter(Boolean)
    .join(' · ')
}

export function newestFirst(notices) {
  return [...notices].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
}
