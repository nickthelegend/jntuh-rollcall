import React, { useEffect, useState } from 'react'
import {
  Check,
  CheckCircle2,
  ChevronRight,
  ChevronDown,
  Plus,
  Send,
  Settings,
  ArrowRight,
  RefreshCw,
  LogOut,
  CalendarCheck,
  Mail,
  Inbox,
  MessageSquare,
  Clock3,
  Upload,
  KeyRound,
  Download,
  Trophy
} from 'lucide-react'
import { isEnrolled, isRunning, onDuty, stats, today, shift } from '../server/domain.js'
import {
  AttendanceBar,
  fmt,
  stamp,
  pc,
  low,
  cap,
  SearchBox,
  SortBy,
  Person,
  Empty,
  matches,
  Subjects,
  isMarked
} from './common.jsx'
import { Access, ImportRoster, Logins, Remove } from './admin.jsx'
import { EventForm, Events, EventTally, Flags } from './events.jsx'
import { downloadCsv, markNames, sortStudents, kinds, channelNames, activityLabels, activityDetail } from './presentation.js'

function useUnsaved(dirty, changed) {
  useEffect(() => {
    if (!changed) return
    dirty.current = true
    const warn = (event) => {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => {
      dirty.current = false
      window.removeEventListener('beforeunload', warn)
    }
  }, [dirty, changed])
}

const statusNames = {
  simulated: 'Simulated',
  unverified: 'Contact needed',
  'followed-up': 'Followed up',
  acknowledged: 'Acknowledged',
  queued: 'Queued',
  partial: 'Partial',
  sent: 'Sent',
  portal: 'In portal',
  failed: 'Failed'
}
function Filter({ value, set, choices }) {
  return (
    <div className="filters">
      {Object.entries(choices).map(([key, label]) => (
        <button
          key={key}
          aria-pressed={key === value}
          className={key === value ? 'chosen' : ''}
          onClick={() => set(key)}
        >
          {label}
        </button>
      ))}
    </div>
  )
}
function Chip({ children, type }) {
  return <span className={'chip ' + type}>{children}</span>
}
function NoticeStatus({ n, faculty }) {
  if (!faculty)
    return n.acknowledgedAt ? <Chip type="ok">Acknowledged</Chip> : <Chip type="pending">Pending</Chip>
  return (
    <Chip type={n.acknowledgedAt ? 'ok' : n.needsFollowUp ? 'warn' : ''}>
      {n.needsFollowUp && n.status !== 'unverified' ? 'Follow up' : statusNames[n.status]}
    </Chip>
  )
}
function List({ data, render, empty, initial = 10 }) {
  const [limit, extend] = useState(initial)
  return (
    <>
      {data.slice(0, limit).map(render)}
      {data.length > limit && (
        <button className="link more" onClick={() => extend(limit + 15)}>
          Show more <ChevronDown />
        </button>
      )}
      {!data.length && <Empty>{empty}</Empty>}
    </>
  )
}
function PersonalHistory({ v, person, subject }) {
  const data = v.sessions
    .filter((r) => r.marks[person.id] && !r.cancelled && (!subject || subject === r.subject))
    .sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start))
  return (
    <div>
      <div className="recentHeading">
        <CalendarCheck />
        <h3>Recent classes</h3>
      </div>
      {subject && <div className="selectedSubject">{subject}</div>}
      <List
        data={data}
        initial={7}
        empty="No completed registers"
        render={(r) => (
          <div className="subject" key={r.id}>
            <div>
              {r.subject}
              <small>
                {fmt(r.date)} · {r.start}
              </small>
            </div>
            <Chip type={r.marks[person.id] === 'absent' ? 'warn' : 'ok'}>{markNames[r.marks[person.id]]}</Chip>
          </div>
        )}
      />
    </div>
  )
}
// WhatsApp reports "read" only when the guardian allows read receipts.
function deliveryText(d) {
  if (d.readAt) return 'Seen ' + stamp(d.readAt)
  if (d.deliveredAt) return 'Delivered ' + stamp(d.deliveredAt)
  if (d.sentAt) return (d.status === 'failed' ? 'Not delivered, sent ' : 'Sent ') + stamp(d.sentAt)
  return { pending: 'Waiting to send', sending: 'Sending', failed: 'Failed', uncertain: 'Check with provider' }[d.status]
}
const channelText = (n) =>
  n.channels.map((c) => channelNames[c]).join(' + ') || (n.status === 'unverified' ? 'No verified contact' : 'Portal inbox')
