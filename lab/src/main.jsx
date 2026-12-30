import { useState, useEffect, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { X } from 'lucide-react'
import '@fontsource-variable/geist'
import '@fontsource-variable/manrope'
import '@fontsource-variable/jetbrains-mono'
import './style.css'
import { api } from '../server/client'
import { Empty, Header, IconButton, Login, find, future, remaining } from './components'
import { Assignments, Bank } from './Course'
import Monitor from './Monitor'
import Workspace from './Workspace'

function App() {
  const [state, setState] = useState(null)
  const [selection, setSelection] = useState('')
  const [page, setPage] = useState('')
  const [toast, setToast] = useState(null)
  const [locked, setLocked] = useState(false)
  const [failed, setFailed] = useState(false)
  const timer = useRef(null)
  const beforeLeave = useRef(null)
  const notify = useCallback((message, error = false) => {
    setToast({ message, error })
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setToast(null), error ? 8000 : 4500)
  }, [])
  const act = useCallback(async (action, payload) => {
    try {
      const next = await api(action, payload)
      setState(next)
      setFailed(false)
      return next
    } catch (error) {
      if (action === 'state') setFailed(true)
      else notify(error instanceof TypeError ? 'Connection lost. Please retry.' : error.message, true)
      return null
    }
  }, [notify])
  useEffect(() => {
    act('state')
    return () => clearTimeout(timer.current)
  }, [])
  const student = state?.me?.role === 'student'
  const validPages = student ? ['workspace', 'assignments'] : ['monitor', 'assignments', 'bank']
  const section = validPages.includes(page) ? page : validPages[0]
  const assignments = state?.assignments || []
  const item = find(assignments, selection) || assignments.find(a => !future(a) && remaining(a) > 0) || assignments[0]
  const problem = item && find(state.problems, item.problemId)
  useEffect(() => {
    if (item && !selection) setSelection(item.id)
  }, [item?.id, selection])
  const attempt = state?.attempts.find(a => a.assignmentId === item?.id && a.studentId === state.me?.id)
  useEffect(() => {
    if (!state?.me) return
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') act('state')
    }, section === 'monitor' ? 5000 : 20000)
    return () => clearInterval(interval)
  }, [section, state?.me?.id])
  useEffect(() => {
    if (section === 'workspace' && student && item && !attempt && item.kind !== 'exam' && !future(item) && remaining(item) > 0) {
      act('start', { assignmentId: item.id })
    }
  }, [section, state?.me?.id, item?.id, attempt?.id])
  async function navigate(next, selected) {
    if (locked || (beforeLeave.current && !await beforeLeave.current())) return
    if (selected) setSelection(selected)
    setPage(next)
    window.scrollTo(0, 0)
  }
  async function changeRole(id, password) {
    if (locked || (beforeLeave.current && !await beforeLeave.current())) return
    const next = await act(id ? 'login' : 'logout', { id, password })
    if (next) {
      setPage('')
      setLocked(false)
      setSelection('')
      setToast(null)
    }
  }
  if (!state) return <Empty title={failed ? 'Unable to open Labbench.' : 'Opening Labbench…'}
    action={failed ? () => act('state') : null} label="Retry"/>
  return <>
    {!state.me ? <Login state={state} changeRole={changeRole}/> : <>
      <Header state={state} page={section} navigate={navigate} disabled={locked} changeRole={changeRole}/>
      {failed && <button className="offline" onClick={() => act('state')}>Connection lost. Retry</button>}
      {section === 'assignments' && <Assignments {...{ state, act, navigate, notify }}/>}
      {section === 'bank' && !student && <Bank {...{ state, act, navigate, notify }}/>}
      {section === 'monitor' && !student && <Monitor {...{ state, item, problem, act, navigate, failed }}/>}
      {section === 'workspace' && student && (item && problem ?
        <Workspace key={state.me.id + item.id} {...{ item, problem, attempt, state, act, notify, setLocked, beforeLeave, navigate }}/>
        : <Empty title="No assigned work yet." action={() => act('state')} label="Refresh"/>)}
    </>}
    {toast && createPortal(<div role="alert" className={'toast' + (toast.error ? ' error' : '')}>
      {toast.message}<IconButton title="Dismiss" onClick={() => setToast(null)}><X/></IconButton></div>, (toast.error && document.querySelector('dialog[open]')) || document.body)}
  </>
}
createRoot(document.getElementById('root')).render(<App/>)
