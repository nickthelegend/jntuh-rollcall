// The same domain rules run in the browser-only sample and in the API.
// In campus mode only the API's identity, clock and judge results count.
export const sections = ['CSE Regular', 'CSE AIML', 'CSE Cyber Security', 'CSE IDMP', 'CSE IDP', 'IBP', 'IDDMP']
const events = ['paste', 'copy', 'cut', 'selection', 'blur', 'focus', 'hidden', 'visible',
  'fullscreen_exit', 'fullscreen_enter', 'shortcut', 'large_edit', 'warning']
const day = 86400000
const ist = 19800000
const dayNumber = t => Math.floor((t + ist) / day)
const iso = t => new Date(t).toISOString()
export class InputError extends Error {
  constructor(message, status = 400) { super(message); this.status = status }
}
export function check(value, message, status) {
  if (!value) throw new InputError(message, status)
}
const str = (s, label, limit, empty = false) => {
  check(typeof s === 'string' && (empty || s.trim().length > 0) && s.length <= limit,
    'Check ' + label + ' (up to ' + limit + ' characters).')
  return s
}
export function validateProblem(q, mode) {
  check(q && ['Easy', 'Medium', 'Hard'].includes(q.difficulty), 'Choose Easy, Medium or Hard.')
  const language = q.language || 'javascript'
  check(['javascript', 'python', 'c'].includes(language), 'Choose JavaScript, Python or C.')
  check(mode === 'campus' || language === 'javascript', 'Demo runs JavaScript only.')
  check(Array.isArray(q.tests) && q.tests.length && q.tests.length <= 8, 'Include 1 to 8 test cases.')
  const hidden = q.tests.findIndex(t => t?.hidden === true)
  check(hidden === -1 || mode === 'campus', 'Hidden cases require the campus runner.')
  check(hidden === -1 || (hidden > 0 && q.tests.slice(hidden).every(t => t?.hidden === true)),
    'Include a public example first, then put hidden tests at the end.')
  return {
    id: crypto.randomUUID(), title: str(q.title, 'problem title', 120).trim(),
    course: str(q.course, 'course', 100).trim(), difficulty: q.difficulty, language,
    description: str(q.description, 'description', 6000),
    starterCode: str(q.starterCode || '', 'starter code', 8000, true),
    tests: q.tests.map(t => ({
      ...(t?.hidden === true ? { hidden:true } : {}),
      input: str(t?.input, 'test input', 2000, true),
      expected: str(t?.expected, 'expected output', 2000, true)
    }))
  }
}
export function grade(outputs, tests, at, verified) {
  check(Array.isArray(outputs) && outputs.length === tests.length, 'Incomplete run.')
  const cases = tests.map(({ input, expected, hidden }, i) => {
    const actual = String(outputs[i]?.actual ?? '').slice(0, 2048)
    const error = String(outputs[i]?.error ?? '').slice(0, 500)
    return { input, expected, ...(hidden ? { hidden:true } : {}), actual: error || actual, passed: !error && actual.trim() === expected.trim() }
  })
  const error = outputs.find((o, i) => !tests[i].hidden && o?.error)?.error
  return { at, verified, cases, passed: cases.filter(c => c.passed).length, total: cases.length,
    ...(error ? { error: String(error).slice(0, 500) } : {}) }
}

// A practice posting creates a fresh attempt each calendar day in Hyderabad.
// Materialise only today, scheduled work and dates with activity.
function dailyAssignments(store, now) {
  const history = new Set(store.attempts.map(a => a.assignmentId))
  const result = []
  for (const a of store.assignments) {
    if (a.kind !== 'practice') { result.push(a); continue }
    const start = Date.parse(a.opensAt), end = Date.parse(a.dueAt)
    const activeDay = dayNumber(Math.max(start, Math.min(end - 1, now)))
    for (let n = dayNumber(start); n <= dayNumber(end - 1); n++) {
      const id = a.id + '@' + n
      if (n !== activeDay && !history.has(id)) continue
      const pool = a.problemIds || [a.problemId]
      const problemId = pool[(n - dayNumber(start)) % pool.length]
      const title = a.title || store.problems.find(p => p.id === problemId)?.title
      result.push({ ...a, id, problemId, title, opensAt: iso(Math.max(start, n * day - ist)),
        dueAt: iso(Math.min(end, (n + 1) * day - ist)) })
    }
  }
  return result
}

