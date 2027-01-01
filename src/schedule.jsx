import React, { useState } from 'react'
import {
  ArrowRight,
  ChevronRight,
  CalendarPlus,
  MoreHorizontal,
  CheckCircle2,
  MapPin,
  ChevronDown,
  ScanSearch
} from 'lucide-react'
import { schedule, shift, today } from '../server/domain.js'
import { markNames } from './presentation.js'
import { Week, IconBtn, PickDate, fmt, rate, Empty, pc, Person, isMarked, Subjects } from './common.jsx'

function Trend({ v, section, go }) {
  const [range, setRange] = useState(7),
    [focus, setFocus] = useState(null)
  const end = today(),
    start = shift(end, 1 - range)
  const days = Array.from({ length: range }, (_, i) => shift(start, i))
  const values = days.map((d) => rate(v, section.id, d, d))
  const base = Math.min(75, ...values.filter((x) => x !== null))
  const min = Math.max(0, Math.floor((base - 5) / 10) * 10)
  const x = (i) => 10 + (i * 332) / (range - 1),
    y = (p) => 12 + ((100 - p) * 89) / (100 - min)
  const coords = values.map((p, i) => [x(i), y(p ?? min)])
  const segments = []
  for (let i = 0; i < range; i++) {
    if (values[i] === null) continue
    if (i === 0 || values[i - 1] === null) segments.push([])
    segments.at(-1).push(coords[i])
  }
  function path(points) {
    let d = 'M' + points[0]
    for (let j = 1; j < points.length; j++) {
      const [a, b] = points[j - 1],
        [c, e] = points[j],
        m = (a + c) / 2
      d += ' C' + m + ' ' + b + ' ' + m + ' ' + e + ' ' + c + ' ' + e
    }
    return d
  }
  return (
    <section className="panel trend">
      <div className="split">
        <h2>Attendance</h2>
        <label className="range">
          {range} days <ChevronDown />
          <select
            aria-label="Trend period"
            value={range}
            onChange={(e) => {
              setRange(+e.target.value)
              setFocus(null)
            }}
          >
            {[7, 14, 30].map((n) => (
              <option key={n} value={n}>
                {n} days
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="metric">
        <strong>{pc(focus == null ? rate(v, section.id, start, end) : values[focus])}</strong>
        <span>
          {focus == null
            ? 'Class average'
            : fmt(days[focus], { weekday: 'short', day: 'numeric', month: 'short' })}
        </span>
      </div>
      {segments.length ? (
        <div className="plot">
          <svg
            viewBox="0 0 352 112"
            preserveAspectRatio="none"
            aria-hidden="true"
            onPointerMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect()
              setFocus(
                Math.max(
                  0,
                  Math.min(
                    range - 1,
                    Math.round(((((e.clientX - r.left) * 352) / r.width - 10) / 332) * (range - 1))
                  )
                )
              )
            }}
            onPointerLeave={() => setFocus(null)}
          >
            <defs>
              <linearGradient id="under" x2="0" y2="1">
                <stop stopColor="#4165ff" stopOpacity=".24" />
                <stop offset="1" stopColor="#4165ff" stopOpacity=".015" />
              </linearGradient>
            </defs>
            {[12, 57, 101].map((t) => (
              <path key={t} stroke="#d9deea" strokeDasharray="4 4" d={'M0 ' + t + ' H352'} />
            ))}
            {segments.map((points, i) => (
              <g key={i}>
                <path d={path(points) + ' V106 H' + points[0][0] + ' Z'} fill="url(#under)" />
                <path d={path(points)} stroke="#315bf5" strokeWidth="3" fill="none" strokeLinecap="round" />
              </g>
            ))}
            {coords.map(
              ([a, b], i) =>
                values[i] != null && (
                  <circle
                    key={i}
                    cx={a}
                    cy={b}
                    r={focus === i ? 6 : range < 20 ? 4 : 2}
                    fill="white"
                    stroke="#315bf5"
                    strokeWidth="2.5"
                  />
                )
            )}
          </svg>
          <div className="axis">
            {days.map((d, i) => (
              <span key={d} className="plotLabel" aria-label={fmt(d) + ' ' + pc(values[i])}>
                {range === 7
                  ? fmt(d, { weekday: 'short' }).slice(0, 3)
                  : i % Math.ceil(range / 6) === 0
                    ? d.slice(-2)
                    : ''}
              </span>
            ))}
          </div>
        </div>
      ) : (
        <Empty>No registers in this period</Empty>
      )}
    </section>
  )
}
function Watchlist({ v, below, flags, show, go }) {
  return (
    <section className="panel watch">
      <div className="split">
        <h2>
          Below {v.policy.threshold}% <span className="count">{below.length}</span>
        </h2>
        <button className="link" onClick={() => go('students', 'low')}>
          View all <ArrowRight />
        </button>
      </div>
      {below.slice(0, 4).map((s) => (
        <button key={s.id} onClick={() => show('student', s)} className="watchrow">
          <Person person={s} />
          <strong className="danger">{pc(s.stats.percent)}</strong>
          <ChevronRight />
        </button>
      ))}
      {!below.length && <Empty>No students below the threshold</Empty>}
      {flags.length > 0 && (
        <button className="link flagLink" onClick={() => go('students', 'flags')}>
          <ScanSearch />
          {flags.length} unusual {flags.length === 1 ? 'pattern' : 'patterns'} to check
        </button>
      )}
    </section>
  )
}
export function Agenda(props) {
  const { v, section, date, setDate, show, roster } = props
  const rows = schedule(v, section.id, date)
  const next = rows.find((r) => !r.cancelled && !isMarked(r))
  const faculty = v.user.role === 'faculty'
  const started = (r) => Date.parse(date + 'T' + r.start + ':00+05:30') <= Date.now()
  const canMark = (r) => faculty && !r.cancelled && (v.mode === 'campus' ? started(r) : date <= today())
  return (
    <div className="board">
      <section className="panel agenda">
        <div className="split">
          <h2>
            {date === today() ? 'Today’s classes' : fmt(date, { weekday: 'long' })}
            <span className="count">{rows.filter((r) => !r.cancelled).length}</span>
          </h2>
          <PickDate date={date} setDate={setDate} />
        </div>
        {date !== today() && (
          <button className="mobileToday link" onClick={() => setDate(today())}>
            Back to today
          </button>
        )}
        <Week date={date} setDate={setDate} />
        <div className="periods">
          {rows.map((r, i) => {
            const done = isMarked(r),
              active = next === r && canMark(r),
              mine = r.marks[v.user.studentId]
            return (
              <div key={r.id} className={'period ' + (active ? 'next ' : r.cancelled ? 'cancelled ' : '')}>
                <div className="time">
                  <strong>{r.start}</strong>
                  <small>{r.end}</small>
                </div>
                <i className={'dot d' + (i % 5)} />
                <div className="periodInfo">
                  <strong>{r.subject}</strong>
                  <small>
                    <MapPin />
                    {r.room}
                    <span>·</span>
                    {r.teacher}
                  </small>
                </div>
                <div className="periodActions">
                  {r.cancelled ? (
                    <small>Cancelled</small>
                  ) : faculty ? (
                    canMark(r) ? (
                      <button
                        className={done ? 'link complete' : active ? 'primary' : 'secondary'}
                        onClick={() => show('mark', r)}
                      >
                        {done ? (
                          <>
                            <CheckCircle2 />
                            Marked
                          </>
                        ) : active ? (
                          <>
                            Take attendance
                            <ArrowRight />
                          </>
                        ) : (
                          'Mark'
                        )}
                      </button>
                    ) : (
                      <small>Upcoming</small>
                    )
                  ) : (
                    <span className={mine ? 'chip ' + (mine === 'absent' ? 'warn' : 'ok') : 'unmarked'}>
                      {mine ? markNames[mine] : started(r) ? 'Unmarked' : 'Scheduled'}
                    </span>
                  )}
                  {faculty && (
                    <IconBtn title={'Options for ' + r.subject} onClick={() => show('period', r)}>
                      <MoreHorizontal />
                    </IconBtn>
                  )}
                </div>
              </div>
            )
          })}
        </div>
        {!rows.length && <Empty>No classes scheduled</Empty>}
        {faculty && (
          <button className="addperiod link" onClick={() => show('slot')}>
            <CalendarPlus />
            Add class
          </button>
        )}
      </section>
      <aside>
        {faculty ? (
          <>
            <Trend {...props} />
            <Watchlist {...props} />
          </>
        ) : (
          <div className="panel inset">
            <Subjects v={v} person={roster[0]} />
          </div>
        )}
      </aside>
    </div>
  )
}
