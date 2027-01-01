import React, { useRef, useState } from 'react'
import { Upload, KeyRound, Download } from 'lucide-react'
import { isEnrolled, today } from '../server/domain.js'
import { Person, Empty } from './common.jsx'
import { channelNames, downloadCsv } from './presentation.js'
import { parseRoster, templateTitles } from './roster.js'

const plural = (n) => n + (n === 1 ? ' student' : ' students')

// What saving one row would do. Contact details are never sent to the browser, so a
// row with a guardian always counts as a replacement.
function plan(row, known, section, sections, update) {
  if (row.issue) return row
  const existing = known.get(row.roll)
  const target = row.sectionId || section.id
  const guardian = row.guardian ? ['Guardian contact'] : []
  if (!existing) return { ...row, add: true, notes: ['New', ...guardian] }
  if (!update)
    return existing.sectionId === target ? { ...row, skip: true } : { ...row, issue: 'Enrolled in another section' }
  const name = (id) => sections.find((s) => s.id === id)?.name
  const notes = [
    existing.name !== row.name && existing.name + ' → ' + row.name,
    existing.sectionId !== target && name(existing.sectionId) + ' → ' + name(target),
    ...guardian
  ].filter(Boolean)
  return notes.length ? { ...row, notes } : { ...row, skip: true }
}

export function ImportRoster({ v, section, submit, busy, demo }) {
  const [text, setText] = useState(''),
    [problem, setProblem] = useState(''),
    [update, setUpdate] = useState(false)
  const known = new Map(v.students.filter(isEnrolled).map((s) => [s.roll, s]))
  const rows = parseRoster(text, v.sections).map((row) => plan(row, known, section, v.sections, update))
  const issues = rows.filter((r) => r.issue),
    ready = rows.filter((r) => r.notes)
  const added = ready.filter((r) => r.add).length,
    skipped = rows.filter((r) => r.skip).length
  const tooMany = ready.length > 300
  async function choose(e) {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    setProblem('')
    if (file.size > 200_000) return setProblem('This file is too large for a class list.')
    const content = await file.text()
    if (content.startsWith('PK') || content.includes('\0'))
      return setProblem('Save the spreadsheet as CSV first, or copy its cells and paste them below.')
    setText(content)
  }
  return (
    <>
      <div className="sheetBody fields">
        <div>
          <h3>
            {section.name} · Year {section.year}
          </h3>
          <small>
            Paste cells from a spreadsheet or choose a CSV file. Only roll number and name are required. Rows without
            a section go to {section.name}.
          </small>
        </div>
        {demo && <div className="info">Use fictional details in the demo.</div>}
        <div className="row">
          <label className="filePick secondary">
            <Upload />
            Choose CSV file
            <input type="file" accept=".csv,.tsv,.txt" onChange={choose} />
          </label>
          <button type="button" className="link" onClick={() => downloadCsv('class-list-template', [templateTitles])}>
            <Download />
            Template
          </button>
        </div>
        {problem && (
          <div role="alert" className="error">
            {problem}
          </div>
        )}
        <label>
          Class list
          <textarea
            value={text}
            rows="6"
            spellCheck="false"
            onChange={(e) => setText(e.target.value)}
            placeholder={'Roll number, Name\n22011A0501, Sample Student'}
          />
        </label>
        <label className="check">
          <input type="checkbox" checked={update} onChange={(e) => setUpdate(e.target.checked)} />
          <span>
            Update existing students
            <small>Changes names, sections and guardian contacts for matching roll numbers</small>
          </span>
        </label>
        {rows.length > 0 && (
          <div role="status">
            <strong>
              {added} to add{update && ' · ' + (ready.length - added) + ' to update'}
            </strong>
            <small>
              {skipped > 0 && skipped + (update ? ' unchanged. ' : ' already enrolled, skipped. ')}
              {issues.length > 0 && issues.length + ' to fix before importing. '}
              {tooMany && 'Import up to 300 at a time.'}
            </small>
          </div>
        )}
        {rows.length > 0 && (
          <div className="importRows">
            {[...issues, ...ready].slice(0, 300).map((r) => (
              <div className="subject" key={r.line}>
                <div>
                  {r.name || '—'}
                  <small>{r.roll || 'Line ' + r.line}</small>
                </div>
                {r.issue ? (
                  <span className="danger">
                    Line {r.line}: {r.issue}
                  </span>
                ) : (
                  <small className="changes">{r.notes.join(', ')}</small>
                )}
              </div>
            ))}
          </div>
        )}
        {ready.some((r) => r.guardian) && (
          <div className="info">
            New guardians need a login before they receive reminders. Create them with the Logins button afterwards.
          </div>
        )}
      </div>
      <div className="actions">
        <button
          className="primary"
          disabled={busy || !ready.length || !!issues.length || tooMany}
          onClick={() =>
            submit(
              'import',
              {
                sectionId: section.id,
                update,
                students: ready.map(({ roll, name, sectionId, guardian }) => ({ roll, name, sectionId, guardian }))
              },
              'Class list imported'
            )
          }
        >
          {ready.length > added ? 'Save ' + plural(ready.length) : 'Import ' + plural(added)}
        </button>
      </div>
    </>
  )
}