const whatsapp = (n) => n.deliveries?.find((d) => d.channel === 'whatsapp')
function seenText(n) {
  const d = whatsapp(n)
  return !d ? '' : d.readAt ? 'Seen on WhatsApp' : d.deliveredAt ? 'Delivered, not seen' : ''
}
function downloadRecord(notices, students, section) {
  const time = (at) => (at ? fmt(at, { dateStyle: 'medium', timeStyle: 'short' }) : '')
  downloadCsv('guardian-notices-' + section.name, [
    ['Roll number', 'Name', 'Report', 'Created', 'Attendance %', 'Classes attended', 'Classes held', 'Status',
      'WhatsApp sent', 'WhatsApp delivered', 'WhatsApp seen', 'Acknowledged in portal', 'Follow-up'],
    ...notices.map((n) => {
      const person = students.get(n.studentId),
        d = whatsapp(n)
      return [person.roll, person.name, kinds[n.kind], time(n.createdAt), n.percent, n.present, n.held,
        statusNames[n.status], time(d?.sentAt), time(d?.deliveredAt), time(d?.readAt), time(n.acknowledgedAt),
        n.followup?.note]
    })
  ])
}

export function Records(props) {
  const { v, section, tab, roster, faculty, notices, show, filter, below, flags, submit, busy } = props
  const [q, setQ] = useState(''),
    [subject, setSubject] = useState(''),
    [kind, setKind] = useState(filter || 'all')
  const isList = tab === 'students',
    isEvents = tab === 'events',
    isLog = tab === 'history',
    record = tab === 'record'
  const [order, setOrder] = useState(filter === 'low' ? 'rate' : 'roll')
  const data = sortStudents(kind === 'low' ? below : roster, order).filter((s) => matches(s, q))
  const students = new Map(roster.map((person) => [person.id, person]))
  const inbox = notices.filter(
    (n) =>
      (!faculty || matches(students.get(n.studentId), q)) &&
      (kind === 'all' || (kind === 'ack' ? n.acknowledgedAt : faculty ? n.needsFollowUp : !n.acknowledgedAt))
  )
  return (
    <>
      <div className="split pageTitle">
        <div>
          <h1>
            {
              {
                students: 'Students',
                events: 'Events',
                notices: faculty ? 'Guardian notices' : 'Guardian inbox',
                record: 'Attendance',
                history: 'Activity log'
              }[tab]
            }
          </h1>
          {faculty && !isLog ? (
            <button className="link" onClick={() => show('sections')}>
              {section.name} · Year {section.year} <ChevronDown />
            </button>
          ) : (
            <small>{isLog ? 'All sections' : roster[0].name + ' · ' + section.name}</small>
          )}
        </div>
        {!isLog && faculty && (
          <div className="row pageActions">
            {isList && (
              <>
                <button className="secondary" onClick={() => show('logins')}>
                  <KeyRound />
                  Logins
                </button>
                <button className="secondary" onClick={() => show('import')}>
                  <Upload />
                  Import list
                </button>
              </>
            )}
            <button className="primary" onClick={() => show(isList ? 'enroll' : isEvents ? 'event' : 'notify')}>
              {isEvents ? (
                <>
                  <Trophy />
                  Record event
                </>
              ) : isList ? (
                <>
                  <Plus />
                  Enrol student
                </>
              ) : (
                <>
                  <Send />
                  New report
                </>
              )}
            </button>
          </div>
        )}
      </div>
      {isEvents ? (
        <Events {...props} />
      ) : record ? (
        <div className="board personal">
          <div className="panel inset">
            <Subjects person={roster[0]} v={v} selected={subject} select={setSubject} />
            <EventTally person={roster[0]} v={v} />
          </div>
          <div className="panel inset">
            <PersonalHistory key={subject} person={roster[0]} v={v} subject={subject} />
          </div>
        </div>
      ) : (
        <section className="panel inset list">
          {isList ? (
            <>
              <div className="split listTools">
                <Filter
                  choices={{
                    all: 'All students',
                    low: 'Below ' + v.policy.threshold + '%',
                    flags: 'To check' + (flags.length ? ' (' + flags.length + ')' : '')
                  }}
                  value={kind}
                  set={setKind}
                />
                <div className="row listSearch">
                  {kind !== 'flags' && (
                    <SortBy value={order} set={setOrder} choices={['roll', 'name', 'rate']} />
                  )}
                  <SearchBox q={q} setQ={setQ} />
                </div>
              </div>
              {kind === 'flags' && (
                <Flags {...{ v, flags, roster, q, show, submit, busy }} />
              )}
              {kind !== 'flags' && <List
                data={data}
                empty={q ? 'No matching students' : 'No students in this view'}
                render={(s) => (
                  <button className="dataRow" key={s.id} onClick={() => show('student', s)}>
                    <Person person={s} />
                    <span className="muted">
                      {s.stats.present} of {s.stats.held} attended
                    </span>
                    <span className="muted">{s.stats.absent} absent</span>
                    <strong className={low(s.stats, v.policy.threshold) ? 'danger' : ''}>
                      {pc(s.stats.percent)}
                    </strong>
                    <ChevronRight />
                  </button>
                )}
              />}
            </>
          ) : isLog ? (
            <List
              data={v.audit}
              empty="Changes to the register will appear here"
              render={(a, i) => (
                <div className="log" key={i}>
                  <div className="row">
                    <span className={'activityIcon ' + a.action}>
                      {a.action === 'ack' ? (
                        <CheckCircle2 />
                      ) : a.action === 'notify' ? (
                        <Mail />
                      ) : a.action === 'followup' ? (
                        <MessageSquare />
                      ) : (
                        <CalendarCheck />
                      )}
                    </span>
                    <div>
                      <b>{activityLabels[a.action] || cap(a.action)}</b>
                      <small>{a.actor}</small>
                    </div>
                  </div>
                  <span>{activityDetail(a, v)}</span>
                  <small>{stamp(a.at)}</small>
                </div>
              )}
            />
          ) : (
            <>
              <div className="split listTools noticeTools">
                <Filter
                  value={kind}
                  set={setKind}
                  choices={{
                    all: 'All notices',
                    pending: faculty ? 'Follow up' : 'Pending',
                    ack: 'Acknowledged'
                  }}
                />
                {faculty && <SearchBox q={q} setQ={setQ} />}
                {faculty && (
                  <button className="link" disabled={!inbox.length} onClick={() => downloadRecord(inbox, students, section)}>
                    <Download />
                    Record
                  </button>
                )}
                {faculty && (
                  <button className="link" onClick={() => show('policy')}>
                    <Settings />
                    Settings
                  </button>
                )}
              </div>
              {inbox.length > 0 && (
                <div className="report reportLabels" aria-hidden="true">
                  <span>{faculty ? 'Student' : 'Report'}</span>
                  <span>{faculty ? 'Report' : 'Attendance'}</span>
                  <span>Channels</span>
                  <span>Status</span>
                </div>
              )}
              <List
                key={kind}
                data={inbox}
                empty={q ? 'No notices for this student' : 'No notices in this view'}
                render={(n) => {
                  const person = students.get(n.studentId)
                  return (
                    <button key={n.id} className="dataRow report" onClick={() => show('notice', n)}>
                      {faculty ? (
                        <Person person={person} />
                      ) : (
                        <span className="person">
                          <span className={'avatar letter ' + (n.acknowledgedAt ? 'read' : '')}>
                            {n.acknowledgedAt ? <CheckCircle2 /> : <Inbox />}
                          </span>
                          <span>
                            <strong>{kinds[n.kind]}</strong>
                            <small>{fmt(n.createdAt, { dateStyle: 'medium' })}</small>
                          </span>
                        </span>
                      )}
                      <span className="muted">
                        {faculty ? kinds[n.kind] : pc(n.percent)}
                        <small>
                          {faculty ? stamp(n.createdAt) : n.present + ' of ' + n.held + ' attended'}
                        </small>
                      </span>
                      <span className="muted">
                        {channelText(n)}
                        {faculty && <small>{seenText(n)}</small>}
                      </span>
                      <NoticeStatus n={n} faculty={faculty} />
                      <ChevronRight />
                    </button>
                  )
                }}
              />
            </>
          )}
        </section>
      )}
    </>
  )
}

