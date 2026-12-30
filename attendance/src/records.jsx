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
  Clock3
} from 'lucide-react'
import { stats, today, shift } from '../server/domain.js'
import {
  AttendanceBar,
  fmt,
  stamp,
  pc,
  low,
  cap,
  SearchBox,
  Person,
  Empty,
  matches,
  Subjects,
  isMarked
} from './common.jsx'
import { kinds, activityLabels, activityDetail } from './presentation.js'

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

const channelNames = { email: 'Email', sms: 'SMS', whatsapp: 'WhatsApp' }
const statusNames = {
  simulated: 'Simulated',
  unverified: 'Contact needed',
  'followed-up': 'Followed up',
  acknowledged: 'Acknowledged',
  queued: 'Queued',
  partial: 'Partial',
  sent: 'Sent',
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
            <Chip type={r.marks[person.id] === 'absent' ? 'warn' : 'ok'}>{cap(r.marks[person.id])}</Chip>
          </div>
        )}
      />
    </div>
  )
}
export function Records(props) {
  const { v, section, tab, roster, faculty, notices, show, filter, below } = props
  const [q, setQ] = useState(''),
    [subject, setSubject] = useState(''),
    [kind, setKind] = useState(filter || 'all')
  const isList = tab === 'students',
    isLog = tab === 'history',
    record = tab === 'record'
  const data = (kind === 'low' ? below : roster).filter((s) => matches(s, q))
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
          <button className="primary" onClick={() => show(isList ? 'enroll' : 'notify')}>
            {isList ? (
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
        )}
      </div>
      {record ? (
        <div className="board personal">
          <div className="panel inset">
            <Subjects person={roster[0]} v={v} selected={subject} select={setSubject} />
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
                  choices={{ all: 'All students', low: 'Below ' + v.policy.threshold + '%' }}
                  value={kind}
                  set={setKind}
                />
                <SearchBox q={q} setQ={setQ} />
              </div>
              <List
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
              />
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
                        {n.channels.map((c) => channelNames[c]).join(' + ') || 'No verified contact'}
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

function Register({ roster, item: r, submit, busy, close, dirty, section }) {
  const correction = isMarked(r)
  const people = roster.filter((s) =>
    correction ? Object.hasOwn(r.marks, s.id) : !s.enrolledAt || s.enrolledAt <= r.date
  )
  const [marks, set] = useState(r.marks),
    [q, setQ] = useState(''),
    [reason, setReason] = useState('')
  const missing = people.filter((s) => !marks[s.id])
  const hasChanges = people.some((s) => marks[s.id] !== r.marks[s.id])
  useUnsaved(dirty, hasChanges || !!reason.trim())
  function markRest() {
    set(Object.fromEntries(people.map((s) => [s.id, marks[s.id] || 'present'])))
  }
  const options = ['present', 'absent', 'late', 'excused']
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
              Mark remaining present
            </button>
          )}
        </div>
        <div className="split listTools">
          <SearchBox q={q} setQ={setQ} />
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
          people
            .filter((s) => matches(s, q))
            .map((s) => (
              <div className="studentMark" key={s.id}>
                <Person person={s} />
                <div className="choices" role="group" aria-label={s.name}>
                  {options.map((m) => (
                    <button
                      key={m}
                      aria-pressed={marks[s.id] === m}
                      className={m}
                      onClick={() => set({ ...marks, [s.id]: m })}
                    >
                      {cap(m)}
                    </button>
                  ))}
                </div>
              </div>
            ))
        )}
        {people.length > 0 && !people.some((s) => matches(s, q)) && <Empty>No matching students</Empty>}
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
            {options.map((mark) => {
              const count = Object.values(marks).filter((m) => m === mark).length
              return !count && mark !== 'present' && mark !== 'absent' ? null : (
                <span key={mark} className={mark}>
                  <b>{count}</b> {mark}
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
                { date: r.date, slotId: r.slotId, marks, reason },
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
            {n.channels.map((c) => channelNames[c]).join(' + ') || 'Contact unverified'}
          </span>
        </div>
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
      Object.assign(data, { threshold: +data.threshold, weekly: !!data.weekly, monthly: !!data.monthly })
    if (type === 'enroll') data.sectionId = section.id
    if (type === 'section') data.year = +data.year
    submit(
      type,
      data,
      {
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
        {demo && ['enroll', 'section', 'slot', 'exception'].includes(type) && (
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
            <small>Applies to all sections. New absences below this rate trigger a guardian notice.</small>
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
        {type === 'enroll' && (
          <>
            <h3>
              {section.name} · Year {section.year}
            </h3>
            <label>
              Student name
              <input name="name" required maxLength="80" />
            </label>
            <label>
              Roll number
              <input name="roll" required maxLength="32" />
            </label>
            <small>Campus staff verify guardian contacts separately.</small>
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
  if (type === 'notify') return <Notify {...props} />
  if (type === 'notice') return <Notice {...props} />
  if (type === 'student')
    return (
      <>
        <div className="sheetBody fields">
          <Person person={item} />
          <Subjects v={v} person={item} />
          <PersonalHistory person={item} v={v} />
        </div>
        <div className="actions">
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
        <button className="secondary" onClick={() => show('slot', item)}>
          Edit weekly timetable
        </button>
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