// Creates every missing login in the section. Passwords are made here, hashed by the
// server and exist in readable form only in the file downloaded at the end.
export function Logins({ v, section, roster, submit, busy, demo }) {
  const accounts = v.accounts || []
  const find = (s, role) => accounts.find((a) => a.studentId === s.id && a.role === role)
  const waiting = {
    guardian: roster.filter((s) => find(s, 'guardian') && !find(s, 'guardian').ready),
    student: roster.filter((s) => !find(s, 'student'))
  }
  const missing = roster.filter((s) => !find(s, 'guardian')).length
  const [progress, setProgress] = useState(null)
  const created = useRef([])
  const [unsaved, setUnsaved] = useState(false)
  const save = (role) => {
    downloadCsv(role + '-logins-' + section.name, [
      ['Roll number', 'Student', 'Login for', 'Username', 'Password'],
      ...created.current
    ])
  }
  async function create(role) {
    const list = waiting[role]
    created.current = []
    for (let i = 0; i < list.length; i += 10) {
      setProgress({ role, done: i, total: list.length })
      const group = list.slice(i, i + 10).map((s) => ({ s, password: passphrase() }))
      const username = (s) => find(s, role)?.username
      const ok = await submit(
        'logins',
        { role, entries: group.map(({ s, password }) => ({ studentId: s.id, password })) },
        null
      )
      if (!ok) break
      for (const { s, password } of group)
        created.current.push([s.roll, s.name, role, username(s) || slug(s.roll), password])
    }
    setProgress(null)
    if (created.current.length) {
      setUnsaved(role)
      save(role)
    }
  }
  return (
    <div className="sheetBody fields">
      <div>
        <h3>
          {section.name} · Year {section.year}
        </h3>
        <small>
          A file with the usernames and passwords downloads once. It cannot be downloaded again after you close this
          window, so store it safely and delete it after handing them out.
        </small>
      </div>
      {demo && <div className="info">Demo passwords do not work for signing in.</div>}
      {['guardian', 'student'].map((role) => (
        <div className="split" key={role}>
          <div>
            <strong>{role === 'guardian' ? 'Guardians' : 'Students'}</strong>
            <small>
              {waiting[role].length} waiting for a login
              {role === 'guardian' && missing > 0 && '. ' + missing + ' without a contact, use Import list to add them'}
            </small>
          </div>
          {waiting[role].length > 0 && (
            <button className="secondary" disabled={busy || !!progress} onClick={() => create(role)}>
              <KeyRound />
              Create {waiting[role].length}
            </button>
          )}
        </div>
      ))}
      {progress && (
        <div role="status">
          Creating logins: {progress.done} of {progress.total}
        </div>
      )}
      {unsaved && !progress && (
        <div className="split">
          <strong>{created.current.length} {created.current.length === 1 ? 'login' : 'logins'} created</strong>
          <button className="link" onClick={() => save(unsaved)}>
            <Download />
            Download again
          </button>
        </div>
      )}
      <small>Give guardian logins to guardians directly, not through students.</small>
    </div>
  )
}