function Register({ v, item: r, submit, busy, close, dirty, section }) {
  const correction = isMarked(r)
  // A correction keeps the original class, including students removed since.
  const people = v.students.filter(
    (s) =>
      s.sectionId === section.id &&
      (correction
        ? Object.hasOwn(r.marks, s.id)
        : isEnrolled(s) && (!s.enrolledAt || s.enrolledAt <= r.date))
  )
  const duty = new Set(people.filter((s) => onDuty(v, s.id, r.date)).map((s) => s.id))
  const [initial] = useState(() =>
    correction ? r.marks : Object.fromEntries([...duty].map((id) => [id, 'duty']))
  )
  const [marks, set] = useState(initial),
    [order, setOrder] = useState('roll'),
    [q, setQ] = useState(''),
    [reason, setReason] = useState('')
  const missing = people.filter((s) => !marks[s.id])
  const hasChanges = people.some((s) => marks[s.id] !== initial[s.id])
  useUnsaved(dirty, hasChanges || !!reason.trim())
  function markRest() {
    set(Object.fromEntries(people.map((s) => [s.id, marks[s.id] || 'present'])))
  }
  const options = ['present', 'absent', 'late', 'excused']
  // Students marked in an earlier class today, to spot someone leaving mid-day.
  const earlier = v.sessions
    .filter((s) => s.date === r.date && s.start < r.start && !s.cancelled && isMarked(s))
    .sort((a, b) => b.start.localeCompare(a.start))
  const attended = (id) => earlier.find((s) => ['present', 'late'].includes(s.marks[id]))
  const listed = sortStudents(people, order).filter((s) => matches(s, q))
  const started = Object.keys(marks).some((id) => !duty.has(id))
  return (
    <>
      <div className="registerTop">
        <div className="split">
          <div>
            <h3>{r.subject}</h3>
            <small>
              {section.name} · {fmt(r.date)} · {r.start} – {r.end} · {r.room}
            </small>
          </div>
          {people.length > 0 && (
            <button className="link" disabled={!missing.length} onClick={markRest}>
              <Check />
              {started ? 'Mark remaining present' : 'All present'}
            </button>
          )}
        </div>
        <div className="split listTools">
          <div className="row listSearch">
            <SearchBox q={q} setQ={setQ} />
            <SortBy value={order} set={setOrder} choices={['roll', 'name']} />
          </div>
          <small>
            {people.length - missing.length} of {people.length} marked
          </small>
        </div>
      </div>
      {people.length > 0 && (
        <div className="markTrack" aria-hidden="true">
          <span style={{ width: 100 * (1 - missing.length / people.length) + '%' }} />
        </div>
      )}
      <div className="sheetBody register">
        {!people.length ? (
          <Empty>No students enrolled on this date</Empty>
        ) : (
          listed.map((s) => (
              <div className="studentMark" key={s.id}>
                <div>
                  <Person person={s} />
                  {marks[s.id] === 'absent' && attended(s.id) && (
                    <small className="hint">Attended the {attended(s.id).start} class today</small>
                  )}
                </div>
                <div className="choices" role="group" aria-label={s.name}>
                  {(duty.has(s.id) || marks[s.id] === 'duty' ? [...options, 'duty'] : options).map((m) => (
                    <button
                      key={m}
                      aria-pressed={marks[s.id] === m}
                      className={m}
                      onClick={() => set({ ...marks, [s.id]: m })}
                    >
                      {markNames[m]}
                    </button>
                  ))}
                </div>
              </div>
            ))
        )}
        {people.length > 0 && !listed.length && <Empty>No matching students</Empty>}
      </div>
      <div className="actions save">
        {correction ? (
          <input
            value={reason}
            aria-label="Reason for correction"
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason for correction"
            maxLength="240"
          />
        ) : (
          <div className="totals">
            {[...options, 'duty'].map((mark) => {
              const count = Object.values(marks).filter((m) => m === mark).length
              return !count && mark !== 'present' && mark !== 'absent' ? null : (
                <span key={mark} className={mark}>
                  <b>{count}</b> {markNames[mark].toLowerCase()}
                </span>
              )
            })}
            {missing.length > 0 && (
              <span>
                <b>{missing.length}</b> unmarked
              </span>
            )}
          </div>
        )}
        {people.length ? (
          <button
            className="primary"
            disabled={busy || !!missing.length || (correction && (!reason.trim() || !hasChanges))}
            onClick={() =>
              submit(
                'mark',
                { date: r.date, slotId: r.slotId, marks, reason, seen: r.recordedAt ?? null },
                correction ? 'Correction recorded' : 'Attendance saved'
              )
            }
          >
            {correction ? 'Save correction' : 'Save attendance'}
          </button>
        ) : (
          <button className="secondary" onClick={close}>
            Close
          </button>
        )}
      </div>
    </>
  )
}

