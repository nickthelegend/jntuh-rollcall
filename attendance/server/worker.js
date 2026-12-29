import { pathToFileURL } from 'node:url'
import { check, scheduleNotices, stats, InputError } from './domain.js'
import { database, close, environment, save, token } from './store.js'
import { sendMessage } from './providers.js'

// Each reservation is committed before contacting the provider. All changes are
// compare-and-swap so two cron instances cannot claim the same pending attempt.
async function edit(db, transform) {
  const registers = db.collection('registers')
  for (let retry = 0; retry < 5; retry++) {
    const current = await registers.findOne({ _id: 'active' })
    check(current?.data?.mode === 'campus', 'No campus register configured.')
    const data = structuredClone(current.data)
    const value = transform(data)
    if (!value) return null
    data.version++
    try {
      await save(registers, current, data)
      return value
    } catch (error) {
      if (error.status !== 409 || retry === 4) throw error
    }
  }
}

function status(notice) {
  if (notice.acknowledgedAt || notice.followup) return
  const states = notice.deliveries.map(d => d.status)
  if (states.every(s => s === 'sent')) notice.status = 'sent'
  else if (states.some(s => ['sending', 'pending'].includes(s))) notice.status = 'queued'
  else if (states.includes('sent')) notice.status = 'partial'
  else notice.status = 'failed'
}

function claim(data, now) {
  const at = new Date(now).toISOString()
  for (const n of data.notices) {
    if (n.status !== 'queued' || n.acknowledgedAt || n.followup) continue
    for (const d of n.deliveries) {
      if (d.status === 'sending' && now - Date.parse(d.claimedAt) >= 5 * 60_000) {
        // The previous process could have crashed after sending. Require review
        // instead of resending a potentially accepted message.
        d.status = 'uncertain'
        status(n)
        return { skip: true }
      }
      if (d.status !== 'pending' || (d.nextAttempt && now < Date.parse(d.nextAttempt))) continue
      if (n.kind === 'threshold') {
        const { held, present } = stats(data, n.studentId)
        if (!held || present * 100 >= held * data.policy.threshold) {
          n.status = 'followed-up'
          n.followup = { at, note: 'Suppressed after register or threshold change.' }
          data.audit.unshift({ at, actor: 'Scheduler', action: 'suppressed', detail: n.id })
          return { skip: true }
        }
      }
      d.attempts++
      d.status = 'sending'
      d.claimedAt = at
      d.claimId = token()
      return { id: n.id, studentId: n.studentId, channel: d.channel, claimId: d.claimId }
    }
  }
  return null
}

function complete(data, job, outcome, now) {
  const notice = data.notices.find(n => n.id === job.id)
  const delivery = notice?.deliveries?.find(d => d.claimId === job.claimId)
  if (!delivery || delivery.status !== 'sending') return null
  if (outcome.receipt) {
    delivery.status = 'sent'
    delivery.receipt = outcome.receipt
  } else if (outcome.retry && delivery.attempts < 3) {
    delivery.status = 'pending'
    delivery.nextAttempt = new Date(now + delivery.attempts * 30 * 60_000).toISOString()
  } else {
    delivery.status = outcome.uncertain ? 'uncertain' : 'failed'
  }
  delivery.updatedAt = new Date(now).toISOString()
  status(notice)
  return true
}

export async function runWorker(db, {
  now = Date.now(), enabled = false, sender = sendMessage, limit = 40
} = {}) {
  const count = await edit(db, data => scheduleNotices(data, now))
  const summary = { scheduled: count || 0, accepted: 0, errors: 0 }
  if (!enabled) return summary
  for (let index = 0; index < limit; index++) {
    const job = await edit(db, data => claim(data, now))
    if (!job) break
    if (job.skip) continue
    const account = await db.collection('accounts').findOne({
      role: 'guardian', studentId: job.studentId, disabled: false
    })
    const contact = account?.contact
    const outcome = {}
    if (contact?.verifiedAt && contact.consentAt && contact.channels.includes(job.channel)) {
      try {
        outcome.receipt = await sender(job.channel, contact)
      } catch (error) {
        // Retry explicit rejections. Ambiguous transport failures need a human
        // to inspect the provider logs before anyone risks duplicate delivery.
        if (error instanceof InputError || error.responseCode) outcome.retry = true
        else outcome.uncertain = true
      }
    }
    if (outcome.receipt) summary.accepted++
    else summary.errors++
    await edit(db, data => complete(data, job, outcome, now))
  }
  return summary
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    check(environment() === 'campus', 'Worker requires a private campus deployment.')
    const enabled = process.env.DELIVERY_ENABLED === 'true'
    const report = await runWorker(await database(), { enabled })
    console.log(JSON.stringify({ enabled, ...report }))
    if (report.errors) process.exitCode = 1
  } catch (error) {
    console.error(error instanceof InputError ? error.message : 'Worker interrupted. Check the database and provider logs.')
    process.exitCode = 1
  } finally {
    await close()
  }
}
