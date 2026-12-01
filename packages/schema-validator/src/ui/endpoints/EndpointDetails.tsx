import type { Operation, ParamInfo } from './openapi'

const ParamTable = ({ params, caption }: { params: ParamInfo[]; caption: string }) => (
  <table className="ep-params">
    <caption>{caption}</caption>
    <thead>
      <tr>
        <th scope="col">Name</th>
        <th scope="col">Type</th>
        <th scope="col">Required</th>
        <th scope="col">Default</th>
        <th scope="col">Allowed values</th>
        <th scope="col">Description</th>
      </tr>
    </thead>
    <tbody>
      {params.map((p) => (
        <tr key={`${p.in}:${p.name}`}>
          <td>
            <code>{p.name}</code>
          </td>
          <td>{p.type}</td>
          <td>{p.required ? 'Yes' : 'No'}</td>
          <td>{p.default !== undefined ? <code>{p.default}</code> : ''}</td>
          <td>
            {p.values?.map((v, i) => (
              <span key={v}>
                {i > 0 && ', '}
                <code>{v}</code>
              </span>
            ))}
          </td>
          <td>
            {p.description}
            {p.example !== undefined && (
              <span className="muted">
                {p.description ? ' ' : ''}e.g. <code>{p.example}</code>
              </span>
            )}
            {p.undeclared && <span className="muted">Used in the path but not declared in openapi.json</span>}
          </td>
        </tr>
      ))}
    </tbody>
  </table>
)

/** One endpoint from openapi.json: path, filters, headers and responses */
export const EndpointDetails = ({ op, open }: { op: Operation; open: boolean }) => (
  <details className="ep-op" open={open}>
    <summary>
      <span className={`ep-method ep-${op.method.toLowerCase()}`}>{op.method}</span> <code className="ep-path">{op.path}</code>
      {op.summary && <span className="ep-summary">{op.summary}</span>}
    </summary>
    <div className="ep-body">
      {op.description && op.description !== op.summary && <p>{op.description}</p>}
      {op.pathParams.length > 0 && <ParamTable caption="Path parameters" params={op.pathParams} />}
      {op.queryParams.length > 0 ? <ParamTable caption="Query parameters (filters)" params={op.queryParams} /> : <p className="muted small">No query parameters.</p>}
      {op.headers.length > 0 && <ParamTable caption="Headers" params={op.headers} />}
      {op.requestBody && (
        <p>
          <strong>Request body:</strong> <code>{op.requestBody}</code>
        </p>
      )}
      <h4>Responses</h4>
      <ul className="ep-responses">
        {op.responses.map((r) => (
          <li key={r.status}>
            <strong>{r.status}</strong> {r.description && <span className="muted">{r.description}</span>}
            {r.schema && (
              <>
                {' '}
                · <code>{r.schema}</code>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  </details>
)