function Notify({ v, section, roster, item, submit, busy, demo }) {
  const [kind, set] = useState(item ? 'weekly' : 'threshold')
  const [picked, choose] = useState(item ? [item.id] : null)
  const date = today(),
    from =
      kind === 'monthly'
        ? date.slice(0, 8) + '01'
        : kind === 'weekly'
          ? shift(date, 1 - (new Date(date).getUTCDay() || 7))
          : ''
  const eligible = roster.filter((s) => {
    const stat = stats(v, s.id, null, from, date)
    return (
      stat.held &&
      (kind !== 'threshold' || low(stat, v.policy.threshold)) &&
      !v.notices.some(
        (n) =>
          n.kind === kind &&
          n.from === from &&
          n.to === date &&
          n.studentId === s.id &&
          (n.status !== 'unverified' || !s.channels.length)
      )
    )
  })
  const ids = eligible.filter((s) => picked == null || picked.includes(s.id)).map((s) => s.id)
  return (
    <>
      <div className="sheetBody fields">
        <label>
          Report
          <select value={kind} onChange={(e) => set(e.target.value)}>
            {Object.entries(kinds).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
                {id === 'threshold' ? ' (below ' + v.policy.threshold + '%)' : ''}
              </option>
            ))}
          </select>
        </label>
        <small>
          {from ? fmt(from) + ' – ' + fmt(date) : 'All recorded classes'} · {section.name}
        </small>
        {demo ? (
          <div className="info">Sample records only. No messages leave this demo.</div>
        ) : (
          <div className="info">
            Verified contacts receive an inbox reminder. Check guardian permissions first.
          </div>
        )}
        <div className="split">
          <strong>{ids.length} selected</strong>
          <button className="link" onClick={() => choose(ids.length === eligible.length ? [] : null)}>
            {ids.length === eligible.length ? 'Clear all' : 'Select all'}
          </button>
        </div>
        {!eligible.length && <Empty>No new reports. Check existing notices or dates.</Empty>}
        {eligible.map((s) => (
          <label key={s.id} className="check">
            <input
              type="checkbox"
              checked={ids.includes(s.id)}
              onChange={(e) => choose(e.target.checked ? [...ids, s.id] : ids.filter((i) => i !== s.id))}
            />
            <span>
              {s.name}
              <small>
                {s.channels.map((c) => channelNames[c]).join(' + ') || 'Requires contact verification'}
              </small>
            </span>
          </label>
        ))}
      </div>
      <div className="actions">
        <button
          className="primary"
          disabled={busy || !ids.length}
          onClick={() =>
            submit(
              'notify',
              { sectionId: section.id, studentIds: ids, kind },
              demo ? 'Sample notices created' : 'Notices recorded'
            )
          }
        >
          <Send />
          {demo ? 'Simulate' : 'Queue'} reports
        </button>
      </div>
    </>
  )
}