const slug = (roll) => roll.toLowerCase().replace(/[^a-z0-9._-]+/g, '-')
function passphrase() {
  const letters = 'abcdefghjkmnpqrstuvwxyz23456789'
  // 31 symbols; values from 248 are dropped so each symbol is equally likely.
  const picked = []
  while (picked.length < 20)
    for (const n of crypto.getRandomValues(new Uint8Array(32)))
      if (n < 248 && picked.length < 20) picked.push(letters[n % 31])
  return picked.join('').replace(/(.{5})(?=.)/g, '$1-')
}
const campusMidnight = (date) => date + 'T00:00:00+05:30'

export function Access({ v, item, submit, busy, demo }) {
  const [role, setRole] = useState('guardian')
  return (
    <div className="accessSheet">
      <div className="sheetBody fields">
        <Person person={item} />
        <div className="filters">
          {['guardian', 'student'].map((r) => (
            <button key={r} aria-pressed={role === r} className={role === r ? 'chosen' : ''} onClick={() => setRole(r)}>
              {r === 'guardian' ? 'Guardian login' : 'Student login'}
            </button>
          ))}
        </div>
      </div>
      <Login key={role} {...{ v, item, role, submit, busy, demo }} />
    </div>
  )
}

function Login({ v, item, role, submit, busy, demo }) {
  const account = (v.accounts || []).find((a) => a.studentId === item.id && a.role === role)
  const guardian = role === 'guardian'
  const channelsNow = v.students.find((s) => s.id === item.id)?.channels || []
  const [open, setOpen] = useState(!account?.disabled),
    [password, setPassword] = useState(''),
    [replace, setReplace] = useState(!account || account.disabled),
    [channels, setChannels] = useState([])
  const contactFields = guardian && open && replace
  function save(e) {
    e.preventDefault()
    const f = Object.fromEntries(new FormData(e.target))
    const payload = {
      studentId: item.id,
      role,
      username: (account?.username || f.username).trim().toLowerCase(),
      disabled: !open
    }
    if (guardian) payload.name = f.name
    if (password) payload.password = password
    if (contactFields)
      payload.contact = channels.length
        ? {
            channels,
            verifiedAt: campusMidnight(f.verifiedAt),
            consentAt: campusMidnight(f.consentAt),
            ...(channels.includes('email') && { email: f.email.trim() }),
            ...(channels.some((c) => c !== 'email') && { phone: f.phone.replace(/[\s()-]/g, '') })
          }
        : { channels: [] }
    submit('account', payload, account ? 'Login updated' : 'Login created')
  }
  return (
    <form onSubmit={save}>
      <div className="sheetBody fields">
        {demo && (
          <div className="info">
            Use fictional details. The demo does not keep passwords, addresses or phone numbers.
          </div>
        )}
        {guardian && (
          <label>
            Guardian name
            <input name="name" required maxLength="80" defaultValue={account?.name} />
          </label>
        )}
        {account ? (
          <div>
            <small>Username</small>
            <strong>{account.username}</strong>
          </div>
        ) : (
          <label>
            Username
            <input
              name="username"
              required
              maxLength="100"
              pattern="[a-zA-Z0-9._@\-]+"
              title="Letters, numbers, dots, dashes, underscores or @"
              autoComplete="off"
              autoCapitalize="none"
            />
          </label>
        )}
        <label>
          {account?.ready ? 'New password (leave empty to keep the current one)' : 'Password'}
          <input
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required={!account?.ready}
            minLength="14"
            maxLength="256"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck="false"
          />
        </label>
        <button type="button" className="link generate" onClick={() => setPassword(passphrase())}>
          <KeyRound />
          Generate a password
        </button>
        {password && (
          <small>
            Copy it now. It cannot be shown again.
            {guardian && ' Give it to the guardian directly, not through the student.'}
          </small>
        )}
        {account && (
          <label className="check">
            <input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} />
            Allow sign-in
          </label>
        )}
        {guardian && !open && <small>Closing access also deletes the saved contact details.</small>}
        {guardian && open && account && !account.disabled && (
          <label className="check">
            <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
            <span>
              Replace contact details
              <small>Now: {channelsNow.map((c) => channelNames[c]).join(' + ') || 'none'}</small>
            </span>
          </label>
        )}
        {contactFields && (
          <>
            <div>
              <strong>Send reminders by</strong>
              {Object.entries(channelNames).map(([key, label]) => (
                <label key={key} className="check">
                  <input
                    type="checkbox"
                    checked={channels.includes(key)}
                    onChange={(e) =>
                      setChannels(e.target.checked ? [...channels, key] : channels.filter((c) => c !== key))
                    }
                  />
                  {label}
                </label>
              ))}
            </div>
            {channels.includes('email') && (
              <label>
                Guardian email
                <input name="email" type="email" required maxLength="254" autoComplete="off" />
              </label>
            )}
            {channels.some((c) => c !== 'email') && (
              <label>
                Guardian phone, with country code
                <input
                  name="phone"
                  type="tel"
                  required
                  placeholder="+91 98765 43210"
                  pattern="\+[1-9][\d\s\(\)\-]{7,20}"
                  title="Start with + and the country code"
                  autoComplete="off"
                />
              </label>
            )}
            {channels.length > 0 ? (
              <div className="row">
                <label>
                  Contact verified on
                  <input name="verifiedAt" type="date" required max={today()} />
                </label>
                <label>
                  Permission given on
                  <input name="consentAt" type="date" required max={today()} />
                </label>
              </div>
            ) : (
              <small>With none selected, notices appear only in the guardian’s inbox.</small>
            )}
          </>
        )}
      </div>
      <div className="actions">
        <button className="primary" disabled={busy}>
          {account ? 'Save login' : 'Create login'}
        </button>
      </div>
    </form>
  )
}

