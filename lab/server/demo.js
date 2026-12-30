// Original exercises for demonstration. No official syllabus or live student records.
import { grade, sections } from './domain.js'
const section = sections[0]
const starter = 'function solve(input) {\n  // Return your answer as a string.\n  \n}'
const q = (id, title, course, difficulty, description, tests, starterCode = starter) => ({
  id, title, course, language: 'javascript', difficulty, description, starterCode,
  tests: tests.map(([input, expected]) => ({ input, expected }))
})
const ds = 'Data Structures'
const algo = 'Algorithms'
const problems = [
  q('brackets', 'Balanced brackets', ds, 'Medium',
    'Given a string containing only the characters ( ) [ ] { }, determine whether the brackets are balanced.\n\nEach closing bracket must match the most recent unmatched opening bracket of the same type. Return YES if all brackets match in order, or NO otherwise.\n\nThe input contains between 1 and 10,000 characters.',
    [['([{}])', 'YES'], ['([)]', 'NO'], ['{}[]()', 'YES'], ['((', 'NO'], [']', 'NO']],
    "function solve(input) {\n  const stack = [];\n  const pairs = { ')': '(', ']': '[', '}': '{' };\n\n  for (const ch of input) {\n    // Match each closing bracket to the stack.\n    \n  }\n\n  return stack.length === 0 ? 'YES' : 'NO';\n}"),
  q('reverse', 'Reverse a queue', ds, 'Easy',
    'A queue is given as space-separated integers, front first. Return the queue in reverse order using a stack. Print one space between values.',
    [['3 1 2', '2 1 3'], ['4', '4'], ['-1 -2 0', '0 -2 -1']]),
  q('search', 'First occurrence', algo, 'Medium',
    'The first line is a sorted list of integers. The second line is a target. Return the first zero-based index of the target or -1 if absent. Aim for logarithmic time.',
    [['1 1 4 4 9\n4', '2'], ['1 2 3\n7', '-1'], ['5 5 5\n5', '0']]),
  q('leader', 'Array leaders', ds, 'Medium',
    'Given integers on a single line, return each integer that is strictly greater than every integer to its right. Include the final value. Keep the original order and separate results with spaces.',
    [['16 17 4 3 5 2', '17 5 2'], ['1 2 3', '3'], ['4 4 4', '4']]),
  q('pairs', 'Count inversions', algo, 'Hard',
    'Count index pairs (i, j) such that i < j and a[i] > a[j]. Input is one line of space-separated integers. Return the count. Can you do it using merge sort?',
    [['3 1 2', '2'], ['1 2 3 4', '0'], ['5 4 3 2 1', '10']]),
  q('unique', 'First unique character', ds, 'Easy',
    'Given a lowercase word, return the first character that occurs exactly once. Return -1 if every character repeats.',
    [['apple', 'a'], ['swiss', 'w'], ['abcabc', '-1']]),
  q('path', 'Staircase paths', algo, 'Medium',
    'You can take one or two steps at a time. Return the number of ways to reach the top of a staircase of N steps. Input is an integer between 1 and 40.',
    [['1', '1'], ['2', '2'], ['5', '8'], ['10', '89']])
]
const solution = problems[0].starterCode.replace(/\/\/ Match.+/,
  "if (pairs[ch]) {\n      if (stack.pop() !== pairs[ch]) return 'NO';\n    } else stack.push(ch);")
export function seed(now = Date.now()) {
  const instant = minutes => new Date(now + 60000 * minutes).toISOString()
  const users = [
    { id: 'student', name: 'Ananya Reddy', role: 'student', section },
    { id: 'faculty', name: 'Dr. Kavitha Rao', role: 'faculty', section },
    { id: 'coordinator', name: 'Prof. S. Prasad', role: 'coordinator', section },
    ...['Aditya Kumar','Meera Iyer','Rohan Das','Aisha Khan','Karthik Rao','Nitya Sharma',
      'Vihaan Singh','Pooja Nair','Rahul Reddy','Sneha Jain','Pranav Patel'].map((name, i) =>
      ({ name, id: 'student-' + (i + 2), role: 'student', section }))
  ]
  const assignments = [
    ['brackets', 'lab', 2], ['reverse', 'practice', 21], ['search', 'lab', 5],
    ['leader', 'exam', 1], ['pairs', 'lab', 8]
  ].map(([problemId, kind, days]) => ({
    id: kind + '-' + problemId, problemId, title: problems.find(p => p.id === problemId).title,
    ...(kind === 'practice' ? {problemIds: ['reverse', 'unique'], title: ''} : {}),
    kind, section, opensAt: instant(-120), dueAt: instant(1440 * days)
  }))
  const attempts = users.slice(3, 12).map(({ id: studentId }, i) => {
    const done = i % 3 === 0
    const at = instant(-3 * (i + 1))
    const code = done ? solution : problems[0].starterCode
    const events = [{ type: 'start', at: instant(-60), detail: 'Opened task' }]
    if (i === 2 || i === 5) events.push({ type: 'paste', at: instant(-45), detail: '62 characters' })
    if (i === 5) events.push({ type: 'hidden', at: instant(-32), detail: 'Tab hidden' })
    const runs = i === 4 ? [] : [grade(problems[0].tests.map(t =>
      ({ actual: done ? t.expected : 'YES' })), problems[0].tests, at, false)]
    return { id: 'lab-brackets:' + studentId, studentId, assignmentId: 'lab-brackets', code,
      status: done ? 'submitted' : 'started', updatedAt: at, ...(done ? {submittedAt: at} : {}),
      comments: i === 0 ? [{ authorId: 'faculty', text: 'Good use of an early return for unmatched pairs.', at: instant(-1) }] : [],
      runs, changedSinceRun: false, events }
  })
  return { users, assignments, attempts, problems: structuredClone(problems) }
}
