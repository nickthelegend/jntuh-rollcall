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
  enroll: 'Student enrolled'
}

// Preserve audit entries as written and resolve IDs only in the authorised faculty view.
export function activityDetail(entry, v) {
  if (!['ack', 'followup', 'suppressed'].includes(entry.action)) return entry.detail
  const [id, ...note] = entry.detail.split(' · ')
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
