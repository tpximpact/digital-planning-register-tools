import type { Audience, PathOptions } from '../../core/endpoints/manifest'
import { endpointUrl, previewUrls, type SplitUrl } from '../../core/endpoints/paths'
import type { Target } from '../../core/types'
import { TARGET_CHOICES } from './model'

interface TargetRadiosProps {
  value: Target
  onChange: (target: Target) => void
}

/** "What are you aiming for?": GOV.UK radios, one per target */
export const TargetRadios = ({ value, onChange }: TargetRadiosProps) => (
  <fieldset className="gd-target" aria-describedby="gd-target-hint">
    <legend className="gd-api-title">What are you aiming for?</legend>
    <p id="gd-target-hint" className="muted gd-target-hint">
      This sets which API we check and the standard for its data. You can change it at any time.
    </p>
    <div className="gd-radios">
      {TARGET_CHOICES.map((t) => {
        const id = `gd-target-${t.id}`
        return (
          <div key={t.id} className={`gd-radio${value === t.id ? ' checked' : ''}`}>
            <input type="radio" id={id} name="gd-target" value={t.id} checked={value === t.id} onChange={() => onChange(t.id)} aria-describedby={`${id}-hint`} />
            <label htmlFor={id}>{t.label}</label>
            <p id={`${id}-hint`} className="gd-radio-hint">
              {t.hint}
            </p>
          </div>
        )
      })}
    </div>
  </fieldset>
)

/** What a pasted URL was split into, in words */
export const detectedText = (split: SplitUrl): string =>
  split.standard
    ? `We split the URL you pasted: base URL ${split.baseUrl}, with the standard ODP paths${split.audience === 'private' ? ' (the internal API)' : ' (the public API)'}.`
    : `We split the URL you pasted: base URL ${split.baseUrl}, and your applications list at ${split.listPath}.`

interface PathsFieldProps {
  baseUrl: string
  audience: Audience
  standard: boolean
  onStandard: (standard: boolean) => void
  listPath: string
  onListPath: (path: string) => void
  /** The paths from listPath (undefined when it does not end with /applications) */
  paths: PathOptions | undefined
  /** Set after a pasted full URL was split */
  detected?: string | null
}

const EXAMPLE_BASE = 'https://planning.example.gov.uk'

/** Standard paths (recommended), or the LPA's own path to its applications list, with a preview of the URLs */
export const PathsField = ({ baseUrl, audience, standard, onStandard, listPath, onListPath, paths, detected }: PathsFieldProps) => {
  const base = baseUrl.trim() || '…'
  const invalid = !standard && listPath.trim() !== '' && !paths
  return (
    <div className="gd-paths">
      {detected && (
        <p className="gd-detected" role="status">
          {detected}
        </p>
      )}
      <div className="gd-checkbox">
        <input type="checkbox" id="gd-standard" checked={standard} onChange={(e) => onStandard(e.target.checked)} aria-describedby="gd-standard-hint" />
        <label htmlFor="gd-standard">My API uses the standard ODP paths (recommended)</label>
        <p id="gd-standard-hint" className="gd-radio-hint">
          For example <code>{endpointUrl(base, 'applications', audience)}</code>
        </p>
      </div>
      {!standard && (
        <div className="gd-conditional">
          <label htmlFor="gd-list-path">
            Path to your applications list <span className="muted">(for example /planning/api/applications)</span>
          </label>
          {invalid && (
            <p className="gd-error" id="gd-list-path-error">
              The path must end with /applications
            </p>
          )}
          <input
            id="gd-list-path"
            className="gd-path-input"
            placeholder="/planning/api/applications"
            value={listPath}
            aria-invalid={invalid}
            aria-describedby={invalid ? 'gd-list-path-error' : undefined}
            onChange={(e) => onListPath(e.target.value)}
          />
          {paths && (
            <>
              <p className="small">We will call:</p>
              <ul className="gd-preview">
                {previewUrls(baseUrl.trim() || EXAMPLE_BASE, audience, paths).map((u) => (
                  <li key={u.id}>
                    <span className="muted">{u.label}</span> <code>{u.url}</code>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      <div className="gd-inset small">
        We highly recommend the standard paths (<code>/api/@next/public/applications</code> and <code>/api/@next/applications</code>): tools such as the Digital Planning Register expect
        them, so they can find your API from its base URL alone.
      </div>
    </div>
  )
}
