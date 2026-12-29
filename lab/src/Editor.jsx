import { useLayoutEffect, useRef } from 'react'
import { EditorState, Compartment } from '@codemirror/state'
import { EditorView, keymap, lineNumbers, highlightActiveLine, drawSelection } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { syntaxHighlighting, HighlightStyle, bracketMatching } from '@codemirror/language'
import { javascript } from '@codemirror/lang-javascript'
import { python } from '@codemirror/lang-python'
import { cpp } from '@codemirror/lang-cpp'
import { tags as t } from '@lezer/highlight'

const theme = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.controlKeyword], color: '#d7a1fc' },
  { tag: [t.operator, t.punctuation], color: '#b7bfce' },
  { tag: [t.number, t.bool, t.null], color: '#ffc690' },
  { tag: [t.string, t.regexp], color: '#95e7b1' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: '#8bc9ff' },
  { tag: [t.propertyName, t.typeName], color: '#faac95' },
  { tag: [t.variableName, t.name], color: '#ebebf4' },
  { tag: [t.bracket], color: '#ffdb8d' },
  { tag: t.comment, color: '#97a1b1' },
])

export default function Editor({ code, language, readOnly = false, onChange, onRun }) {
  const mount = useRef(null)
  const current = useRef()
  const callbacks = useRef({})
  callbacks.current = { onChange, onRun }
  useLayoutEffect(() => {
    const lock = new Compartment()
    const editor = new EditorView({
      parent: mount.current,
      state: EditorState.create({ doc: code, extensions: [
        ({ javascript, python, c: cpp }[language] || javascript)(), syntaxHighlighting(theme),
        lineNumbers(), highlightActiveLine(), bracketMatching(), history(), drawSelection(),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ 'aria-label': 'Solution code', spellcheck: 'false' }),
        keymap.of([
          { key: 'Mod-Enter', run() { callbacks.current.onRun?.(); return true } },
          ...defaultKeymap, ...historyKeymap, indentWithTab,
        ]),
        lock.of(EditorState.readOnly.of(readOnly)),
        EditorView.updateListener.of(update => {
          if (update.docChanged && !current.current.syncing) callbacks.current.onChange?.(update.state.doc.toString())
        }),
      ] }),
    })
    current.current = { editor, lock }
    return () => editor.destroy()
  }, [language])
  useLayoutEffect(() => {
    const { editor, lock } = current.current
    current.current.syncing = true
    if (code !== editor.state.doc.toString()) {
      editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: code } })
    }
    if (readOnly !== editor.state.readOnly) editor.dispatch({ effects: lock.reconfigure(EditorState.readOnly.of(readOnly)) })
    current.current.syncing = false
  }, [code, readOnly])
  return <div className="editor" ref={mount} />
}