const removals = {
  unenroll: {
    text: 'They leave the class list and future registers, open notices are closed, and the student and guardian logins stop working. Past attendance is kept. Enrolling the same roll number again restores the student.',
    action: 'Remove student',
    done: 'Student removed'
  },
  unslot: {
    text: 'This class stops repeating from today. Saved registers are kept. To cancel a single day instead, go back and choose “Reschedule or cancel this class”.',
    action: 'Remove from timetable',
    done: 'Class removed'
  },
  unevent: {
    text: 'Classes marked “On duty” for this event return to absent, which can lower the attendance of these students.',
    action: 'Remove event',
    done: 'Event removed'
  }
}
export function Remove({ type, item, submit, busy, v }) {
  const target = type === 'unslot' ? v.timetable.find((s) => s.id === item.slotId) : item
  if (!target) return <Empty>This class is no longer in the timetable</Empty>
  const { text, action, done } = removals[type]
  const title = {
    unenroll: () => target.name + ' · ' + target.roll,
    unslot: () => target.subject + ' · ' + target.start + ' – ' + target.end,
    unevent: () => target.title
  }[type]()
  return (
    <>
      <div className="sheetBody fields">
        <h3>{title}</h3>
        <div>{text}</div>
      </div>
      <div className="actions">
        <button className="destructive" disabled={busy} onClick={() => submit(type, { id: target.id }, done)}>
          {action}
        </button>
      </div>
    </>
  )
}
