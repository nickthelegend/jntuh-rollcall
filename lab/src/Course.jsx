import { useEffect, useRef, useState } from 'react'
import { ArrowRight, BookMarked, CalendarClock, CalendarDays, ChevronRight, CircleCheck, FileUp,
  FilePlus2, Layers, Minus, Plus, Repeat2, Search, ShieldCheck, Users, X } from 'lucide-react'
import { sections } from '../server/client'
import { Dialog, IconButton, find, format, kinds, languages, status, submitted } from './components'

const types = { lab: Layers, practice: Repeat2, exam: ShieldCheck }
const dateInput = offset => new Date(Date.now() + (offset + 330) * 60000).toISOString().slice(0, 16)
const instant = value => new Date(value + ':00+05:30').toISOString()

export function SearchBox({ value, onChange, placeholder = 'Search' }) {
  return <label className="search"><Search /><input type="search" aria-label={placeholder} value={value}
    onChange={e => onChange(e.target.value)} placeholder={placeholder}/></label>
}

function Receipt({ item, dismiss, navigate }) {
  const receipt = useRef(null)
  useEffect(() => {
    // Posting from a row deep in the bank restores scroll to that row on dialog close.
    if (item) {
      window.scrollTo(0, 0)
      receipt.current?.focus({ preventScroll: true })
    }
  }, [item])
  if (!item) return null
  return <div className="post-receipt" ref={receipt} tabIndex={-1}>
    <CircleCheck/>
    <div role="status"><strong>Assignment posted.</strong><small>{item.title} · {item.section}</small></div>
    <button onClick={() => navigate('monitor', item.id)}>View assignment <ArrowRight/></button>
    <IconButton title="Dismiss" onClick={dismiss}><X/></IconButton>
  </div>
}

function Post({ state, act, close, problem, posted }) {
  const [section, setSection] = useState(state.me.section)
  const students = state.users.filter(u => u.role === 'student' && u.section === section).length
  const [confirmed, confirmEmpty] = useState(false)
  const [selected, setSelected] = useState(problem?.id || state.problems[0].id)
  const [kind, setKind] = useState('lab')
  const [extra, setExtra] = useState([])
  const [pending, setPending] = useState(false)
  const [starts] = useState(() => dateInput(0))
  const [ends] = useState(() => dateInput(2880))
  const first = find(state.problems, selected)
  const options = state.problems.filter(p => p.course === first.course && p.id !== selected)
  async function post(e) {
    e.preventDefault()
    const data = Object.fromEntries(new FormData(e.currentTarget))
    if (!students && !confirmed) return
    setPending(true)
    const next = await act('post', { ...data, opensAt: instant(data.opensAt), dueAt: instant(data.dueAt),
      problemId: selected, kind, ...(kind === 'practice' && { problemIds:[selected, ...extra] }) })
    setPending(false)
    if (next) {
      close()
      const id = next.result?.postedId
      posted(next.assignments.find(a => a.id === id || a.id.startsWith(id + '@')) ?? next.assignments[0])
    }
  }
  return <Dialog title="New assignment" close={close} wide>
    <form onSubmit={post}>
      <div className="pair">
        <label>Type<select aria-label="Type" value={kind} onChange={e => setKind(e.target.value)}>
          <option value="lab">Regular lab</option><option value="practice">Daily practice</option><option value="exam">External exam</option>
        </select></label>
        <label>Section<select name="section" value={section} onChange={e => {
          setSection(e.target.value)
          confirmEmpty(false)
        }}>
          {(state.me.role === 'coordinator' ? sections : [state.me.section]).map(x => <option key={x}>{x}</option>)}
        </select></label>
      </div>
      <div className={'audience' + (students ? '' : ' warn')} aria-live="polite">
        <Users/>{students ? students + (students === 1 ? ' student' : ' students') + ' in ' + section : 'No students enrolled in ' + section}
      </div>
      {!students && <label className="check"><input type="checkbox" checked={confirmed} required
        onChange={e => confirmEmpty(e.target.checked)}/>Post before students enrol</label>}
      <label>Problem<select value={selected} onChange={e => { setSelected(e.target.value); setExtra([]) }}>
        {state.problems.map(p => <option key={p.id} value={p.id}>{p.title} · {p.course}</option>)}
      </select></label>
      {kind === 'practice' && <fieldset>
        <legend>Daily rotation · midnight IST</legend>
        <span className="muted">Day 1 · {first.title}. Add problems in order. The sequence repeats.</span>
        {options.map(p => <label className="check" key={p.id}>
          <input type="checkbox" checked={extra.includes(p.id)}
            onChange={e => setExtra(e.target.checked ? [...extra, p.id] : extra.filter(x => x !== p.id))}/>
          {p.title}{extra.includes(p.id) ? ' · Day ' + (extra.indexOf(p.id) + 2) : ''}
        </label>)}
      </fieldset>}
      {kind === 'exam' && <small>{state.mode === 'demo' ? 'Demo exams use a regular browser.' :
        'Use a new problem. Safe Exam Browser is required.'} Comments open after the deadline.</small>}
      <label>Assignment title (optional)<input name="title" maxLength={120} placeholder={kind === 'practice' ? 'Use each problem’s title' : first.title}/></label>
      <div className="pair">
        <label>Opens (IST)<input name="opensAt" type="datetime-local" required defaultValue={starts}/></label>
        <label>Due (IST)<input name="dueAt" type="datetime-local" required defaultValue={ends}/></label>
      </div>
      <div className="end"><button className="primary" disabled={pending || (!students && !confirmed)}>{pending ? 'Posting…' : 'Post assignment'} <ArrowRight/></button></div>
    </form>
  </Dialog>
}

