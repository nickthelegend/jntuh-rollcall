import React, { useEffect, useMemo, useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  CalendarDays,
  Users,
  Send,
  History,
  ChevronDown,
  Settings,
  RefreshCw,
  CheckCircle2,
  BookOpenCheck,
  Inbox,
  Trophy
} from 'lucide-react'
import '@fontsource-variable/dm-sans/index.css'
import './style.css'
import { newestFirst, sortStudents } from './presentation.js'
import { open, send } from '../server/client.js'
import { isEnrolled, stats, today } from '../server/domain.js'
import { detect } from '../server/anomaly.js'
import { ClassHeader, SectionPicker, Sheet, Avatar, IconBtn, Banner, low, cap } from './common.jsx'
import { Agenda } from './schedule.jsx'
import { Records, DialogContent } from './records.jsx'

function Brand() {
  return (
    <a className="brand" href="#schedule">
      <img src="/mark.svg" alt="" />
      Rollcall
    </a>
  )
}
const facultyTabs = [
  ['schedule', 'Schedule', CalendarDays],
  ['students', 'Students', Users],
  ['events', 'Events', Trophy],
  ['notices', 'Notices', Send],
  ['history', 'Activity', History]
]
const userTabs = [
  ['schedule', 'Schedule', CalendarDays],
  ['record', 'Attendance', BookOpenCheck]
]
function App() {
  const [v, view] = useState(null),
    [error, fail] = useState(''),
    [toast, say] = useState(''),
    [busy, loading] = useState(false)
  const [id, setId] = useState('regular'),
    [date, setDate] = useState(today()),
    [dialog, setDialog] = useState(null)
  const [route, visit] = useState(location.hash.slice(1) || 'schedule'),
    [filter, setFilter] = useState('')
  const lock = useRef(false)
  const dirty = useRef(false)
  const [discard, setDiscard] = useState(false)
  useEffect(() => {
    const update = (event) => {
      if (dirty.current) {
        history.replaceState(null, '', event.oldURL)
        if (!lock.current) setDiscard(true)
        return
      }
      visit(location.hash.slice(1) || 'schedule')
      close()
      window.scrollTo(0, 0)
    }
    addEventListener('hashchange', update)
    load()
    return () => removeEventListener('hashchange', update)
  }, [])
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => say(''), 3500)
      return () => clearTimeout(timer)
    }
  }, [toast])
  function go(tab, filter = '') {
    setFilter(filter)
    location.hash = tab
    visit(tab)
    close()
  }
  function requestClose() {
    if (dirty.current) setDiscard(true)
    else close()
  }
  function close() {
    dirty.current = false
    setDiscard(false)
    setDialog(null)
    fail('')
  }
  function show(type, item) {
    fail('')
    setDialog({ type, item })
  }
  async function load(sectionId) {
    if (lock.current) return
    lock.current = true
    loading(true)
    fail('')
    try {
      const result = await open(typeof sectionId === 'string' ? sectionId : undefined)
      view(result)
      if (result.viewing) setId(result.viewing)
      return true
    } catch (e) {
      fail(e.message)
    } finally {
      lock.current = false
      loading(false)
    }
  }
  async function submit(action, payload, message) {
    if (lock.current) return
    lock.current = true
    loading(true)
    fail('')
    try {
      const result = await send(action, payload)
      view(result)
      // Keeps the form open for a job that saves in several steps.
      if (message === null) return true
      close()
      say(message || '')
      if (['reset', 'switch', 'logout', 'login'].includes(action)) {
        setDate(today())
        setId(result.sections?.some((s) => s.id === id) && action !== 'reset' ? id : result.sections?.[0]?.id)
        go(result.user?.role === 'guardian' ? 'notices' : 'schedule')
      }
      if (action === 'section') {
        const added = result.sections.at(-1).id
        const latest = await open(added)
        view(latest)
        setId(added)
        go('schedule')
      }
      if (['enroll', 'import', 'unenroll'].includes(action)) go('students')
      if (action === 'notify') go('notices')
      return true
    } catch (e) {
      fail(e.message)
      return false
    } finally {
      loading(false)
      lock.current = false
    }
  }
  const clear = () => fail('')
  const flags = useMemo(
    () => (v?.user?.role === 'faculty' ? detect(v, v.sections.some((s) => s.id === id) ? id : v.sections[0].id, today()) : []),
    [v, id]
  )
  if (!v || !v.user)
    return (
      <main className="access">
        <Brand />
        {!v ? (
          <>
            {!error ? (
              <span>Opening register…</span>
            ) : (
              <>
                <div role="alert">{error}</div>
                <button className="secondary" onClick={() => load()}>
                  <RefreshCw />
                  Retry
                </button>
              </>
            )}
          </>
        ) : (
          <form
            className="panel inset"
            onSubmit={(e) => {
              e.preventDefault()
              submit('login', Object.fromEntries(new FormData(e.target)))
            }}
          >
            <h1>Campus sign in</h1>
            <label>
              Username
              <input autoComplete="username" name="username" required />
            </label>
            <label>
              Password
              <input name="password" type="password" autoComplete="current-password" required />
            </label>
            <Banner error={error} clear={clear} />
            <button className="primary" disabled={busy}>
              Sign in
            </button>
          </form>
        )}
      </main>
    )
  const role = v.user.role,
    faculty = role === 'faculty',
    demo = v.mode === 'demo'
  const section = v.sections.find((s) => s.id === id) || v.sections[0]
  const roster = sortStudents(v.students
    .filter((s) => s.sectionId === section.id && isEnrolled(s))
    .map((s) => ({ ...s, stats: stats(v, s.id) })), 'roll')
  const below = roster
    .filter((s) => low(s.stats, v.policy.threshold))
    .sort((a, b) => a.stats.percent - b.stats.percent)
  const sectionIds = new Set(roster.map((s) => s.id))
  const notices = newestFirst(v.notices.filter((n) => sectionIds.has(n.studentId)))
  const tabs = faculty
    ? facultyTabs
    : role === 'guardian'
      ? [...userTabs, ['notices', 'Inbox', Inbox]]
      : userTabs
  const tab = tabs.some(([key]) => key === route) ? route : 'schedule'
  const props = {
    v,
    section,
    roster,
    notices,
    below,
    flags,
    faculty,
    role,
    demo,
    date,
    setDate,
    go,
    tab,
    show,
    close,
    submit,
    busy,
    filter,
    dirty
  }
  const select = async (key) => {
    // The campus service sends one section at a time.
    if (!(await load(key))) return
    setId(key)
    close()
    setFilter('')
  }
  return (
    <>
      <header>
        <div className="wrap top">
          <Brand />
          <nav>
            {tabs.map(([key, label, Icon]) => (
              <a
                key={key}
                aria-current={key === tab ? 'page' : undefined}
                href={'#' + key}
                onClick={() => setFilter('')}
              >
                <Icon />
                {label}
                {key === 'notices' &&
                  notices.some((n) => (faculty ? n.needsFollowUp : !n.acknowledgedAt)) && <i />}
              </a>
            ))}
          </nav>
          <div className="row tools">
            {faculty && (
              <IconBtn title="Notification settings" onClick={() => show('policy')}>
                <Settings />
              </IconBtn>
            )}
            <button className="account" onClick={() => show('account')}>
              <Avatar name={v.user.name} />
              <span>
                {cap(role)}
                {demo && <small>Demo</small>}
              </span>
              <ChevronDown />
            </button>
          </div>
        </div>
      </header>
      <main className="wrap workspace">
        {!dialog && <Banner error={error} clear={clear} />}
        {v.storageWarning && <div role="status">{v.storageWarning}</div>}
        {tab === 'schedule' ? (
          <>
            <ClassHeader {...props} />
            <Agenda {...props} />
          </>
        ) : (
          <Records key={tab + section.id + filter} {...props} />
        )}
      </main>
      {dialog && (
        <Sheet
          key={dialog.type}
          title={titles[dialog.type]}
          close={requestClose}
          error={error}
          clear={clear}
          busy={busy}
          wide={dialog.type === 'mark'}
        >
          {dialog.type === 'sections' ? (
            <SectionPicker {...props} select={select} />
          ) : (
            <DialogContent {...props} {...dialog} />
          )}
        </Sheet>
      )}
      {discard && (
        <Sheet title="Discard changes?" close={() => setDiscard(false)}>
          <div className="sheetBody">Your changes have not been saved.</div>
          <div className="actions">
            <button className="secondary" onClick={() => setDiscard(false)}>
              Keep editing
            </button>
            <button className="destructive" onClick={close}>
              Discard changes
            </button>
          </div>
        </Sheet>
      )}
      {toast && (
        <div className="toast" role="status">
          <CheckCircle2 />
          {toast}
        </div>
      )}
    </>
  )
}
const titles = {
  mark: 'Attendance register',
  sections: 'Choose a section',
  section: 'Add a section',
  account: 'Account',
  student: 'Student record',
  policy: 'Notification settings',
  notify: 'Guardian report',
  enroll: 'Enrol a student',
  import: 'Import a class list',
  logins: 'Create logins',
  event: 'Record an event',
  unevent: 'Remove this event?',
  manage: 'Manage student',
  edit: 'Edit student',
  access: 'Logins and contacts',
  unenroll: 'Remove student?',
  unslot: 'Remove this class?',
  slot: 'Weekly timetable',
  exception: 'Change one class',
  period: 'Class details',
  notice: 'Guardian notice',
  reset: 'Reset demo',
  switch: 'Switch demo account'
}
createRoot(document.getElementById('root')).render(<App />)
