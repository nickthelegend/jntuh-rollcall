import React, { useMemo, useState } from 'react'
import { Trophy, Download, Trash2, Eye } from 'lucide-react'
import { dutyTally, today } from '../server/domain.js'
import { Person, Empty, SearchBox, fmt, matches, pc } from './common.jsx'
import { downloadCsv, eventNames } from './presentation.js'

export const eventDates = (e) => (e.from === e.to ? fmt(e.from) : fmt(e.from) + ' – ' + fmt(e.to))
const classes = (n) => n + (n === 1 ? ' class' : ' classes')

// Shown on a student's own record, away from the attendance percentage.
export function EventTally({ v, person }) {
  const { total, events } = useMemo(() => dutyTally(v, person.id), [v, person.id])
  if (!events.length) return null
  return (
    <section className="tally">
      <h3>Event attendance · {classes(total)}</h3>
      {events.map((e) => (
        <div className="subject" key={e.id}>
          <div>
            {e.title}
            <small>
              {eventNames[e.type]} · {eventDates(e)}
            </small>
          </div>
          <b>{classes(e.missed)}</b>
        </div>
      ))}
      <small>Not included in the percentage. Any credit is decided by the Head of Department.</small>
    </section>
  )
}

export function Events({ v, section, roster, show }) {
  const events = v.events
    .filter((e) => e.sectionId === section.id)
    .sort((a, b) => b.from.localeCompare(a.from) || b.createdAt.localeCompare(a.createdAt))
  const tallies = useMemo(
    () => roster.map((s) => ({ s, ...dutyTally(v, s.id) })).filter((t) => t.events.length),
    [v, section.id]
  )
  function download() {
    downloadCsv('event-attendance-' + section.name, [
      ['Roll number', 'Name', 'Event', 'Type', 'From', 'To', 'Classes missed', 'Attendance % without events'],
      ...tallies.flatMap(({ s, events: list }) =>
        list.map((e) => [s.roll, s.name, e.title, eventNames[e.type], e.from, e.to, e.missed, s.stats.percent ?? ''])
      )
    ])
  }
  return (
    <div className="board personal eventsBoard">
      <div className="panel inset">
        <div className="split">
          <h3>Events</h3>
        </div>
        {events.map((e) => (
          <div className="subject" key={e.id}>
            <div>
              {e.title}
              <small>
                {eventNames[e.type]} · {eventDates(e)} · {e.studentIds.length}{' '}
                {e.studentIds.length === 1 ? 'student' : 'students'}
              </small>
            </div>
            <button
              className="icon"
              title={'Remove ' + e.title}
              aria-label={'Remove ' + e.title}
              onClick={() => show('unevent', e)}
            >
              <Trash2 />
            </button>
          </div>
        ))}
        {!events.length && <Empty>No events recorded for this section</Empty>}
      </div>
      <div className="panel inset">
        <div className="split">
          <h3>Tally by student</h3>
          <button className="link" disabled={!tallies.length} onClick={download}>
            <Download />
            Download CSV
          </button>
        </div>
        {tallies.map(({ s, total, events: list }) => (
          <button className="dataRow tallyRow" key={s.id} onClick={() => show('student', s)}>
            <Person person={s} />
            <span className="muted">
              {classes(total)}
              <small>{[...new Set(list.map((e) => eventNames[e.type]))].join(', ')}</small>
            </span>
            <span className="muted">
              {pc(s.stats.percent)}
              <small>without events</small>
            </span>
          </button>
        ))}
        {!tallies.length && <Empty>Missed classes appear here after an event is recorded</Empty>}
        <small>Kept apart from the attendance percentage for the Head of Department to consider.</small>
      </div>
    </div>
  )
}

export function EventForm({ section, roster, date, submit, busy }) {
  const [picked, choose] = useState([]),
    [q, setQ] = useState(''),
    [from, setFrom] = useState(date)
  function save(e) {
    e.preventDefault()
    const { title, type, to } = Object.fromEntries(new FormData(e.target))
    submit('event', { sectionId: section.id, title, type, from, to, studentIds: picked }, 'Event recorded')
  }
  return (
    <form onSubmit={save}>
      <div className="sheetBody fields">
        <label>
          Event name
          <input name="title" required maxLength="120" placeholder="For example, Smart India Hackathon" />
        </label>
        <label>
          Type
          <select name="type">
            {Object.entries(eventNames).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <div className="row">
          <label>
            First day
            <input type="date" required value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label>
            Last day
            <input name="to" type="date" required min={from} defaultValue={date} key={from > date ? from : date} />
          </label>
        </div>
        <div className="info">
          Absences on these days move to “On duty” and leave the percentage. Classes marked present stay present.
        </div>
        <div className="split">
          <strong>{picked.length} selected</strong>
          <SearchBox q={q} setQ={setQ} />
        </div>
        <div>
          {roster
            .filter((s) => matches(s, q))
            .map((s) => (
              <label key={s.id} className="check">
                <input
                  type="checkbox"
                  checked={picked.includes(s.id)}
                  onChange={(e) => choose(e.target.checked ? [...picked, s.id] : picked.filter((i) => i !== s.id))}
                />
                <span>
                  {s.name}
                  <small>{s.roll}</small>
                </span>
              </label>
            ))}
        </div>
      </div>
      <div className="actions">
        <button className="primary" disabled={busy || !picked.length}>
          <Trophy />
          Record event
        </button>
      </div>
    </form>
  )
}

const percentChance = (p) => (p < 0.01 ? 'under 1%' : Math.round(p * 100) + '%')
export function describeFlag(f) {
  if (f.kind === 'drop')
    return 'Attended ' + f.count + ' of the last 10 classes. Usually attends about ' + f.usual + '%.'
  if (f.kind === 'register')
    return f.present + ' of ' + f.held + ' present. This section usually has about ' + f.usual + '. Check the class and date.'
  return f.periods.map((p) => (p.absent ? 'Absent ' : 'Attended ') + p.start).join(' → ')
}

export function Flags({ v, flags, roster, q, show, submit, busy }) {
  const people = new Map(roster.map((s) => [s.id, s]))
  const [limit, extend] = useState(15)
  const rows = flags.filter((f) => !q || (f.studentId && matches(people.get(f.studentId), q)))
  return (
    <>
      <small className="flagNote">
        Patterns from the last 7 days, most unusual first within each group. They are prompts to check, not proof.
      </small>
      {rows.slice(0, limit).map((f) => {
        const person = people.get(f.studentId)
        return (
          <div className="flag" key={f.id}>
            {person ? (
              <Person person={person} />
            ) : (
              <span className="person">
                <span>
                  <strong>{f.subject}</strong>
                  <small>Whole register · {f.start}</small>
                </span>
              </span>
            )}
            <span className="flagText">
              {describeFlag(f)}
              <small>
                {fmt(f.date, { weekday: 'short', day: 'numeric', month: 'short' })}
                {f.kind === 'left' && ' · Estimated chance of this absence: ' + percentChance(f.chance)}
              </small>
            </span>
            <span className="row">
              {person && (
                <button className="link" onClick={() => show('student', person)}>
                  <Eye />
                  Record
                </button>
              )}
              <button
                className="secondary"
                disabled={busy}
                onClick={() => submit('review', { id: f.id }, 'Marked as checked')}
              >
                Checked
              </button>
            </span>
          </div>
        )
      })}
      {rows.length > limit && (
        <button className="link more" onClick={() => extend(limit + 15)}>
          Show more
        </button>
      )}
      {!rows.length && <Empty>No unusual patterns to check</Empty>}
    </>
  )
}