function Notice({ roster, item: n, faculty, submit, busy, dirty, demo }) {
  const s = roster.find((s) => s.id === n.studentId)
  const [note, setNote] = useState('')
  useUnsaved(dirty, !!note.trim())
  return (
    <>
      <div className="sheetBody fields">
        <div className="split">
          <Person person={s} />
          <NoticeStatus n={n} faculty={faculty} />
        </div>
        <div className="noticeBody">
          <h3>{kinds[n.kind]}</h3>
          <small>
            {n.from ? fmt(n.from) + ' – ' : 'Through '}
            {fmt(n.to, { dateStyle: 'medium' })}
          </small>
          <div className="metric">
            <strong>{pc(n.percent)}</strong>
            <span>
              {n.present} of {n.held} classes attended
            </span>
          </div>
          <AttendanceBar value={n.percent} threshold={n.threshold} />
          <div className="split">
            <small>{n.held - n.present} absent</small>
            <small>{n.threshold}% target</small>
          </div>
        </div>
        <div className="delivery">
          <span>
            <Clock3 />
            {stamp(n.createdAt)}
          </span>
          <span>
            <Mail />
            {channelText(n)}
          </span>
        </div>
        {n.deliveries?.length > 0 && (
          <div>
            {n.deliveries.map((d) => (
              <div className="subject" key={d.channel}>
                {channelNames[d.channel]}
                <Chip type={d.readAt ? 'ok' : ['failed', 'uncertain'].includes(d.status) ? 'warn' : ''}>
                  {deliveryText(d)}
                </Chip>
              </div>
            ))}
            {whatsapp(n) && !whatsapp(n).readAt && (
              <small>“Seen” appears only if the guardian has WhatsApp read receipts turned on.</small>
            )}
          </div>
        )}
        {demo && <small>Demo only. No external message was sent.</small>}
        {n.acknowledgedAt ? (
          <div className="row complete">
            <CheckCircle2 />
            Acknowledged {stamp(n.acknowledgedAt)}
          </div>
        ) : faculty ? (
          <small>Awaiting guardian acknowledgement</small>
        ) : (
          <div className="info">Confirming receipt tells faculty you saw this report.</div>
        )}
        {n.followup && (
          <div>
            <strong>Follow-up · {stamp(n.followup.at)}</strong>
            <div>{n.followup.note}</div>
          </div>
        )}
        {faculty && !n.acknowledgedAt && !n.followup && (
          <label>
            Follow-up note
            <textarea
              value={note}
              maxLength="300"
              onChange={(e) => setNote(e.target.value)}
              placeholder="Record a call or contact check"
            />
          </label>
        )}
      </div>
      {!n.acknowledgedAt && (!faculty || !n.followup) && (
        <div className="actions">
          {faculty ? (
            <button
              className="primary"
              disabled={busy || !note.trim()}
              onClick={() => submit('followup', { id: n.id, note }, 'Follow-up recorded')}
            >
              Save follow-up
            </button>
          ) : (
            <button
              className="primary"
              disabled={busy}
              onClick={() => submit('ack', { id: n.id }, 'Receipt acknowledged')}
            >
              <Check />
              Acknowledge receipt
            </button>
          )}
        </div>
      )}
    </>
  )
}

