import { useState, useEffect, useRef } from 'react'
import { ArrowUpRight, BookOpen, Check, CircleCheck, CircleX, Clock3, CloudCheck, CodeXml, FileText, History,
  Maximize, MessageSquareText, Minimize, Play, RotateCcw, ShieldCheck, SquareTerminal, TestTubes, Timer, TriangleAlert } from 'lucide-react'
import { Comments, Dialog, Empty, IconButton, format, future, languages, remaining, submitted, needsRun } from './components'
import Editor from './Editor'
import { useActivity } from './activity'

function Brackets({ input }) {
  if (input !== '([{}])') return null
  const shades = ['#77ecb8', '#b6a1fb', '#ffbb80']
  return <svg className="brackets" viewBox="0 0 384 122" role="img" aria-label="A balanced expression with three correctly nested bracket pairs">
    <defs><pattern id="dot" width="14" height="14" patternUnits="userSpaceOnUse">
      <circle fill="#384141" r=".85" cx="2" cy="2"/></pattern></defs>
    <rect width="384" height="122" fill="url(#dot)" />
    {shades.map((color, i) => {
      const x = 62 + i * 52
      const y = 16 + i * 17
      return <g key={i}>
        <path d={'M' + x + ' 69 V' + (y + 8) + ' q0 -8 8 -8 H' + (376 - x) + ' q8 0 8 8 V69'} strokeWidth="1.6" stroke={color} fill="none" />
        {[x, 384 - x].map(a => <circle key={a} cx={a} cy="69" r="2.7" fill={color}/>)}
      </g>
    })}
    {Array.from(input, (ch, i) => <text key={i} x={62 + i * 52} y="102" textAnchor="middle" fill={shades[Math.min(i, 5 - i)]}>{ch}</text>)}
  </svg>
}

function Problem({ problem, item, attempt, state, act, panel, setPanel }) {
  return <section className="problem pane">
    <div className="tabs problem-tabs">
      {[['Problem', FileText], ['Feedback', MessageSquareText], ['History', History]].map(([name, Icon]) =>
        <button key={name} aria-pressed={panel === name} onClick={() => setPanel(name)}><Icon/>{name}
          {name === 'Feedback' && attempt?.comments.length > 0 && <span aria-hidden className="message-count">{attempt.comments.length}</span>}</button>)}
    </div>
    <div className="scroll" key={panel}>
      {panel === 'Problem' ? <article className="prompt">
        <h1>{problem.title}</h1>
        <div className="tags"><span className={'difficulty ' + problem.difficulty}>{problem.difficulty}</span>
          <span><BookOpen /> {problem.course}</span></div>
        {problem.locked && <span className="warn">Exam material is locked.</span>}
        <p>{problem.description.split(/(\bYES\b|\bNO\b|\bsolve\(input\)|`[^`]+`)/g).map((s, i) =>
          i % 2 ? <code key={i}>{s.replace(/`/g, '')}</code> : s)}</p>
        <Brackets input={problem.tests[0]?.input} />
        {problem.tests.filter(t => !t.hidden).slice(0, 2).map(({ input, expected }, i) => <div key={i} className="example">
          <h3>Example {i + 1}</h3>
          <dl><dt>Input</dt><dd>{input || '""'}</dd><dt>Output</dt><dd>{expected || '""'}</dd></dl>
        </div>)}
        {!problem.locked && <p className="muted">{problem.language === 'javascript' ? 'Return a string from solve(input).' : 'Read standard input and print the result.'}</p>}
      </article> : panel === 'Feedback' ? <Comments act={act} state={state} attempt={attempt}/> : <>
        {submitted(attempt) && <div className="run-log"><Check />Submitted {format(attempt.submittedAt)}</div>}
        {!attempt?.runs.length && <span className="muted">Run your code to see results here.</span>}
        {attempt?.runs.slice().reverse().map((r, i) =>
          <div className="run-log" key={i}><time>{format(r.at)}</time>
            <span className={r.passed === r.total ? 'success' : 'danger'}>{r.passed}/{r.total} passed</span>
            <small>{r.verified ? 'Verified' : 'Local'}</small></div>)}
      </>}
    </div>
  </section>
}

