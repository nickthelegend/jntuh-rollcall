import { useEffect, useRef } from 'react'

// No clipboard contents, keystrokes, destination URLs or operating system data.
export function useActivity({ item, active, record, notify }) {
  const callbacks = useRef({})
  callbacks.current = { record, notify }
  useEffect(() => {
    if (!active || item.kind === 'practice') return
    const exam = item.kind === 'exam'
    const subscriptions = []
    function listen(target, name, handler) {
      target.addEventListener(name, handler, true)
      subscriptions.push(() => target.removeEventListener(name, handler, true))
    }
    const last = new Map()
    function note(type, detail = '', warning = '') {
      const now = Date.now()
      if ((last.get(type) || 0) + 1200 > now) return
      last.set(type, now)
      callbacks.current.record(type, detail)
      if (warning) callbacks.current.notify(warning)
    }
    listen(document, 'paste', e => {
      if (!exam && !e.target.closest('.editor')) return
      note('paste', '', exam ? 'Paste blocked and logged.' : 'Paste logged for faculty review.')
      if (exam) e.preventDefault()
    })
    if (exam) {
      for (const type of ['copy', 'cut']) listen(document, type, e => {
        e.preventDefault()
        note(type, '', 'Clipboard action blocked and logged.')
      })
      listen(document, 'keydown', e => {
        if ((e.metaKey || e.ctrlKey) && ['c', 'v', 'x', 'a'].includes(e.key.toLowerCase())) {
          note('shortcut', 'Modifier + ' + e.key.toUpperCase(), 'Shortcut logged for exam review.')
        }
      })
      listen(document, 'visibilitychange', () => note(document.hidden ? 'hidden' : 'visible', '',
        document.hidden ? 'Tab change logged for exam review.' : 'Return to exam logged.'))
      listen(window, 'blur', e => { if (e.target === window) note('blur', '', 'Window focus change logged.') })
      listen(window, 'focus', e => { if (e.target === window) note('focus') })
      listen(document, 'fullscreenchange', () => note(document.fullscreenElement ? 'fullscreen_enter' : 'fullscreen_exit'))
      listen(document, 'selectionchange', () => {
        if (!window.getSelection()?.isCollapsed) note('selection', '', 'Selection logged for exam review.')
      })
    }
    return () => subscriptions.forEach(remove => remove())
  }, [item.id, active, item.kind])
}
