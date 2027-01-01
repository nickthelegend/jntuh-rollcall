import { seed, demoAction, demoView } from './demo.js'

const storageKey = 'rollcall.sample.v2'
let local = false
let pending
let version
let section
let memory
function load() {
  try {
    const raw = localStorage.getItem(storageKey)
    if (raw) {
      const saved = JSON.parse(raw)
      if (saved.mode === 'demo' && saved.user && Array.isArray(saved.sessions) &&
          (!memory || saved.version >= memory.version)) return saved
    }
  } catch { /* private browsing may block browser storage */ }
  return memory ? structuredClone(memory) : seed()
}

function sample(action, payload) {
  const data = load()
  if (action && version !== data.version) throw new Error('This demo changed in another tab. Refresh before saving.')
  const result = action ? demoAction(data, action, payload) : demoView(data)
  memory = data
  try {
    localStorage.setItem(storageKey, JSON.stringify(data))
  } catch {
    result.storageWarning = 'Browser storage is unavailable. Sample changes last for this tab only.'
  }
  return result
}

async function request(action, payload = {}) {
  if (local) return sample(action, payload)
  let response
  try {
    response = await fetch('/api/index?action=' + encodeURIComponent(action || 'open') +
      (!action && section ? '&section=' + encodeURIComponent(section) : ''), {
      cache: 'no-store', credentials: 'same-origin',
      ...(action && { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ payload, version, view: section }) })
    })
  } catch {
    throw new Error('Cannot reach the attendance server. Reconnect and retry.')
  }
  const result = await response.json().catch(() => ({}))
  if (!response.ok || !result.mode) throw new Error(result.error || 'Attendance is unavailable. Please retry.')
  if (!action && result.mode === 'demo-local') {
    local = true
    return sample()
  }
  return result
}

function remember(result) {
  version = result.version
  section = result.viewing
  return result
}

// The campus service sends one section at a time.
export function open(sectionId) {
  if (sectionId) section = sectionId
  // StrictMode mounts the app twice. Avoid racing two initial session cookies.
  pending ??= request().then(remember).finally(() => { pending = undefined })
  return pending
}
export async function send(action, payload = {}) {
  return remember(await request(action, payload))
}
