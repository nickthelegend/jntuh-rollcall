import React, { useEffect, useRef, useId } from 'react'
import {
  X,
  Check,
  Search,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  ChevronDown,
  Users,
  GraduationCap,
  Plus,
  Target,
  AlertCircle
} from 'lucide-react'
import { sortNames, targetAdvice } from './presentation.js'
import { isRunning, today, shift, stats } from '../server/domain.js'

export const fmt = (str, options = { day: 'numeric', month: 'short' }) =>
  new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', ...options }).format(new Date(str))
export const stamp = (s) => fmt(s, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
export const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1)
export const pc = (n) => (n == null ? '—' : n + '%')
export const initials = (n) =>
  n
    .replace(/^(Dr\. |Guardian of )/, '')
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
export const low = (s, t) => s.held > 0 && s.present * 100 < s.held * t
export const isMarked = (r) => Object.keys(r.marks).length > 0
export const firstDay = (d) => shift(d, 1 - (new Date(d).getUTCDay() || 7))
export const matches = (s, q) => [s.name, s.roll].join(' ').toLowerCase().includes(q.trim().toLowerCase())
export const rate = (v, sectionId, from = '', to = today()) => {
  let held = 0,
    present = 0
  for (const r of v.sessions)
    if (!r.cancelled && r.sectionId === sectionId && r.date >= from && r.date <= to) {
      for (const m of Object.values(r.marks))
        if (!['excused', 'duty'].includes(m)) {
          held++
          if (m !== 'absent') present++
        }
    }
  return held ? Math.round((1000 * present) / held) / 10 : null
}
export function Avatar({ name }) {
  return (
    <span
      aria-hidden
      className={'avatar a' + (Array.from(name).reduce((n, x) => n + x.charCodeAt(0), 0) % 5)}
    >
      {initials(name)}
    </span>
  )
}
export function Person({ person }) {
  return (
    <span className="person">
      <Avatar name={person.name} />
      <span>
        <strong>{person.name}</strong>
        <small>{person.roll}</small>
      </span>
    </span>
  )
}
export function IconBtn({ title, children, ...rest }) {
  return (
    <button className="icon" title={title} aria-label={title} type="button" {...rest}>
      {children}
    </button>
  )
}
export function Empty({ children }) {
  return <div className="empty">{children}</div>
}
export function SearchBox({ q, setQ }) {
  return (
    <label className="search">
      <Search />
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Name or roll number"
        aria-label="Find a student"
      />
    </label>
  )
}
export function SortBy({ value, set, choices }) {
  return (
    <label className="sortBy">
      Sort
      <select aria-label="Sort students" value={value} onChange={(e) => set(e.target.value)}>
        {choices.map((key) => (
          <option key={key} value={key}>
            {sortNames[key]}
          </option>
        ))}
      </select>
    </label>
  )
}
export function Banner({ error, clear }) {
  return error ? (
    <div role="alert" className="error">
      <AlertCircle />
      {error}
      <IconBtn title="Dismiss" onClick={clear}>
        <X />
      </IconBtn>
    </div>
  ) : null
}
export function Sheet({ title, close, children, wide, error, clear, busy }) {
  const ref = useRef()
  const titleId = useId()
  useEffect(() => {
    let d = ref.current
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
      aria-labelledby={titleId}
    >
      <div className="sheetTitle">
        <h2 id={titleId}>{title}</h2>
        <IconBtn title="Close" disabled={busy} onClick={close}>
          <X />
        </IconBtn>
      </div>
      <Banner error={error} clear={clear} />
      {children}
    </dialog>
  )
}
export function ClassHeader({ v, section, roster, show }) {
  let fac = v.user.role === 'faculty'
  return (
    <div className="scene">
      <h1>
        {fac ? (
          <button className="selectTitle" onClick={() => show('sections')}>
            {section.name}
            <ChevronDown />
          </button>
        ) : (
          roster[0]?.name
        )}
      </h1>
      <div className="caption">
        <span>
          <GraduationCap />
          {fac ? 'JNTUH' : section.name} · Year {section.year}
        </span>
        {fac ? (
          <span>
            <Users />
            {roster.length} students
          </span>
        ) : (
          <span>{roster[0]?.roll}</span>
        )}
      </div>
    </div>
  )
}
export function SectionPicker({ v, section, select, show }) {
  const groups = Object.groupBy(v.sections, (s) => s.department + ' · Year ' + s.year)
  return (
    <>
      <div className="sheetBody">
        {Object.entries(groups).map(([group, items]) => (
          <div key={group}>
            <h3>{group}</h3>
            {items.map((s) => (
              <button className="menuitem" key={s.id} onClick={() => select(s.id)}>
                {s.name}
                {s.id === section.id && <Check />}
              </button>
            ))}
          </div>
        ))}
      </div>
      <div className="actions">
        <button className="secondary" onClick={() => show('section')}>
          <Plus />
          Add section
        </button>
      </div>
    </>
  )
}
export function Week({ date, setDate }) {
  const start = firstDay(date),
    now = today()
  return (
    <div className="week">
      <IconBtn title="Previous week" onClick={() => setDate(shift(date, -7))}>
        <ChevronLeft />
      </IconBtn>
      {Array.from({ length: 7 }, (_, i) => shift(start, i)).map((d) => (
        <button
          key={d}
          className={date === d ? 'active' : d === now ? 'current' : ''}
          aria-pressed={date === d}
          aria-label={fmt(d, { dateStyle: 'full' })}
          onClick={() => setDate(d)}
        >
          <span>{fmt(d, { weekday: 'short' }).slice(0, 3)}</span>
          <b>{Number(d.slice(-2))}</b>
        </button>
      ))}
      <IconBtn title="Next week" onClick={() => setDate(shift(date, 7))}>
        <ChevronRight />
      </IconBtn>
    </div>
  )
}
export function PickDate({ date, setDate }) {
  return (
    <div className="row date">
      {date !== today() && (
        <button className="link resetdate" onClick={() => setDate(today())}>
          Today
        </button>
      )}
      <button className="mobileWeek" aria-label="Previous week" onClick={() => setDate(shift(date, -7))}>
        <ChevronLeft />
      </button>
      <label className="dateInput">
        <CalendarDays />
        {fmt(date)}
        <span className="year">{date.slice(0, 4)}</span>
        <input
          type="date"
          value={date}
          aria-label="Choose a date"
          onClick={(e) => {
            try {
              e.target.showPicker()
            } catch {}
          }}
          onChange={(e) => e.target.value && setDate(e.target.value)}
        />
      </label>
      <button className="mobileWeek" aria-label="Next week" onClick={() => setDate(shift(date, 7))}>
        <ChevronRight />
      </button>
    </div>
  )
}
export function AttendanceBar({ value, threshold, warn = false }) {
  return (
    <span className={'attendanceBar' + (warn ? ' warn' : '')} aria-hidden="true">
      <span style={{ width: value + '%' }} />
      <i style={{ left: threshold + '%' }} />
    </span>
  )
}

export function Subjects({ v, person, selected, select }) {
  const names = [
    ...new Set(
      [...v.timetable.filter(isRunning), ...v.sessions].filter((s) => s.sectionId === person.sectionId || s.marks?.[person.id])
        .map((s) => s.subject)
    )
  ]
  const overall = stats(v, person.id)
  const { threshold } = v.policy
  return (
    <section className="subjects">
      <div className="attendanceSummary">
        <div className="split">
          <h3>Overall attendance</h3>
          <span className="target">
            <Target />
            {threshold}% target
          </span>
        </div>
        <div className="metric">
          <strong>{pc(overall.percent)}</strong>
          <span>
            {overall.present} of {overall.held} classes attended
          </span>
        </div>
        {!!overall.held && <AttendanceBar value={overall.percent} threshold={threshold} />}
        <div className="advice">{targetAdvice(overall, threshold)}</div>
      </div>
      <div className="split subjectTitle">
        <h3>By subject</h3>
        {select && selected && (
          <button className="link" onClick={() => select('')}>
            All subjects
          </button>
        )}
      </div>
      {names.map((name) => {
        const s = stats(v, person.id, name)
        const below = low(s, threshold)
        const content = (
          <>
            <span className="subjectName">
              {name}
              <small>
                {s.present} of {s.held} attended
              </small>
            </span>
            {s.held > 0 ? <AttendanceBar value={s.percent} threshold={threshold} warn={below} /> : <span />}
            <b className={below ? 'danger' : ''}>{pc(s.percent)}</b>
          </>
        )
        return select ? (
          <button
            className="subjectScore"
            key={name}
            aria-pressed={selected === name}
            title={'Filter recent classes by ' + name}
            onClick={() => select(selected === name ? '' : name)}
          >
            {content}
            <ChevronRight />
          </button>
        ) : (
          <div className="subjectScore" key={name}>
            {content}
          </div>
        )
      })}
      <small>Late arrivals count as present. Excused absences, event days and cancellations are excluded.</small>
    </section>
  )
}