export function Assignments({ state, act, navigate, notify }) {
  const [posting, setPosting] = useState(false)
  const [published, posted] = useState(null)
  const [filter, setFilter] = useState('')
  const [search, setSearch] = useState('')
  const items = state.assignments.filter(item => (!filter || item.kind === filter) &&
    [item.title, item.section, find(state.problems, item.problemId)?.course].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  const student = state.me.role === 'student'
  const completed = items.filter(item => state.attempts.some(a => a.assignmentId === item.id && submitted(a))).length
  return <main className="page">
    <div className="page-title"><h1>Assignments</h1>
      {student ? <span className="tally"><CircleCheck/>{completed} of {items.length} submitted</span> :
        state.problems.length ? <button className="primary" onClick={() => setPosting(true)}><Plus/>New assignment</button> :
          <button className="primary" onClick={() => navigate('bank')}>Add problems</button>}
    </div>
    <Receipt item={published} dismiss={() => posted(null)} navigate={navigate}/>
    <div className="tools">
      <div className="filters">{[['', 'All'], ['lab', 'Labs'], ['practice', 'Daily practice'], ['exam', 'Exams']].map(([key, name]) =>
        <button key={key} aria-pressed={key === filter} onClick={() => setFilter(key)}>{name}</button>)}</div>
      <SearchBox value={search} onChange={setSearch} placeholder="Find assignment"/>
    </div>
    <div className="records">
      {items.map(item => {
        const Icon = types[item.kind]
        const attempts = state.attempts.filter(x => x.assignmentId === item.id)
        const progress = status(item, student ? attempts[0] : null)
        const question = find(state.problems, item.problemId)
        return <button className="record assignment" key={item.id} onClick={() => navigate(student ? 'workspace' : 'monitor', item.id)}>
          <div className="record-main"><Icon className={item.kind}/><span><b>{item.title}</b><small>{question?.course} · {item.section}</small></span></div>
          <span className="kind">{kinds[item.kind]}</span>
          <span className="date"><CalendarClock/>{progress === 'Upcoming' ? 'Opens ' + format(item.opensAt) : 'Due ' + format(item.dueAt)}</span>
          <span className={progress === 'Submitted' ? 'success' : 'status'}>
            {student ? progress : attempts.filter(submitted).length + ' submitted'}
          </span>
          <ChevronRight/>
        </button>
      })}
      {!items.length && <p className="blank">{search || filter ? 'No matching assignments.' : 'No assignments posted yet.'}</p>}
    </div>
    {!!items.length && <small className="foot"><CalendarDays/>All times in IST</small>}
    {posting && <Post {...{ state, act, posted }} close={() => setPosting(false)}/>}
  </main>
}

const starters = {
  javascript: 'function solve(input) {\n  // Return a string.\n}',
  python: '# Read standard input and print the result.\n',
  c: '#include <stdio.h>\nint main(void) {\n  return 0;\n}',
}

function AddProblem({ state, act, notify, close }) {
  const [language, setLanguage] = useState('javascript')
  const [count, setCount] = useState(1)
  const [pending, setPending] = useState(false)
  async function save(e) {
    e.preventDefault()
    const data = Object.fromEntries(new FormData(e.currentTarget))
    const tests = Array.from({ length: count }, (_, i) => ({ input: data['input' + i], expected: data['expected' + i], hidden: !!data['hidden' + i] }))
    setPending(true)
    const success = await act('import', { problems: [{ ...data, tests, language }] })
    setPending(false)
    if (success) {
      close()
      notify('Problem added.')
    }
  }
  return <Dialog title="New problem" close={close} wide>
    <form onSubmit={save}>
      <label>Title<input name="title" required maxLength={120}/></label>
      <label>Course<input name="course" maxLength={100} list="courses" required placeholder="Data Structures"/></label>
      <datalist id="courses">{[...new Set(state.problems.map(x => x.course))].map(x => <option key={x}>{x}</option>)}</datalist>
      <div className="pair">
        <label>Difficulty<select name="difficulty"><option>Easy</option><option>Medium</option><option>Hard</option></select></label>
        <label>Language<select onChange={e => setLanguage(e.target.value)} value={language}>
          {Object.entries(languages).map(([id, name]) => <option key={id} value={id} disabled={id !== 'javascript' && state.mode === 'demo'}>{name}</option>)}
        </select></label>
      </div>
      <label>Problem statement<textarea rows={4} name="description" maxLength={6000} required/></label>
      <label>Starter code<textarea key={language} className="monospace" rows={4} name="starterCode" maxLength={8000} defaultValue={starters[language]}/></label>
      <fieldset>
        <legend>Test cases</legend>
        {Array.from({ length: count }, (_, i) => <div className="pair" key={i}>
          <label>Input {i + 1}<textarea name={'input' + i} maxLength={2000} rows={2}/></label>
          <label>Expected {i + 1}<textarea name={'expected' + i} maxLength={2000} rows={2}/></label>
          {state.mode === 'campus' && i > 0 && <label className="check"><input type="checkbox" name={'hidden' + i}/>Hidden test (place last)</label>}
        </div>)}
        <div className="row">
          <button type="button" disabled={count >= 8} onClick={() => setCount(count + 1)}><Plus/>Add case</button>
          <button type="button" disabled={count <= 1} onClick={() => setCount(count - 1)}><Minus/>Remove last</button>
        </div>
      </fieldset>
      <button disabled={pending} className="primary">Save problem</button>
    </form>
  </Dialog>
}

function Import({ state, act, close, notify }) {
  const file = useRef(null)
  const [json, setJson] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  async function loadPack(c) {
    try {
      const module = c ? await import('../examples/r22-cs306pc-c.json') : await import('../examples/r22-cs306pc.json')
      setJson(JSON.stringify(module.default, null, 2))
      setError('')
    } catch {
      setError('Could not load the practice pack. Retry or choose a JSON file.')
    }
  }
  async function read(e) {
    const upload = e.target.files?.[0]
    if (!upload) return
    if (upload.size > 500000) return setError('Choose a file under 500 KB.')
    try {
      setJson(await upload.text())
      setError('')
    } catch {
      setError('File unreadable. Paste the JSON below.')
    }
  }
  async function submit(e) {
    e.preventDefault()
    let problems
    try {
      const value = JSON.parse(json)
      problems = Array.isArray(value) ? value : value.problems
      if (!Array.isArray(problems) || !problems.length) throw new Error()
    } catch {
      setError('Provide an array of problems. See the example file.')
      return
    }
    setError('')
    setPending(true)
    const next = await act('import', { problems })
    setPending(false)
    if (next) {
      close()
      notify('Imported ' + problems.length + ' problem' + (problems.length === 1 ? '.' : 's.'))
    }
  }
  return <Dialog title="Import course problems" wide close={close}>
    <form onSubmit={submit}>
      <div className="row"><button className="secondary" type="button" onClick={() => file.current.click()}><FileUp/>Choose JSON</button>
        <input ref={file} hidden type="file" accept="application/json,.json" onChange={read} />
        <a href="/course-example.json" download>Download example</a></div>
      <fieldset>
        <legend>R22 · CS306PC Data Structures Lab</legend>
        <small>Six original exercises for faculty review.</small>
        <div className="row">
          <button type="button" className="secondary" onClick={() => loadPack(false)}>Load JavaScript pack</button>
          {state.mode === 'campus' && <button type="button" className="secondary" onClick={() => loadPack(true)}>Load C pack</button>}
        </div>
      </fieldset>
      <label>Course JSON · up to 30 problems<textarea rows={10} required value={json}
        placeholder="Paste approved exercises here" className="monospace" onChange={e => setJson(e.target.value)}/></label>
      {error && <div role="alert" className="danger">{error}</div>}
      <button className="primary" disabled={pending}>Import problems</button>
    </form>
  </Dialog>
}

export function Bank({ state, act, notify, navigate }) {
  const [published, posted] = useState(null)
  const [search, setSearch] = useState('')
  const [course, setCourse] = useState('')
  const [dialog, setDialog] = useState('')
  const [selected, setSelected] = useState(null)
  const props = { state, act, notify, close: () => setDialog('') }
  const items = state.problems.filter(p => (!course || p.course === course) &&
    p.title.toLowerCase().includes(search.trim().toLowerCase()))
  return <main className="page">
    <div className="page-title"><h1>Problem bank</h1><div className="end">
      <button className="secondary" onClick={() => setDialog('import')}><FileUp/>Import</button>
      <button className="primary" onClick={() => setDialog('new')}><FilePlus2/>New problem</button>
    </div></div>
    <Receipt item={published} dismiss={() => posted(null)} navigate={navigate}/>
    <div className="tools">
      <select aria-label="Course" value={course} onChange={e => setCourse(e.target.value)}>
        <option value="">All courses</option>{[...new Set(state.problems.map(p => p.course))].map(c => <option key={c}>{c}</option>)}
      </select>
      <SearchBox value={search} onChange={setSearch} placeholder="Find problem"/>
    </div>
    <div className="records">
      {items.map(p => <button key={p.id} className="record bank" onClick={() => { setSelected(p); setDialog('view') }}>
        <div className="record-main"><BookMarked/><span><b>{p.title}</b><small>{p.course}</small></span></div>
        <span className={'difficulty ' + p.difficulty}>{p.difficulty}</span>
        <span className="language-label">{languages[p.language]}</span><span className="tests-label">{p.tests.length} test cases</span><ChevronRight/>
      </button>)}
      {!items.length && <p className="blank">No problems found.</p>}
    </div>
    {dialog === 'new' && <AddProblem {...props}/>}
    {dialog === 'import' && <Import {...props}/>}
    {dialog === 'post' && <Post {...props} problem={selected} posted={posted}/>}
    {dialog === 'view' && <Dialog title={selected.title} wide close={props.close}>
      <small>{selected.course} · {languages[selected.language]}</small>
      <p className="statement">{selected.description}</p><pre>{selected.starterCode}</pre>
      {selected.tests.map((test, i) => <div key={i} className="run-log"><pre>{test.input || '""'}</pre><ArrowRight/><pre>{test.expected || '""'}</pre></div>)}
      <div className="end"><button className="primary" onClick={() => setDialog('post')}>Assign problem <ArrowRight/></button></div>
    </Dialog>}
  </main>
}