function maskCase(item) {
  if (!item.hidden) return item
  const placeholder = { hidden:true, input:'Hidden case', expected:'Withheld' }
  return 'passed' in item ? {...placeholder, actual:'Withheld', passed:item.passed} : placeholder
}

function maskResult(result) {
  return {...result, cases:result.cases.map(maskCase)}
}

export function view(store, ctx) {
  const { mode, me, examReady, now } = ctx
  const state = { mode, me, examReady, users: [], assignments: [], attempts: [], problems: [] }
  if (!me) return state
  const student = me.role === 'student'
  const inSection = item => me.role === 'coordinator' || item.section === me.section
  state.users = store.users.filter(u => inSection(u) && (!student || u.role !== 'student' || u.id === me.id))
  state.assignments = dailyAssignments(store, now).filter(inSection)
  const ids = new Set(state.assignments.map(a => a.id))
  state.attempts = store.attempts.filter(a => ids.has(a.assignmentId) && (!student || a.studentId === me.id))
  const attempts = new Set(state.attempts.map(a => a.assignmentId))
  const locked = new Set()
  const accessible = new Set()
  for (const a of state.assignments) {
    if (student && (now < Date.parse(a.opensAt) || (mode === 'campus' && a.kind === 'exam' &&
        (!examReady || !attempts.has(a.id) || now >= Date.parse(a.dueAt))))) {
      locked.add(a.problemId)
    } else accessible.add(a.problemId)
  }
  for (const p of store.problems) {
    if (!student || accessible.has(p.id)) state.problems.push(p)
    else if (locked.has(p.id)) state.problems.push({ ...p, locked: true, tests: [], description: '', starterCode: '' })
  }
  if (student && mode === 'campus') {
    const exams = new Set(state.assignments.filter(a => a.kind === 'exam' && locked.has(a.problemId)).map(a => a.id))
    state.problems = state.problems.map(p => ({...p, tests:p.tests.map(maskCase)}))
    state.attempts = state.attempts.map(a => exams.has(a.assignmentId) ?
      { ...a, code: '', runs: [] } : { ...a, runs:a.runs.map(maskResult) })
  }
  return state
}

function writableAttempt(store, state, ctx, data, action) {
  const assignment = state.assignments.find(a => a.id === data.assignmentId)
  check(ctx.me.role === 'student' && assignment, 'Choose an assigned task.', 403)
  check(ctx.now >= Date.parse(assignment.opensAt), 'This task has not opened.', 403)
  check(ctx.now < Date.parse(assignment.dueAt), 'The deadline has passed. Your last saved work is locked.', 409)
  check(assignment.kind !== 'exam' || ctx.examReady, 'Open the campus configuration in Safe Exam Browser.', 403)
  const problem = state.problems.find(q => q.id === assignment.problemId)
  check(problem && (action === 'start' || !problem.locked), 'Start the exam before editing.', 403)
  const previous = store.attempts.find(t => t.assignmentId === assignment.id && t.studentId === ctx.me.id)
  check(!previous?.submittedAt, 'Submitted work is locked.', 409)
  check(action === 'start' || previous || assignment.kind !== 'exam', 'Start this exam first.', 403)
  const initial = {
    id: assignment.id + ':' + ctx.me.id, assignmentId: assignment.id, studentId: ctx.me.id,
    code: problem.starterCode, status: 'started', comments: [], runs: [], events: []
  }
  return { assignment, problem:store.problems.find(p => p.id === problem.id), attempt: previous || initial }
}

export function runRequest(store, ctx, data) {
  check(ctx.me, 'Please sign in.', 401)
  const { problem } = writableAttempt(store, view(store, ctx), ctx, data, 'run')
  return { problem, code: str(data.code, 'code', 32000) }
}

