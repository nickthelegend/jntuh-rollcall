import { blank, check, project, mutate, queue, shift, today } from './domain.js'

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
  return data
}

export function demoAction(data, action, p) {
  check(data.mode === 'demo', 'This feature is available only with sample records.', 403)
  if (action === 'reset') {
    const version = data.version + 1
    Object.assign(data, seed(), { version })
  } else if (action === 'switch') {
    check(['student', 'guardian', 'faculty'].includes(p.role), 'Choose a demo account.')
    const student = p.studentId ? data.students.find(s => s.id === p.studentId) : data.students[0]
    check(student, 'Unknown student.')
    data.user = p.role === 'faculty' ? faculty : { role: p.role, studentId: student.id,
      name: p.role === 'student' ? student.name : 'Guardian of ' + student.name }
    data.version++
  } else {
    mutate(data, action, p, data.user)
  }
  return project(data, data.user)
}
