import { useState } from 'react'
import { Activity, ArrowRight, ChevronRight, ChevronDown, FileCode2, MessageSquareText, RefreshCw, ShieldCheck, CircleCheck } from 'lucide-react'
import { Comments, Dialog, Empty, IconButton, find, format, initials, kinds, remaining, submitted, future, needsRun } from './components'
import { SearchBox } from './Course'
import Editor from './Editor'

const flagged = ['hidden', 'paste', 'shortcut', 'large_edit', 'warning', 'fullscreen_exit', 'blur', 'cut', 'copy']
const phase = (item, attempt) => submitted(attempt) ? 'Submitted'
  : future(item) ? 'Upcoming'
  : remaining(item) <= 0 ? (attempt ? 'Draft only' : 'Missing')
  : attempt ? 'In progress' : 'Not started'
const review = attempt => attempt?.events.filter(e => flagged.includes(e.type)) || []

function Review({ state, item, problem, row, act, close }) {
  const [tab, setTab] = useState('Code')
  const { user, attempt } = row
  return <Dialog title={user.name} close={close} wide>
    <div className="review-meta">{item.title} · {item.section}</div>
    <div className="review-state">
      <span className={submitted(attempt) ? 'success' : 'muted'}>{phase(item, attempt)}</span>
      {attempt.runs.length > 0 && (needsRun(attempt) ? <span className="warn">Edited since last run</span> :
        <span>{attempt.runs.at(-1).passed}/{attempt.runs.at(-1).total} passed</span>)}
      <time>{format(attempt.updatedAt)}</time>
    </div>
    <div className="tabs review-tabs">
      {[['Code', FileCode2], ['Runs', Activity], ['Events', ShieldCheck], ['Feedback', MessageSquareText]].map(([name, Icon]) =>
        <button key={name} aria-pressed={tab === name} onClick={() => setTab(name)}><Icon/>{name}
          {name === 'Feedback' && attempt.comments.length > 0 && <span className="message-count" aria-hidden>{attempt.comments.length}</span>}</button>)}
    </div>
    <div className="review-body">
      {tab === 'Code' && <Editor readOnly code={attempt.code} language={problem.language}/>}
      {tab === 'Runs' && <>
        {!attempt.runs.length && <p>No runs yet.</p>}
        {attempt.runs.slice().reverse().map((run, i) => <details key={run.at} open={i === 0}>
          <summary>{format(run.at)} · {run.passed}/{run.total} passed · {run.verified ? 'Verified' : 'Local demo'}</summary>
          <div className="run-grid">
            <span>Input</span><span>Expected</span><span>Actual</span>
            {run.cases.map((test, n) => <div key={n}>
              <pre>{test.input || '""'}</pre><pre>{test.expected || '""'}</pre><pre className={test.passed ? 'success' : 'danger'}>{test.actual || '""'}</pre>
            </div>)}
          </div>
        </details>)}
      </>}
      {tab === 'Events' && <>
        <p>Events need context. They cannot establish AI use or misconduct.</p>
        {!attempt.events.length && <span className="muted">No recorded events.</span>}
        {attempt.events.slice().reverse().map((entry, i) =>
          <div className="run-log" key={i}><time>{format(entry.at)}</time>
            <b className={flagged.includes(entry.type) ? 'warn' : ''}>{entry.type.replaceAll('_', ' ')}</b>
            <span>{entry.detail}</span></div>)}
      </>}
      {tab === 'Feedback' && <Comments state={state} act={act} attempt={attempt}/>}
    </div>
  </Dialog>
}

