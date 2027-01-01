// Finds attendance patterns worth a second look. It runs in the lecturer's browser on
// the section already loaded, so it costs the server nothing. A flag is a prompt to
// check, never proof, and it does not change any record.
//
// Clear rules decide what is flagged. A small logistic regression, trained on this
// section's own registers, estimates how likely each absence was. It only decides which
// flags to show first: an absence nobody would expect outranks an ordinary one.
import { isEnrolled, shift } from './domain.js'

const ATTENDED = ['present', 'late']
const WINDOW = 7
const MIN_SAMPLES = 300
const logit = p => Math.log(p / (1 - p))
const sigmoid = z => 1 / (1 + Math.exp(-z))
const outcome = mark => mark === 'absent' ? 1 : ATTENDED.includes(mark) ? 0 : null

// Each row describes one mark using only what was known before it, plus how many of
// the student's classmates missed the same class.
function samples(sessions) {
  const people = new Map()
  const rows = []
  let seen = 20, missed = 3
  for (const session of sessions) {
    const marks = Object.entries(session.marks).filter(([, mark]) => outcome(mark) !== null)
    const absent = marks.filter(([, mark]) => mark === 'absent').length
    const base = missed / seen
    for (const [id, mark] of marks) {
      const label = outcome(mark)
      const person = people.get(id) ?? { n: 0, absent: 0, subjects: {} }
      people.set(id, person)
      const subject = person.subjects[session.subject] ??= { n: 0, absent: 0 }
      const usual = (person.absent + 5 * base) / (person.n + 5)
      const inSubject = (subject.absent + 5 * usual) / (subject.n + 5)
      const classmates = (absent - label + 5 * base) / (marks.length - 1 + 5)
      const earlier = person.day === session.date ? person.last : null
      rows.push({ id, session, label, x: [1, logit(usual), logit(inSubject) - logit(usual),
        logit(classmates) - logit(base), +(earlier === 1), +(earlier === 0)] })
      person.n++
      person.absent += label
      subject.n++
      subject.absent += label
      person.day = session.date
      person.last = label
    }
    seen += marks.length
    missed += absent
  }
  return rows
}

// Stochastic gradient descent with per-weight step sizes. The order is fixed, so the
// same registers always give the same result.
function train(rows) {
  const weights = [0, 1, 0, 0, 0, 0]
  const history = weights.map(() => 1)
  if (rows.length < MIN_SAMPLES) return weights
  for (let epoch = 0; epoch < 4; epoch++) {
    for (let k = 0; k < rows.length; k++) {
      // Stepping by a large prime mixes early and late registers.
      const { x, label } = rows[(k * 7919 + epoch) % rows.length]
      const error = predict(weights, x) - label
      for (let i = 0; i < x.length; i++) {
        const slope = error * x[i]
        history[i] += slope * slope
        weights[i] -= 0.15 * slope / Math.sqrt(history[i])
      }
    }
  }
  return weights
}
const predict = (weights, x) => sigmoid(x.reduce((sum, value, i) => sum + value * weights[i], 0))

// Chance of attending k or fewer of n classes at a usual rate of p.
function tail(k, n, p) {
  let term = (1 - p) ** n, sum = term
  for (let i = 1; i <= k; i++) {
    term *= (n - i + 1) / i * p / (1 - p)
    sum += term
  }
  return sum
}

export function detect(view, sectionId, date) {
  const roster = new Map(view.students.filter(s => s.sectionId === sectionId && isEnrolled(s)).map(s => [s.id, s]))
  const sessions = view.sessions
    .filter(s => s.sectionId === sectionId && !s.cancelled && s.date <= date && Object.keys(s.marks).length)
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))
  const from = shift(date, 1 - WINDOW)
  const rows = samples(sessions)
  const weights = train(rows)
  const reviewed = new Set(view.reviewed)
  const flags = []

  // Attended a class, then missed a later one on the same day.
  const days = new Map()
  for (const row of rows) {
    if (row.session.date < from || !roster.has(row.id)) continue
    const key = row.id + ' ' + row.session.date
    days.set(key, [...(days.get(key) ?? []), row])
  }
  for (const day of days.values()) {
    const first = day.findIndex(row => row.label === 0)
    const missed = first < 0 ? [] : day.slice(first).filter(row => row.label === 1)
    if (!missed.length) continue
    const { id, session } = day[0]
    const chance = Math.min(...missed.map(row => predict(weights, row.x)))
    flags.push({
      id: ['left', id, session.date].join('_'), kind: 'left', studentId: id, date: session.date, chance,
      score: 1 - chance,
      periods: day.map(row => ({ start: row.session.start, subject: row.session.subject, absent: row.label === 1 }))
    })
  }

  // Ten recent classes far below the student's own earlier rate.
  const byStudent = Map.groupBy(rows, row => row.id)
  for (const id of roster.keys()) {
    const marks = byStudent.get(id) ?? []
    if (marks.length < 25 || marks.at(-1).session.date < from) continue
    const recent = marks.slice(-10), before = marks.slice(0, -10)
    const attended = list => list.filter(row => row.label === 0).length
    const usual = (attended(before) + 1) / (before.length + 2)
    const count = attended(recent)
    const chance = tail(count, 10, usual)
    if (chance >= 0.005) continue
    const last = marks.at(-1).session.date
    // One flag a week, dated on its Monday, so a reviewed one does not return daily.
    const monday = shift(last, 1 - (new Date(last).getUTCDay() || 7))
    flags.push({ id: ['drop', id, monday].join('_'), kind: 'drop', studentId: id, date: last, chance,
      score: 1 + (1 - chance), count, usual: Math.round(usual * 100) })
  }

  // A register far from the section's usual turnout may be the wrong class or date.
  const turnout = sessions.map(session => {
    const marks = Object.values(session.marks).map(outcome).filter(value => value !== null)
    return { session, n: marks.length, present: marks.filter(value => value === 0).length }
  }).filter(t => t.n >= 8)
  for (const [i, { session, n, present }] of turnout.entries()) {
    if (i < 8 || session.date < from) continue
    const earlier = turnout.slice(Math.max(0, i - 40), i).map(t => t.present / t.n).sort((a, b) => a - b)
    const usual = earlier[earlier.length >> 1]
    // Compare with how much turnout normally varies, allowing for class size.
    const spread = earlier.map(rate => Math.abs(rate - usual)).sort((a, b) => a - b)[earlier.length >> 1] * 1.5
    const limit = Math.max(0.25, 4 * spread, 4 * Math.sqrt(usual * (1 - usual) / n))
    if (Math.abs(present / n - usual) <= limit) continue
    flags.push({ id: ['register', session.slotId, session.date].join('_'), kind: 'register', date: session.date,
      score: 3, present, held: n, usual: Math.round(usual * n), subject: session.subject, start: session.start })
  }
  return flags.filter(flag => !reviewed.has(flag.id))
    .sort((a, b) => Math.floor(b.score) - Math.floor(a.score) || b.date.localeCompare(a.date) || b.score - a.score)
}
