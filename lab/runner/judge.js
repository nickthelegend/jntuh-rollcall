import { setTimeout as pause } from 'node:timers/promises'
import { InputError, check } from '../server/domain.js'
import { privateHost } from '../server/security.js'

const base64 = value => Buffer.from(value).toString('base64')
const decode = value => Buffer.from(value || '', 'base64').toString('utf8')
const defaultIds = { javascript: 63, c: 50, python: 71 }

// The API never interprets student source. A network-isolated Judge0 appliance
// handles one fresh submission per test and returns untrusted text only.
export async function judge({ problem, code }, env = process.env) {
  check(env.JUDGE0_URL, 'The campus runner is not configured.', 503)
  const origin = new URL(env.JUDGE0_URL)
  check(privateHost(origin.hostname) && ['http:', 'https:'].includes(origin.protocol),
    'A private campus runner is required.', 503)
  const headers = { 'Content-Type':'application/json' }
  if (env.JUDGE0_TOKEN) headers['X-Auth-Token'] = env.JUDGE0_TOKEN
  const signal = AbortSignal.timeout(30000)
  async function api(path, body) {
    const url = new URL('/submissions' + path + '?base64_encoded=true', origin)
    const res = await fetch(url, { method: body ? 'POST' : 'GET', body: JSON.stringify(body),
      signal, headers, redirect:'error' })
    if (!res.ok) throw new Error('Judge unavailable')
    return res.json()
  }
  async function run({input}) {
    const source = problem.language === 'javascript' ?
      code + '\n;process.stdout.write(String(solve(require("fs").readFileSync(0, "utf8"))))' : code
    const {token} = await api('/', {
      language_id: Number(env['JUDGE0_' + problem.language.toUpperCase() + '_ID'] || defaultIds[problem.language]),
      source_code: base64(source), stdin: base64(input),
      cpu_time_limit: 2, wall_time_limit: 5, memory_limit: 131072, max_file_size: 64, enable_network: false
    })
    if (typeof token !== 'string' || !/^[a-zA-Z0-9-]+$/.test(token)) throw new Error('Missing token')
    while (!signal.aborted) {
      await pause(500, undefined, {signal})
      const result = await api('/' + token)
      const status = result.status?.id
      if (!status || status === 13) throw new Error('Judge unavailable')
      if (status < 3) continue
      if (status === 3) return { actual: decode(result.stdout) }
      return { error: (decode(result.compile_output) || decode(result.stderr) || result.status.description).slice(0, 500) }
    }
    throw new Error('Run timeout')
  }
  try { return await Promise.all(problem.tests.map(run)) }
  catch { throw new InputError('Campus runner unavailable. Your work has not been submitted. Retry before the deadline.', 503) }
}