function Cases({ problem, attempt, showResults, setShowResults, busy, stale }) {
  const [i, setIndex] = useState(0)
  const result = attempt?.runs.at(-1)
  useEffect(() => {
    setIndex(Math.max(0, result?.cases.findIndex(c => !c.passed) ?? 0))
  }, [result?.at])
  const run = showResults && result
  const test = run?.cases?.[i] || problem.tests[i]
  return <section className="cases pane">
    <div className="tabs">
      <button onClick={() => setShowResults(false)} aria-pressed={!showResults}><TestTubes />Test cases</button>
      <button onClick={() => setShowResults(true)} aria-pressed={showResults}><SquareTerminal />Output</button>
      {run && <span aria-live="polite" className={'score ' + (stale ? 'warn' : run.passed === run.total ? 'success' : 'danger')}>
        {stale ? <><RotateCcw/>Rerun needed</> : <>{run.passed === run.total ? <CircleCheck/> : <CircleX/>}{run.passed}/{run.total} passed</>}
      </span>}
    </div>
    <div className="scroll">
      {['run', 'submit'].includes(busy) ? <span role="status">{busy === 'run' ? 'Running tests…' : 'Checking submission…'}</span> :
        showResults && !result ? <span className="muted">Run your code to view output.</span> :
        <>
          {run && <div className="run-meta">
            {stale ? 'Code changed. Showing earlier results.' : run.verified ? 'Server verified' : 'Local demo run'}
          </div>}
          {run?.error && <pre className="danger">{run.error}</pre>}
          <div className={'case-buttons' + (stale ? ' old' : '')}>
            {problem.tests.map((_, idx) => <button key={idx} className={run && !stale ? run.cases[idx]?.passed ? 'passed' : 'failed' : ''} aria-pressed={i === idx} onClick={() => setIndex(idx)}>
              {run?.cases?.[idx] && (run.cases[idx].passed ? <CircleCheck className="success" /> : <CircleX className="danger" />)}
              Case {idx + 1}</button>)}
          </div>
          {test && <div className="results">
            <div>Input<pre>{test.input || '""'}</pre></div><div>Expected<pre>{test.expected || '""'}</pre></div>
            {run && <div>Actual<pre className={stale ? 'muted' : test.passed ? 'success' : 'danger'}>{test.actual === '' ? '""' : test.actual ?? 'No output'}</pre></div>}
          </div>}
        </>}
    </div>
  </section>
}

function Clock({ item }) {
  const seconds = remaining(item)
  if (seconds <= 0) return <span className="danger">Closed</span>
  if (item.kind === 'exam') return <span className="remaining"><Timer/>{[Math.floor(seconds/3600), Math.floor(seconds/60)%60, seconds%60].map(x => String(x).padStart(2, '0')).join(':')}</span>
  return <span className="due" title="India Standard Time"><Clock3/>Due {format(item.dueAt)}</span>
}

