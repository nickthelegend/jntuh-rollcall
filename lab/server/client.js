import { seed } from './demo.js'
import { check, mutate, runRequest, view } from './domain.js'
export { sections } from './domain.js'

const key = 'labbench.sample.v1'
let current
let local = false

async function request(action, payload) {
  const response = await fetch('/api?action=' + encodeURIComponent(action), {
    method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(payload),
    credentials: 'same-origin', cache: 'no-store', keepalive: action === 'event'
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'Lab service unavailable.')
  return data
}

function runDemo(code, tests) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../runner/worker.js', import.meta.url), {type:'module'})
    const finish = (outputs, error) => {
      clearTimeout(timer)
      worker.terminate()
      if (error) reject(new Error(error))
      else resolve(outputs)
    }
    const timer = setTimeout(() => finish(null, 'Runner timed out. Check your loops and try again.'), 10000)
    worker.onmessage = ({data}) => finish(data.outputs, data.error)
    worker.onerror = () => finish(null, 'The JavaScript runner failed to load. Reload and try again.')
    worker.postMessage({code, tests})
  })
}

// Browser storage is opt-in from the API, never a fallback on network errors.
async function sample(action, data) {
  const previous = localStorage.getItem(key)
  const db = previous ? JSON.parse(previous) : {store: seed(), id:'student'}
  const {store} = db
  if (action === 'login') {
    check(store.users.some(u => u.id === data.id), 'Unknown sample account.')
    db.id = data.id
  }
  if (action === 'logout') db.id = null
  const ctx = { me: store.users.find(u => u.id === db.id) || null, mode:'demo', now: Date.now(), examReady:true }
  let result
  if (!['state','login','logout'].includes(action)) {
    let outputs
    if (action === 'run' || action === 'submit') {
      const { problem, code } = runRequest(store, ctx, data)
      outputs = await runDemo(code, problem.tests)
      ctx.now = Date.now()
    }
    result = mutate(store, ctx, action, data, outputs).result
  }
  if (!previous || action !== 'state') localStorage.setItem(key, JSON.stringify(db))
  return { ...view(store, ctx), result }
}

async function call(action, data) {
  if (!current) {
    const response = await request('state', {})
    local = response.local === true
    if (!local) {
      current = response
      if (action === 'state') return current
    }
  }
  if (local) return navigator.locks ? navigator.locks.request(key, () => sample(action, data)) : sample(action, data)
  if (current.mode === 'demo' && (action === 'run' || action === 'submit')) {
    const task = current.assignments.find(a => a.id === data.assignmentId)
    const problem = current.problems.find(p => p.id === task?.problemId)
    check(problem && !problem.locked, 'Open a task before running it.')
    const code = data.code
    data = { ...data, outputs: await runDemo(code, problem.tests) }
  }
  return request(action, data)
}

// Serialise events and saves so older API responses cannot restore an earlier draft.
let pending = Promise.resolve()
export function api(action, data = {}) {
  const execute = async () => {
    const next = await call(action, data)
    if (next.local) { current = undefined; throw new Error('Lab storage changed. Reload the page.') }
    current = next
    return next
  }
  const result = pending.then(execute)
  pending = result.catch(() => {})
  return result
}