export default function Monitor({ state, item, problem, act, navigate, failed }) {
  const [filter, setFilter] = useState('')
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState(null)
  if (!item) return <Empty title="No assignments yet." label="Create an assignment" action={() => navigate('assignments')}/>
  const rows = state.users.filter(u => u.role === 'student' && u.section === item.section).map(user => {
    const attempt = state.attempts.find(a => a.assignmentId === item.id && a.studentId === user.id)
    const recent = attempt?.runs.at(-1)
    return { user, attempt, recent, signals: review(attempt).length, done: submitted(attempt) }
  })
  const closed = remaining(item) <= 0
  const upcoming = future(item)
  const groups = [
    ['', 'All students', () => true],
    ['active', closed ? 'Draft only' : 'In progress', r => r.attempt && !r.done],
    ['done', 'Submitted', r => r.done],
    ['review', 'Review', r => r.signals > 0],
    ['waiting', closed ? 'Missing' : upcoming ? 'Upcoming' : 'Not started', r => !r.attempt],
  ]
  const filtered = rows.filter(groups.find(g => g[0] === filter)[2]).filter(({ user }) =>
    (user.name + ' ' + user.id).toLowerCase().includes(search.trim().toLowerCase()))
  const current = rows.find(r => r.user.id === selected)
  const running = rows.filter(r => r.attempt && !r.done).length
  const complete = rows.filter(r => r.done).length
  return <main className="page">
    <div className="page-title">
      <h1>Lab monitor</h1>
      <button className="primary" onClick={() => navigate('assignments')}><ArrowRight/>Assignments</button>
    </div>
    <div className="monitor-head">
      <div>
        <label className="picked-assignment">
        <strong>{item.title}</strong><ChevronDown/>
        <select aria-label="Monitored assignment" value={item.id}
          onChange={e => { setFilter(''); setSearch(''); navigate('monitor', e.target.value) }}>
          {state.assignments.map(a => <option key={a.id} value={a.id}>{a.title} · {a.section} · {format(a.dueAt)}</option>)}
        </select>
        </label>
        <small><b>{item.section}</b> · {problem.course} · {kinds[item.kind]}</small>
        <small>{upcoming ? 'Opens' : closed ? 'Closed' : 'Due'} {format(upcoming ? item.opensAt : item.dueAt)} IST</small>
      </div>
      <div className="progress">
        <div className="row"><strong>{complete}/{rows.length} submitted</strong>
          <span className={failed ? 'danger' : 'muted'}>{failed ? 'Offline' : 'Updates every 5s'}</span></div>
        <div className="track" aria-label="Class progress">
          {rows.map((row, i) => <i key={row.user.id} className={i < complete ? 'complete' : i < complete + running ? 'running' : ''}/>)}
        </div>
      </div>
      <IconButton title="Refresh monitor" onClick={() => act('state')}><RefreshCw/></IconButton>
    </div>
    <div className="tools">
      <div className="filters">{groups.map(([value, label, test]) =>
        <button key={value} aria-pressed={value === filter} onClick={() => setFilter(value)}>
          {label}<span>{rows.filter(test).length}</span></button>)}
      </div>
      <SearchBox value={search} onChange={setSearch} placeholder="Find student"/>
    </div>
    <div className="records roster">
      <div className="record student labels"><span>Student</span><span>Status</span><span>Latest run</span><span>Activity</span><span>Last update</span></div>
      {filtered.map(({ user, done, attempt, recent, signals }) => <button className="record student" key={user.id}
        onClick={() => setSelected(user.id)} disabled={!attempt}>
        <div className="record-main"><span className="avatar">{initials(user.name)}</span><span><b>{user.name}</b><small>{user.id}</small></span></div>
        <span className={'phase ' + (done ? 'success' : closed ? 'warn' : attempt ? 'active' : 'muted')}>{phase(item, attempt)}</span>
        <span className="grade">{needsRun(attempt) ? <span className="warn">Code changed</span> :
          recent ? <><b>{recent.passed}/{recent.total}</b> passed {recent.passed === recent.total && <CircleCheck className="success"/>}</> : 'No runs'}</span>
        <span className="signals">{signals > 0 ? <span className="warn">{signals} to review</span> : attempt ? <span>{attempt.runs.length} {attempt.runs.length === 1 ? 'run' : 'runs'}</span> : 'Waiting'}</span>
        <time>{attempt && format(attempt.updatedAt)}</time>
        {attempt && <ChevronRight/>}
      </button>)}
      {!filtered.length && <p className="blank">{rows.length ? 'No students match these filters.' : 'No students enrolled in ' + item.section + '.'}</p>}
    </div>
    <small className="foot"><ShieldCheck />Review events with students before drawing conclusions.</small>
    {current?.attempt && <Review state={state} act={act} item={item} problem={problem} row={current} close={() => setSelected(null)}/>}
  </main>
}
