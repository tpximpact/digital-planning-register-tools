import { useMemo, useRef } from 'react'
import type { RequestRecord } from '../../core/endpoints/check'
import type { DocumentResult } from '../../core/types'
import { FixCards } from '../components/FixCards'
import { JsonEditor, type JsonEditorHandle } from '../components/JsonEditor'

interface Props {
  request: RequestRecord
  onOpenJson?: () => void
  onClose: () => void
}

/** Every problem found in one response (the document check already includes its envelope) */
const issuesOf = (rec: RequestRecord) => (rec.document ? rec.document.issues : [...(rec.envelope ?? []), ...(rec.fragment?.issues ?? [])])

/** A response, read-only, with its problems marked inline and listed as fix cards */
export const ResponseViewer = ({ request, onOpenJson, onClose }: Props) => {
  const editor = useRef<JsonEditorHandle>(null)
  const text = useMemo(() => JSON.stringify(request.body, null, 2) ?? '', [request])
  const issues = issuesOf(request)
  // Fragments (documents, comments) have no DocumentResult: show their issues as one
  const result: DocumentResult = request.document ?? { target: 'dpr', wrapper: 'apiResponse', envelope: request.envelope ?? [], applications: [{ base: '', blocks: [], achieved: null }], issues }
  return (
    <section className="gd-viewer" aria-label="Response">
      <div className="issues-head">
        <h2>
          Response <code>{request.status || 'no response'}</code>
        </h2>
        <code className="small">{request.url}</code>
        {onOpenJson && request.document && (
          <button type="button" className="link" onClick={onOpenJson}>
            Open in Validate JSON
          </button>
        )}
        <button type="button" className="link" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="split">
        <div className="pane editor-pane short">
          <JsonEditor ref={editor} value={text} issues={issues} readOnly />
        </div>
        <div className="pane report-pane short">
          <FixCards result={result} showInfo={false} onPick={(i) => editor.current?.reveal(i)} />
        </div>
      </div>
    </section>
  )
}