// Updates return the exact records to persist. Mongo applies per-attempt version
// checks so simultaneous edits, feedback and submissions cannot overwrite each other.
export function mutate(store, ctx, action, data, outputs) {
  const { mode, me, now } = ctx
  check(me, 'Please sign in.', 401)
  const state = view(store, ctx)
  const staff = me.role === 'faculty' || me.role === 'coordinator'
  const at = iso(now)
  if (action === 'import') {
    check(staff, 'Staff only.', 403)
    check(Array.isArray(data.problems) && data.problems.length > 0 && data.problems.length <= 30,
      'Import 1 to 30 problems at a time.')
    const problems = data.problems.map(p => validateProblem(p, mode))
    store.problems.push(...problems)
    return { problems }
  }
  if (action === 'post') {
    check(staff, 'Staff only.', 403)
    const { problemId, kind, section } = data
    const pool = kind === 'practice' && Array.isArray(data.problemIds) ? data.problemIds : [problemId]
    const p = state.problems.find(p => p.id === problemId)
    check(p && pool[0] === p.id && pool.length <= 60 && pool.every(id => state.problems.some(x => x.id === id && x.course === p.course)), 'Choose up to 60 problems from one course.')
    check(sections.includes(section) && (me.role === 'coordinator' || me.section === section), 'Choose your assigned section.', 403)
    check(['exam', 'lab', 'practice'].includes(kind), 'Choose a task type.')
    const start = Date.parse(data.opensAt), end = Date.parse(data.dueAt)
    check(Number.isFinite(start) && Number.isFinite(end) && start < end && end > now &&
      end - start <= day * 366, 'Choose an opening time and a future deadline within one year.')
    check(mode !== 'campus' || !store.assignments.some(a => (a.problemIds || [a.problemId]).some(id => pool.includes(id)) && (kind === 'exam' || a.kind === 'exam')),
      'Exams require a newly imported problem. Keep exam questions separate from practice.', 409)
    const a = { id: crypto.randomUUID(), title: !data.title && kind === 'practice' ? '' : str(data.title || p.title, 'assignment title', 120).trim(),
      ...(kind === 'practice' ? { problemIds: pool } : {}),
      problemId, kind, section, opensAt: iso(start), dueAt: iso(end) }
    store.assignments.unshift(a)
    // Return the persisted ID, including when a practice series is projected as dated items.
    return { assignments: [a], result: { postedId: a.id } }
  }
  let next
  if (action === 'comment') {
    check(state.attempts.some(a => a.id === data.attemptId), 'Unknown attempt.', 403)
    // A student's post-deadline exam view omits code and runs. Only append
    // to the underlying record after establishing access via the scoped view.
    const attempt = store.attempts.find(a => a.id === data.attemptId)
    const task = state.assignments.find(a => a.id === attempt.assignmentId)
    check(task.kind !== 'exam' || now >= Date.parse(task.dueAt), 'Exam comments open after the deadline.', 403)
    check(attempt.comments.length < 100, 'Thread is full.')
    const note = { authorId: me.id, text: str(data.text, 'comment', 2000).trim(), at }
    next = { ...attempt, comments: [...attempt.comments, note] }
  } else {
    check(['start', 'event', 'run', 'submit', 'save'].includes(action), 'Unknown action.')
    const { assignment, problem, attempt } = writableAttempt(store, state, ctx, data, action)
    next = { ...attempt, updatedAt: at }
    if (action === 'start' && !attempt.updatedAt) {
      next.code = problem.starterCode
      next.events = [{ type: 'start', at, detail: assignment.kind === 'exam' && mode === 'campus' ?
        'Safe Exam Browser verified' : 'Opened task' }]
    }
    if (action === 'event') {
      check(events.includes(data.type), 'Unknown activity type.')
      const event = { at, type: data.type, detail: str(data.detail || '', 'activity detail', 160, true) }
      const initial = attempt.events[0]?.type === 'start' ? 1 : 0
      next.events = [...attempt.events.slice(0, initial), ...attempt.events.slice(initial).slice(-499), event]
    }
    if (['run', 'submit', 'save'].includes(action)) {
      next.code = str(data.code ?? attempt.code, 'code', 32000, action === 'save')
      if (action === 'save' && attempt.runs.length && next.code !== attempt.code) {
        next.changedSinceRun = true
      }
      if (action === 'run' || action === 'submit') {
        next.changedSinceRun = false
        const result = grade(outputs, problem.tests, at, mode === 'campus')
        next.runs = [...attempt.runs, result].slice(-25)
      }
      if (action === 'submit') {
        next.status = 'submitted'
        next.submittedAt = at
        next.events = [...attempt.events, { type: 'submit', at, detail: 'Submission locked' }]
      }
    }
  }
  const i = store.attempts.findIndex(a => a.id === next.id)
  if (i < 0) store.attempts.push(next)
  else store.attempts[i] = next
  return { attempts: [next], result: action === 'run' || action === 'submit' ? maskResult(next.runs.at(-1)) : undefined }
}