function EditForm({ v, section, type, item, date, demo, busy, submit }) {
  const r = type === 'slot' && item ? v.timetable.find((s) => s.id === item.slotId) : item
  const day = new Date(date).getUTCDay() || 7
  const [cancelled, cancel] = useState(r?.cancelled || false)
  const slot = ['slot', 'exception'].includes(type)
  function save(e) {
    e.preventDefault()
    const data = Object.fromEntries(new FormData(e.target))
    if (type === 'slot') Object.assign(data, { id: r?.id, day: +data.day, sectionId: section.id })
    if (type === 'exception') Object.assign(data, { cancelled, date: r.date, slotId: r.slotId })
    if (type === 'policy')
      Object.assign(data, {
        threshold: +data.threshold,
        daily: !!data.daily,
        weekly: !!data.weekly,
        monthly: !!data.monthly
      })
    if (type === 'edit') data.id = item.id
    if (type === 'enroll') data.sectionId = section.id
    if (type === 'section') data.year = +data.year
    submit(
      type === 'edit' ? 'student' : type,
      data,
      {
        edit: 'Student updated',
        exception: cancelled ? 'Class cancelled' : 'Class updated',
        slot: 'Weekly timetable saved',
        policy: 'Settings saved',
        enroll: 'Student enrolled',
        section: 'Section added'
      }[type]
    )
  }
  return (
    <form onSubmit={save}>
      <div className="sheetBody fields">
        {demo && ['enroll', 'edit', 'section', 'slot', 'exception'].includes(type) && (
          <div className="info">Use fictional details in the demo.</div>
        )}
        {type === 'policy' && (
          <>
            <label>
              Alert below (%)
              <input
                name="threshold"
                type="number"
                min="1"
                max="100"
                required
                defaultValue={v.policy.threshold}
              />
            </label>
            <small>Applies to all sections.</small>
            <label className="check">
              <input name="daily" type="checkbox" defaultChecked={v.policy.daily !== false} />
              <span>
                Daily absence alerts
                <small>One a day, only for students who were absent and are below this rate</small>
              </span>
            </label>
            <label>
              Send daily alerts at
              <input name="alertTime" type="time" required defaultValue={v.policy.alertTime || '17:00'} />
            </label>
            {['weekly', 'monthly'].map((key) => (
              <label key={key} className="check">
                <input name={key} type="checkbox" defaultChecked={v.policy[key]} />
                {cap(key)} reports
              </label>
            ))}
            <div className="info">
              {demo ? 'Scheduled sending is off in this demo. ' : ''}Unacknowledged notices enter follow-up
              after 48 hours. Failed deliveries and unverified contacts need immediate review.
            </div>
          </>
        )}
        {type === 'section' && (
          <>
            <label>
              Department
              <input name="department" required defaultValue="CSE" />
            </label>
            <label>
              Year
              <select name="year" defaultValue="2">
                {[1, 2, 3, 4, 5].map((y) => (
                  <option key={y}>{y}</option>
                ))}
              </select>
            </label>
            <label>
              Section name
              <input name="name" required maxLength="80" />
            </label>
          </>
        )}
        {['enroll', 'edit'].includes(type) && (
          <>
            <h3>
              {section.name} · Year {section.year}
            </h3>
            <label>
              Student name
              <input name="name" required maxLength="80" defaultValue={item?.name} />
            </label>
            <label>
              Roll number
              <input name="roll" required maxLength="32" defaultValue={item?.roll} />
            </label>
            {type === 'edit' && (
              <label>
                Section
                <select name="sectionId" defaultValue={item.sectionId}>
                  {v.sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} · Year {s.year}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {type === 'enroll' && (
              <small>Open the student’s record afterwards to add logins and guardian contacts.</small>
            )}
          </>
        )}
        {slot && (
          <>
            {type === 'slot' ? (
              <label>
                Repeats every
                <select name="day" defaultValue={r?.day || day}>
                  {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(
                    (n, i) => (
                      <option key={n} value={i + 1}>
                        {n}
                      </option>
                    )
                  )}
                </select>
              </label>
            ) : (
              <>
                <h3>{fmt(r.date, { dateStyle: 'full' })}</h3>
                <label className="check">
                  <input type="checkbox" checked={cancelled} onChange={(e) => cancel(e.target.checked)} />
                  Cancel this meeting
                </label>
              </>
            )}
            <label>
              Subject
              <input name="subject" defaultValue={r?.subject} required maxLength="80" />
            </label>
            <div className="row">
              <label>
                Start
                <input name="start" type="time" defaultValue={r?.start || '09:00'} required />
              </label>
              <label>
                End
                <input name="end" type="time" defaultValue={r?.end || '10:00'} required />
              </label>
            </div>
            <label>
              Room
              <input name="room" defaultValue={r?.room} required maxLength="80" />
            </label>
            <label>
              Lecturer
              <input name="teacher" defaultValue={r?.teacher || v.user.name} required maxLength="80" />
            </label>
          </>
        )}
      </div>
      <div className="actions">
        <button className="primary" disabled={busy}>
          {type === 'exception' && cancelled ? 'Confirm cancellation' : 'Save changes'}
        </button>
      </div>
    </form>
  )
}

export function DialogContent(props) {
  const { v, role, demo, type, item, show, busy, submit, roster } = props
  const [studentId, pick] = useState(v.user.studentId || roster[0]?.id)
  if (type === 'mark') return <Register {...props} />
  if (type === 'import') return <ImportRoster {...props} />
  if (type === 'access') return <Access {...props} />
  if (type === 'logins') return <Logins {...props} />
  if (type === 'event') return <EventForm {...props} />
  if (['unenroll', 'unslot', 'unevent'].includes(type)) return <Remove {...props} />
  if (type === 'notify') return <Notify {...props} />
  if (type === 'notice') return <Notice {...props} />
  if (type === 'manage')
    return (
      <div className="sheetBody fields">
        <Person person={item} />
        <div>
          {[
            ['edit', 'Edit name, roll number or section'],
            ['access', 'Logins and guardian contacts'],
            ['unenroll', 'Remove student']
          ].map(([key, label]) => (
            <button className="menuitem" key={key} onClick={() => show(key, item)}>
              {label}
              <ChevronRight />
            </button>
          ))}
        </div>
      </div>
    )
  if (type === 'student')
    return (
      <>
        <div className="sheetBody fields">
          <Person person={item} />
          <Subjects v={v} person={item} />
          <EventTally v={v} person={item} />
          <PersonalHistory person={item} v={v} />
        </div>
        <div className="actions">
          <button className="secondary" onClick={() => show('manage', item)}>
            <Settings />
            Manage student
          </button>
          <button className="primary" onClick={() => show('notify', item)}>
            <Send />
            Guardian report
          </button>
        </div>
      </>
    )
  if (type === 'period')
    return (
      <div className="sheetBody fields">
        <div>
          <h3>{item.subject}</h3>
          <small>
            {fmt(item.date)} · {item.start} – {item.end} · {item.room}
          </small>
        </div>
        {isMarked(item) ? (
          <button className="secondary" onClick={() => show('mark', item)}>
            Correct attendance
          </button>
        ) : (
          <button className="secondary" onClick={() => show('exception', item)}>
            {item.cancelled ? 'Restore class' : 'Reschedule or cancel this class'}
          </button>
        )}
        {v.timetable.some((s) => s.id === item.slotId && isRunning(s)) ? (
          <>
            <button className="secondary" onClick={() => show('slot', item)}>
              Edit weekly timetable
            </button>
            <button className="secondary danger" onClick={() => show('unslot', item)}>
              Remove from weekly timetable
            </button>
          </>
        ) : (
          <small>This class no longer repeats.</small>
        )}
      </div>
    )
  if (type === 'account')
    return (
      <div className="sheetBody fields">
        <div>
          <h3>{v.user.name}</h3>
          <small>{cap(role)} · JNTUH</small>
        </div>
        {demo ? (
          <>
            <div className="info">Demo with fictional data. Use sample details only.</div>
            {role === 'faculty' && roster.length > 0 && (
              <label>
                Preview student
                <select value={studentId} onChange={(e) => pick(e.target.value)}>
                  {roster.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {p.roll}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {['faculty', 'student', 'guardian']
              .filter((r) => r !== role && (r === 'faculty' || studentId))
              .map((r) => (
                <button
                  className="menuitem"
                  key={r}
                  disabled={busy}
                  onClick={() => submit('switch', { role: r, studentId })}
                >
                  Switch to {r}
                  <ArrowRight />
                </button>
              ))}
            <button className="menuitem" onClick={() => show('reset')}>
              Reset demo
              <RefreshCw />
            </button>
          </>
        ) : (
          <button className="secondary" onClick={() => submit('logout', {})}>
            <LogOut />
            Sign out
          </button>
        )}
      </div>
    )
  if (type === 'reset')
    return (
      <div className="sheetBody fields">
        Reset all sample records in this session?
        <button className="destructive" onClick={() => submit('reset', {}, 'Demo reset')} disabled={busy}>
          Reset sample records
        </button>
      </div>
    )
  return <EditForm {...props} />
}
