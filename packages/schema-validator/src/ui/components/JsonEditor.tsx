import Editor, { type OnMount } from '@monaco-editor/react'
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { findNodeAtLocation } from 'jsonc-parser'
import { locateIssue, parseForLocations } from '../../core/locate'
import type { Issue } from '../../core/types'
import { applyFix, fixLabel, pointerToPath } from '../apply-fix'
import { MarkerSeverity } from '../monaco'

type Ed = Parameters<OnMount>[0]
type Monaco = Parameters<OnMount>[1]

export interface JsonEditorHandle {
  /** Scroll to and select an issue */
  reveal: (issue: Issue) => void
  /** Scroll to and select the value at a JSON pointer (e.g. a whole object) */
  revealPointer: (pointer: string) => void
  /** Replace the document as one edit, so Ctrl+Z undoes it */
  applyText: (text: string) => void
  /** Format the whole document (same as Shift+Alt+F), keeping undo history */
  format: () => void
}

interface Props {
  value: string
  onChange?: (value: string) => void
  issues: Issue[]
  parseError?: { message: string; offset: number; length: number }
  readOnly?: boolean
  height?: string
}

const SEVERITY = {
  error: MarkerSeverity.Error,
  warning: MarkerSeverity.Warning,
  info: MarkerSeverity.Info
}

/** Is this the issue a marker was drawn for? (markers carry its pointer as `code`) */
const issueMatches = (issue: Issue, marker: { code?: string | { value: string }; message: string }) => {
  const code = typeof marker.code === 'string' ? marker.code : marker.code?.value
  return Boolean(issue.fix) && (issue.pointer || '/') === code && marker.message.startsWith(issue.message)
}

/**
 * Monaco with VS Code–style inline problems: squiggles, hover messages and the
 * overview ruler, all produced from our Issues.
 */
export const JsonEditor = forwardRef<JsonEditorHandle, Props>(function JsonEditor(
  { value, onChange, issues, parseError, readOnly, height = '100%' },
  ref
) {
  const editorRef = useRef<Ed | null>(null)
  const monacoRef = useRef<Monaco | null>(null)
  const issuesRef = useRef<Issue[]>([])
  const disposeActions = useRef<(() => void) | null>(null)

  useEffect(() => () => disposeActions.current?.(), [])

  const select = (offset: number, length: number) => {
    const ed = editorRef.current
    const model = ed?.getModel()
    if (!ed || !model) return
    const start = model.getPositionAt(offset)
    const end = model.getPositionAt(offset + length)
    ed.revealLineInCenter(start.lineNumber)
    ed.setSelection({ startLineNumber: start.lineNumber, startColumn: start.column, endLineNumber: end.lineNumber, endColumn: end.column })
    ed.focus()
  }

  useImperativeHandle(ref, () => ({
    reveal: (issue) => {
      const model = editorRef.current?.getModel()
      if (!model) return
      const span = locateIssue(parseForLocations(model.getValue()), issue)
      select(span.offset, span.length)
    },
    revealPointer: (pointer) => {
      const model = editorRef.current?.getModel()
      if (!model) return
      const tree = parseForLocations(model.getValue())
      const node = tree && findNodeAtLocation(tree, pointerToPath(pointer))
      if (node) select(node.offset, node.length)
    },
    applyText: (text) => {
      const ed = editorRef.current
      const model = ed?.getModel()
      if (!ed || !model || text === model.getValue()) return
      ed.pushUndoStop()
      ed.executeEdits('odp-fix', [{ range: model.getFullModelRange(), text }])
      ed.pushUndoStop()
    },
    format: () => {
      void editorRef.current?.getAction('editor.action.formatDocument')?.run()
    }
  }))

  const applyMarkers = () => {
    const ed = editorRef.current
    const model = ed?.getModel()
    const monaco = monacoRef.current
    if (!ed || !model || !monaco) return
    const tree = parseForLocations(model.getValue())
    const markers = issuesRef.current.map((issue) => {
      const span = locateIssue(tree, issue)
      const start = model.getPositionAt(span.offset)
      const end = model.getPositionAt(span.offset + span.length)
      return {
        severity: SEVERITY[issue.severity],
        message: `${issue.message}\n${issue.why}`,
        source: `Level ${issue.blocksLevel}`,
        code: issue.pointer || '/',
        startLineNumber: start.lineNumber,
        startColumn: start.column,
        endLineNumber: end.lineNumber,
        endColumn: end.column
      }
    })
    if (parseError) {
      const start = model.getPositionAt(parseError.offset)
      const end = model.getPositionAt(parseError.offset + Math.max(1, parseError.length))
      markers.push({
        severity: MarkerSeverity.Error,
        message: parseError.message,
        source: 'JSON',
        code: 'syntax',
        startLineNumber: start.lineNumber,
        startColumn: start.column,
        endLineNumber: end.lineNumber,
        endColumn: end.column
      })
    }
    monaco.editor.setModelMarkers(model, 'odp', markers)
  }

  useEffect(() => {
    issuesRef.current = issues
    applyMarkers()
  }, [issues, parseError])

  return (
    <Editor
      height={height}
      language="json"
      value={value}
      onChange={(v) => onChange?.(v ?? '')}
      onMount={(ed, monaco) => {
        editorRef.current = ed
        monacoRef.current = monaco
        // Syntax errors come from our own parser; Monaco's JSON checks would only duplicate them
        monaco.languages.json.jsonDefaults.setDiagnosticsOptions({ validate: false })
        ed.getModel()?.updateOptions({ tabSize: 2, insertSpaces: true })
        // Quick fixes (the lightbulb / Ctrl+.) for problems that know what the value should look like
        disposeActions.current?.()
        const provider = monaco.languages.registerCodeActionProvider('json', {
          provideCodeActions: (model, _range, context) => {
            if (model !== ed.getModel()) return { actions: [], dispose: () => undefined }
            const text = model.getValue()
            const actions = context.markers.flatMap((marker) => {
              const issue = issuesRef.current.find((i) => issueMatches(i, marker))
              if (!issue?.fix) return []
              const fix = issue.fix
              return fix.options.map((o, n) => ({
                title: fixLabel(fix, o.label),
                kind: 'quickfix',
                diagnostics: [marker],
                isPreferred: n === 0,
                edit: {
                  edits: [
                    {
                      resource: model.uri,
                      textEdit: { range: model.getFullModelRange(), text: applyFix(text, fix, n) },
                      versionId: model.getVersionId()
                    }
                  ]
                }
              }))
            })
            return { actions, dispose: () => undefined }
          }
        })
        disposeActions.current = () => provider.dispose()
        applyMarkers()
      }}
      loading={<p className="muted" style={{ padding: 12 }}>Loading editor…</p>}
      options={{
        readOnly,
        minimap: { enabled: true },
        fontSize: 13,
        scrollBeyondLastLine: false,
        automaticLayout: true,
        tabSize: 2,
        renderValidationDecorations: 'on',
        wordWrap: 'off',
        // Autoformat: pasted JSON (including minified API responses) is laid out as you paste,
        // and closing brackets/commas tidy the line as you type
        formatOnPaste: true,
        formatOnType: true,
        autoClosingBrackets: 'always',
        autoClosingQuotes: 'always',
        bracketPairColorization: { enabled: true },
        folding: true
      }}
    />
  )
})
