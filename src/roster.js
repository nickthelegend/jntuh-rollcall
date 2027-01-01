// Reads a class list pasted from a spreadsheet or saved as CSV. Rows it cannot read with
// confidence are reported, never guessed. A later feed from the university system can
// produce the same { roll, name, sectionId, guardian } rows and use the same import.
function cells(line, separator) {
  const row = []
  let value = '',
    quoted = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '"' && quoted && line[i + 1] === '"') {
      value += '"'
      i++
    } else if (c === '"' && (quoted || !value.trim())) quoted = !quoted
    else if (c === separator && !quoted) {
      row.push(value.trim())
      value = ''
    } else value += c
  }
  return [...row, value.trim()]
}

const guardianWord = /guardian|parent|father|mother/i
// A student's own phone or email must never be taken for the guardian's.
const columns = {
  verifiedAt: (c) => /verified/i.test(c),
  consentAt: (c) => /permission|consent/i.test(c),
  guardianEmail: (c) => guardianWord.test(c) && /e-?mail/i.test(c),
  guardianPhone: (c) => guardianWord.test(c) && /phone|mobile|whats ?app|contact|number/i.test(c),
  guardianName: (c) => /^\s*(guardian|parent|father|mother)('?s)?( name)?\s*$/i.test(c),
  roll: (c) => /\b(roll|hall ?ticket|h\.?t\.?|regd?|registration)\b/i.test(c) && !/\d/.test(c),
  section: (c) => /\b(section|branch)\b/i.test(c),
  name: (c) => /\bname\b/i.test(c) && !guardianWord.test(c)
}
export const templateTitles = [
  'Roll number',
  'Name',
  'Section',
  'Guardian name',
  'Guardian phone',
  'Guardian email',
  'Contact verified on',
  'Permission given on'
]

// Accepts 2026-07-01 and the Indian order 01/07/2026. Returns midnight on campus.
function day(value) {
  const iso = /^(\d{4})-(\d\d?)-(\d\d?)$/.exec(value),
    local = /^(\d\d?)[/.-](\d\d?)[/.-](\d{4})$/.exec(value)
  const [y, m, d] = iso ? iso.slice(1) : local ? local.slice(1).reverse() : []
  if (!y) return ''
  const date = [y, m.padStart(2, '0'), d.padStart(2, '0')].join('-')
  const check = new Date(date + 'T00:00:00Z')
  return Number.isFinite(+check) && check.toISOString().slice(0, 10) === date ? date + 'T00:00:00+05:30' : ''
}
function phone(value) {
  const digits = value.replace(/[\s().-]/g, '')
  if (/^\+[1-9]\d{7,14}$/.test(digits)) return digits
  // Spreadsheets drop the plus sign. Ten digits are read as an Indian mobile number.
  if (/^(91|0)?[6-9]\d{9}$/.test(digits)) return '+91' + digits.slice(-10)
  return ''
}
function readGuardian(row, now) {
  // Many class lists have a parent's name only. That is not a contact.
  if (!row.guardianPhone && !row.guardianEmail) return {}
  if (!row.guardianName) return { issue: 'No guardian name' }
  const contact = { name: row.guardianName, channels: [] }
  if (row.guardianPhone) {
    contact.phone = phone(row.guardianPhone)
    contact.channels.push('whatsapp')
    if (!contact.phone) return { issue: 'Check the guardian phone number' }
  }
  if (row.guardianEmail) {
    contact.email = row.guardianEmail
    contact.channels.push('email')
    if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(row.guardianEmail)) return { issue: 'Check the guardian email' }
  }
  contact.verifiedAt = day(row.verifiedAt || '')
  contact.consentAt = day(row.consentAt || '')
  if (!contact.verifiedAt || !contact.consentAt) return { issue: 'Add verification and permission dates, like 01/07/2026' }
  if ([contact.verifiedAt, contact.consentAt].some((d) => Date.parse(d) > now))
    return { issue: 'A verification or permission date is in the future' }
  return { guardian: contact }
}

export function parseRoster(text, sections = [], now = Date.now()) {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line, i) => ({ line: i + 1, text: line }))
    .filter((row) => row.text.replace(/[,;\t"]/g, '').trim())
  if (!lines.length) return []
  const separator = ['\t', ',', ';'].find((s) => lines[0].text.includes(s)) || ','
  const rows = lines.map((row) => ({ line: row.line, cells: cells(row.text, separator) }))
  const titles = rows[0].cells
  const at = {}
  let repeated = ''
  titles.forEach((title, i) => {
    const key = Object.keys(columns).find((k) => columns[k](title))
    if (key && key in at) repeated = title
    else if (key) at[key] = i
  })
  const headed = 'roll' in at && 'name' in at
  const seen = new Set()
  return (headed ? rows.slice(1) : rows).map(({ line, cells: row }) => {
    // Without titles, ignore serial numbers and expect one roll number and one name.
    const rolls = headed ? [row[at.roll]] : row.filter((c) => /\d/.test(c) && c.length >= 4)
    const names = headed ? [row[at.name]] : row.filter((c) => /\p{L}/u.test(c) && !/\d/.test(c))
    const roll = (rolls[0] || '').toUpperCase(),
      name = names[0] || ''
    const value = (key) => (headed && key in at ? row[at[key]] || '' : '')
    const wanted = value('section').toLowerCase()
    const matching = sections.filter((s) => [s.name, s.id].some((x) => x.toLowerCase() === wanted))
    const { guardian, issue: contactIssue } = readGuardian(
      Object.fromEntries(Object.keys(columns).map((key) => [key, value(key)])),
      now
    )
    let issue = ''
    if (headed && repeated) issue = 'Two columns look like “' + repeated + '”. Keep one.'
    else if (rolls.length > 1 || names.length > 1 || (headed && row.length > titles.length))
      issue = 'Unclear columns. Add a “Roll number, Name” title row.'
    else if (!roll) issue = 'No roll number'
    else if (/^\d+(\.\d+)?E\+\d+$/.test(roll)) issue = 'The spreadsheet shortened this number. Format the column as text.'
    else if (!name) issue = 'No name'
    else if (roll.length > 32 || name.length > 80) issue = 'Roll number or name is too long'
    else if (seen.has(roll)) issue = 'Listed twice'
    else if (wanted && matching.length !== 1)
      issue = matching.length ? 'More than one section has this name' : 'Unknown section'
    else if (contactIssue) issue = contactIssue
    seen.add(roll)
    return {
      line,
      roll,
      name,
      issue,
      ...(wanted && matching.length === 1 && { sectionId: matching[0].id }),
      ...(guardian && { guardian })
    }
  })
}
