import { pathToFileURL } from 'node:url'
import { alertAt, check, isEnrolled, scheduleNotices, stats, today, InputError } from './domain.js'
import { database, close, environment, token } from './store.js'
import { edit, load } from './register.js'
import { checkMessage, sendMessage } from './providers.js'

function status(notice) {
  if (notice.acknowledgedAt || notice.followup) return
  const states = notice.deliveries.map(d => d.status)
  if (states.every(s => s === 'sent')) notice.status = 'sent'
  else if (states.some(s => ['sending', 'pending'].includes(s))) notice.status = 'queued'
  else if (states.includes('sent')) notice.status = 'partial'
  else notice.status = 'failed'
}

// Why a waiting low attendance alert should no longer be sent.
function outdated(data, n) {
  if (n.kind !== 'threshold') return ''
  const { held, present } = stats(data, n.studentId)
  if (!held || present * 100 >= held * data.policy.threshold) return 'Suppressed after register or threshold change.'
  if (n.absentOn && !data.sessions.some(s =>
    s.date === n.absentOn && !s.cancelled && s.marks[n.studentId] === 'absent')) {
    return 'Suppressed because the absence was corrected.'
  }
  // After an outage a guardian should get one message, not one for every missed day.
  if (data.notices.some(o => o !== n && o.studentId === n.studentId && o.kind === n.kind &&
    o.status === 'queued' && o.createdAt > n.createdAt)) return 'Replaced by a newer alert.'
  return ''
}

// Each reservation is committed before contacting the provider, so two workers
// cannot claim the same attempt.
function claim(data, now) {
  const at = new Date(now).toISOString()
  for (const n of data.notices) {
    if (n.status !== 'queued' || n.acknowledgedAt || n.followup || Date.parse(n.notBefore) > now) continue
    const student = data.students.find(s => s.id === n.studentId && isEnrolled(s))
    if (!student) continue
    for (const d of n.deliveries) {
      if (d.status === 'sending' && now - Date.parse(d.claimedAt) >= 5 * 60_000) {
        // The previous process could have crashed after sending. Require review
        // instead of resending a potentially accepted message.
        d.status = 'uncertain'
        status(n)
        return { skip: true }
      }
      if (d.status !== 'pending' || (d.nextAttempt && now < Date.parse(d.nextAttempt))) continue
      const reason = outdated(data, n)
      if (reason) {
        n.status = 'followed-up'
        n.followup = { at, note: reason }
        data.audit.unshift({ at, actor: 'Scheduler', action: 'suppressed', detail: n.id })
        return { skip: true }
      }
      d.attempts++
      d.status = 'sending'
      d.claimedAt = at
      d.claimId = token()
      return { id: n.id, studentId: n.studentId, channel: d.channel, claimId: d.claimId,
        kind: n.kind, name: student.name }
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
    delivery.sentAt = new Date(now).toISOString()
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

// Matching notices, grouped by the student's current section.
async function bySection(db, students, filter) {
  const rows = await db.collection('notices').find({ ...filter, removed: null }).toArray()
  const home = new Map(students.map(s => [s.id, s.sectionId]))
  return Map.groupBy(rows.filter(n => home.has(n.studentId)), n => home.get(n.studentId))
}

const HOUR = 3_600_000
async function updateReceipts(db, students, checker, now, summary) {
  const waiting = d => d.channel === 'whatsapp' && d.status === 'sent' && !d.readAt
  // Ask twice an hour on the first day, then every six hours for a week.
  const due = d => !d.checkedAt ||
    now - Date.parse(d.checkedAt) >= (now - Date.parse(d.sentAt) < 24 * HOUR ? HOUR / 2 : 6 * HOUR)
  const week = new Date(now - 7 * 24 * HOUR).toISOString()
  let budget = 100
  for (const [sectionId, notices] of await bySection(db, students, { createdAt: { $gte: week } })) {
    const found = new Map()
    for (const d of notices.flatMap(n => n.deliveries ?? [])) {
      if (!waiting(d) || !due(d) || budget <= 0) continue
      budget--
      try {
        found.set(d.receipt, await checker(d.receipt))
      } catch {
        // Try again at the next interval. The message itself is not affected.
        found.set(d.receipt, {})
      }
    }
    if (!found.size) continue
    await edit(db, () => ({ sections: [sectionId], classes: false }), data => {
      for (const n of data.notices) {
        for (const d of n.deliveries ?? []) {
          const result = waiting(d) && found.get(d.receipt)
          if (!result) continue
          d.checkedAt = new Date(now).toISOString()
          if (['delivered', 'read'].includes(result.status)) d.deliveredAt ??= result.at
          if (result.status === 'read') d.readAt = result.at
          if (['failed', 'undelivered'].includes(result.status)) {
            d.status = 'failed'
            status(n)
          }
        }
      }
      return {}
    })
    summary.checked += found.size
  }
}

export async function runWorker(db, {
  now, enabled = false, sender = sendMessage, checker = checkMessage, limit = 100
} = {}) {
  const time = () => now ?? Date.now()
  const summary = { scheduled: 0, accepted: 0, errors: 0, checked: 0 }
  const active = await load(db)
  check(active, 'No campus register configured.')
  const { sections, students, policy, scheduled } = active.data
  const date = today(time())
  // Reviewing a whole section is the heaviest job, so it happens once a day.
  if (time() >= alertAt(policy, time())) {
    for (const { id } of sections) {
      if (scheduled?.[id] === date) continue
      const done = await edit(db, () => ({ sections: [id] }), data => {
        if (data.scheduled?.[id] === date) return null
        data.scheduled = { ...data.scheduled, [id]: date }
        return { count: scheduleNotices(data, time(), data.sections.filter(s => s.id === id)) }
      })
      summary.scheduled += done?.count ?? 0
    }
  }
  if (!enabled) return summary
  for (const sectionId of (await bySection(db, students, { status: 'queued' })).keys()) {
    while (limit > 0) {
      let job
      await edit(db, () => ({ sections: [sectionId] }), data => {
        job = claim(data, time())
        return job && {}
      })
      if (!job) break
      if (job.skip) continue
      limit--
      const account = await db.collection('accounts').findOne({
        role: 'guardian', studentId: job.studentId, disabled: false
      })
      const contact = account?.hash && account.contact
      const outcome = {}
      if (contact?.verifiedAt && contact.consentAt && contact.channels.includes(job.channel)) {
        try {
          outcome.receipt = await sender(job.channel, contact, { kind: job.kind, name: job.name })
        } catch (error) {
          // Retry explicit rejections. Ambiguous transport failures need a human
          // to inspect the provider logs before anyone risks duplicate delivery.
          if (error instanceof InputError || error.responseCode) outcome.retry = true
          else outcome.uncertain = true
        }
      }
      if (outcome.receipt) summary.accepted++
      else summary.errors++
      await edit(db, () => ({ sections: [sectionId], classes: false }),
        data => complete(data, job, outcome, time()) && {})
    }
  }
  await updateReceipts(db, students, checker, time(), summary)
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
