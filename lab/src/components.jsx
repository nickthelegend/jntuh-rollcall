import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Check, ChevronDown, CodeXml, GraduationCap, LayoutList, LogOut, Monitor, ShieldCheck, X } from 'lucide-react'

export const languages = { javascript: 'JavaScript', python: 'Python', c: 'C' }
export const kinds = { lab: 'Lab', practice: 'Practice', exam: 'Exam' }
export const format = date => new Date(date).toLocaleString('en-IN', {
  timeZone: 'Asia/Kolkata', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
})
export const initials = name => name.split(' ').slice(-2).map(s => s[0]).join('')
export const find = (items, id) => items.find(item => item.id === id)
export const submitted = attempt => attempt?.status === 'submitted'
// Historical attempts do not always record whether the last save changed the code.
export const needsRun = attempt => !!attempt?.runs.length && !submitted(attempt) && attempt.changedSinceRun !== false
export const remaining = item => Math.ceil((Date.parse(item.dueAt) - Date.now()) / 1000)
export const future = item => Date.parse(item.opensAt) > Date.now()
export const status = (item, attempt) => submitted(attempt) ? 'Submitted' :
  future(item) ? 'Upcoming' : remaining(item) <= 0 ? 'Closed' : attempt ? 'In progress' : 'Open'

export function IconButton({ title, children, ...rest }) {
  return <button type="button" className="icon" title={title} aria-label={title} {...rest}>{children}</button>
}

export function Dialog({ title, close, children, wide = false }) {
  const ref = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={ref} aria-label={title} className={wide ? 'wide' : ''} onCancel={close}>
    <div className="row heading"><h2>{title}</h2><IconButton title="Close" onClick={close}><X /></IconButton></div>
    {children}
  </dialog>
}

export function Header({ state, navigate, page, changeRole, disabled }) {
  const [open, setOpen] = useState(false)
  const { me } = state
  const student = me.role === 'student'
  const menu = useRef(null)
  useEffect(() => {
    function dismiss(e) {
      if (e.key === 'Escape' || (e.type === 'pointerdown' && !menu.current.contains(e.target))) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', dismiss)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', dismiss)
    }
  }, [])
  const tabs = student ? [['workspace', CodeXml, 'Workspace'], ['assignments', LayoutList, 'Assignments']]
    : [['monitor', Monitor, 'Monitor'], ['assignments', LayoutList, 'Assignments'], ['bank', GraduationCap, 'Problems']]
  return <header>
    <div className="brand"><img src="/labbench.svg" alt="" width="32" height="32"/>Labbench</div>
    <nav>{tabs.map(([id, Icon, label]) =>
      <button key={id} disabled={disabled} aria-current={page === id ? 'page' : undefined}
        onClick={() => navigate(id)}><Icon />{label}</button>)}</nav>
    <div ref={menu} className="account">
      {state.mode === 'demo' && <button disabled={disabled} className="demo" onClick={() => setOpen(!open)}>Demo<ChevronDown /></button>}
      <button className="identity" disabled={disabled} aria-expanded={open} onClick={() => setOpen(!open)}
        aria-label="Account and roles"><span className="avatar">{initials(me.name)}</span>
        <span className="identity-text"><b>{me.name}</b><span className="muted">{me.role}</span></span><ChevronDown /></button>
      {open && <div className="popup">
        <strong>{me.name}</strong>
        <span className="muted">JNTUH · {me.section}</span>
        {state.mode === 'demo' ? <>
          <span className="notice">Demo only. Use fictional data.</span>
          {[['student', CodeXml], ['faculty', Monitor], ['coordinator', GraduationCap]].map(([role, Icon]) =>
            <button key={role} aria-current={role === me.role ? 'true' : undefined}
              onClick={() => { setOpen(false); if (me.role !== role) changeRole(role) }}><Icon/>{role}{role === me.role && <Check />}</button>)}
        </> : <button onClick={() => changeRole(null)}><LogOut /> Sign out</button>}
      </div>}
    </div>
  </header>
}

export function Comments({ attempt, state, act }) {
  const [text, setText] = useState('')
  const item = attempt && find(state.assignments, attempt.assignmentId)
  const [sending, setSending] = useState(false)
  async function reply(e) {
    e.preventDefault()
    setSending(true)
    const success = await act('comment', { attemptId: attempt.id, text: text.trim() })
    if (success) setText('')
    setSending(false)
  }
  return <div className="comments">
    {!attempt?.comments.length && <span className="muted">No feedback yet.</span>}
    {attempt?.comments.map(({ authorId, at, text }, index) =>
      <article key={index} className={authorId === state.me.id ? 'mine' : ''}>
        <div className="row"><strong>{find(state.users, authorId)?.name || 'Instructor'}</strong><time>{format(at)}</time></div>
        <p>{text}</p>
      </article>)}
    {item?.kind === 'exam' && remaining(item) > 0 ? <span className="muted">Comments open after the exam closes.</span> : attempt ? <form onSubmit={reply}><textarea maxLength={1000} rows={3} value={text} onChange={e => setText(e.target.value)}
      aria-label="Comment" placeholder="Write a comment…" required/>
      <button className="primary" disabled={!text.trim() || sending}>Send <ArrowRight /></button></form> : <span>Start the assignment to comment.</span>}
  </div>
}

export function Login({ state, changeRole }) {
  return <main className="center sign-in">
    <form onSubmit={e => {
      e.preventDefault()
      const data = new FormData(e.currentTarget)
      changeRole(data.get('id'), data.get('password'))
    }}>
      <div className="brand"><img src="/labbench.svg" alt="" width="32" height="32"/>Labbench</div>
      <h1>Sign in</h1>
      <label>University ID<input name="id" required autoComplete="username"/></label>
      <label>Password<input name="password" type="password" required autoComplete="current-password"/></label>
      <button className="primary">Sign in <ArrowRight /></button>
      {state.mode === 'demo' && <button type="button" onClick={() => changeRole('student')}>Try the student demo</button>}
    </form>
  </main>
}

export function Empty({ title, action, label }) {
  return <main className="center"><ShieldCheck size={30}/><span>{title}</span>
    {action && <button className="secondary" onClick={action}>{label}</button>}</main>
}