export default function Workspace({ item, problem, attempt, state, act, notify, setLocked, beforeLeave, navigate }) {
  const assignmentId = item.id
  const exam = item.kind === 'exam'
  const done = submitted(attempt)
  const [accepted, setAccepted] = useState(false)
  const [code, setCode] = useState(attempt?.code ?? problem.starterCode)
  const [saved, setSaved] = useState(code)
  const [saveFailed, setSaveFailed] = useState(false)
  const [busy, setBusy] = useState('')
  const [confirm, setConfirm] = useState('')
  const [mobile, setMobile] = useState('Problem')
  const [panel, setPanel] = useState('Problem')
  const [full, setFull] = useState(false)
  const [results, setResults] = useState(done)
  const [stale, setStale] = useState(needsRun(attempt))
  const wantsStart = exam && !accepted && !done
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const closed = Date.parse(item.dueAt) <= now || Date.parse(item.opensAt) > now
  const readonly = done || closed || wantsStart || problem.locked
  const pending = useRef(null)
  const dirty = code !== saved && !done
  useEffect(() => {
    if (attempt && (done || problem.locked)) {
      setCode(attempt.code)
      setSaved(attempt.code)
    } else if (attempt && !dirty && !pending.current && !busy && attempt.code !== saved) {
      setCode(attempt.code)
      setSaved(attempt.code)
      setStale(needsRun(attempt))
    }
  }, [attempt?.code, done, problem.locked])
  useEffect(() => {
    if (!dirty && !busy) setStale(needsRun(attempt))
  }, [attempt?.changedSinceRun, attempt?.runs.at(-1)?.at, dirty, busy])

  const timer = useRef(null)
  const record = (type, detail) => act('event', { assignmentId, type, detail })
  useActivity({ item, active: !readonly, record, notify })
  useEffect(() => {
    setLocked((exam && accepted && !done && !closed) || Boolean(busy))
    return () => setLocked(false)
  }, [exam, accepted, done, closed, busy])
  async function save() {
    clearTimeout(timer.current)
    if (!dirty || done || closed) return true
    if (pending.current?.code === code) return pending.current.promise
    const promise = act('save', { assignmentId, code }).then(next => {
      if (next) setSaved(code)
      setSaveFailed(!next)
      if (pending.current?.code === code) pending.current = null
      return !!next
    })
    pending.current = { code, promise }
    return promise
  }
  useEffect(() => {
    beforeLeave.current = save
    if (dirty && !busy && !saveFailed && !closed) timer.current = setTimeout(save, 800)
    function warn(e) {
      if (dirty || busy || (exam && !readonly)) { e.preventDefault(); e.returnValue = true }
    }
    window.addEventListener('beforeunload', warn)
    return () => {
      beforeLeave.current = null
      window.removeEventListener('beforeunload', warn)
      clearTimeout(timer.current)
    }
  }, [code, saved, busy, saveFailed, readonly])
  async function start() {
    setBusy('start')
    const next = await act('start', { assignmentId })
    if (next) {
      const content = next.attempts.find(x => x.assignmentId === assignmentId)?.code ??
        next.problems.find(x => x.id === item.problemId).starterCode
      setCode(content)
      setSaved(content)
      setAccepted(true)
    }
    setBusy('')
  }
  async function execute(action) {
    if (busy || readonly) return
    clearTimeout(timer.current)
    setConfirm('')
    setBusy(action)
    setMobile('Tests')
    setResults(true)
    const next = await act(action, { assignmentId, code })
    if (next) {
      setSaved(code)
      setStale(false)
      setSaveFailed(false)
      if (action === 'submit') notify('Submitted. Your answer is locked.')
    }
    setBusy('')
  }
  if ((closed || problem.locked) && !done && !(exam && !closed && wantsStart) && !attempt) return <Empty
    title={future(item) ? 'Opens ' + format(item.opensAt) + ' IST' : 'Assignment closed.'} action={() => navigate('assignments')} label="Assignments"/>
  if (wantsStart && !closed) return <main className="center exam">
    <ShieldCheck size={38}/><h1>{item.title}</h1><span>Closes {format(item.dueAt)} IST</span>
    <p>During this exam, faculty can review saved code, runs, large edits, focus and tab changes, selections, fullscreen changes and copy, cut or paste attempts. Clipboard actions are blocked. Events require human review.</p>
    <p>{state.mode === 'demo' ? 'This demo runs in an ordinary browser.' : 'Use the university Safe Exam Browser profile.'} Submit before the deadline to lock your answer.</p>
    {!state.examReady && <span className="danger">Open the approved exam browser first.</span>}
    <button className="primary" disabled={!state.examReady || !!busy} onClick={start}>Accept and start exam</button>
    <button onClick={() => navigate('assignments')}>Back to assignments</button>
  </main>
  return <main className={'workspace mobile-' + mobile + (full ? ' focus' : '')}>
    <div className="toolbar">
      <div className="path"><span>JNTUH</span><i>/</i><span>{item.section}</span><i>/</i><b>{item.title}</b></div>
      <div className="actions">
        {!done && <Clock item={item}/>}
        {done ? <span className="success"><Check/> Submitted {format(attempt.submittedAt)}</span> :
          <><button className="secondary" onClick={() => execute('run')} disabled={!!busy || readonly} title="Ctrl / Cmd + Enter">
            <Play/> {busy === 'run' ? 'Running…' : 'Run'}</button>
          <button className="primary" disabled={!!busy || readonly} onClick={() => setConfirm('Submit solution?')}>Submit <ArrowUpRight/></button></>}
      </div>
    </div>
    <nav className="mobile-nav">
      {['Problem','Code','Tests','Feedback','History'].map(x =>
        <button key={x} aria-current={(mobile === 'Problem' ? panel : mobile) === x ? 'page' : undefined}
          onClick={() => {
            if (['Problem','Feedback','History'].includes(x)) { setPanel(x); setMobile('Problem') }
            else setMobile(x)
          }}>{x}{x === 'Feedback' && attempt?.comments.length > 0 && <span aria-hidden className="dot"/>}</button>)}
    </nav>
    <div className="panes">
      <Problem {...{ problem, item, attempt, state, act, panel, setPanel }}/>
      <section className="code pane">
        <div className="code-head">
          <span className="language"><CodeXml/>{languages[problem.language]}</span>
          <div className="controls">
            {closed && !done ? <span className="save">Read only</span> : saveFailed ? <button className="danger" onClick={save}>Retry save</button> :
              <span className="save"><CloudCheck /> {dirty ? 'Saving…' : done ? 'Locked' : attempt ? 'Saved' : 'Starter'}</span>}
            <IconButton title="Reset to starter code" disabled={!!busy || readonly} onClick={() => setConfirm('Reset code?')}><RotateCcw/></IconButton>
            <IconButton title={full ? 'Restore layout' : 'Expand editor'} onClick={() => setFull(!full)}>{full ? <Minimize/> : <Maximize/>}</IconButton>
          </div>
        </div>
        <Editor code={problem.locked ? '' : code} language={problem.language} readOnly={readonly || !!busy}
          onRun={() => execute('run')} onChange={value => {
            if (item.kind !== 'practice' && value.length - code.length > 120) record('large_edit', String(value.length - code.length) + ' characters')
            setStale(true)
            setCode(value)
            setSaveFailed(false)
          }}/>
        {!readonly && item.kind !== 'practice' && <div className="policy"><ShieldCheck />{exam ? 'Exam logging on' : 'Faculty see code, runs, pastes and large edits.'}</div>}
      </section>
      <Cases {...{ problem, attempt, busy, stale }} showResults={results} setShowResults={setResults}/>
    </div>
    {confirm && !readonly && <Dialog title={confirm} close={() => setConfirm('')}>
      {confirm.startsWith('Submit') ? <>
        <p>Submitting locks this answer for review.</p>
        {!attempt?.runs.length || stale ? <p className="warn"><TriangleAlert />Submission runs tests again.</p> :
          <p>Last run passed {attempt.runs.at(-1).passed} of {attempt.runs.at(-1).total} tests.</p>}
        <div className="end"><button onClick={() => setConfirm('')}>Cancel</button><button className="primary" onClick={() => execute('submit')}>Confirm submission</button></div>
      </> : <>
        <p>This replaces your current draft.</p>
        <div className="end"><button onClick={() => setConfirm('')}>Cancel</button><button className="primary" onClick={() => { setCode(problem.starterCode); setStale(true); setConfirm('') }}>Reset</button></div>
      </>}
    </Dialog>}
  </main>
}
