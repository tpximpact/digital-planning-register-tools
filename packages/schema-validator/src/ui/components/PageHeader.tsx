import type { ReactNode } from 'react'

interface Props {
  caption: string
  title: string
  children?: ReactNode
  /** One row (for full-width tabs such as Validate JSON) */
  compact?: boolean
}

/** The same heading on every tab: a caption, the H1 and a lead paragraph */
export const PageHeader = ({ caption, title, children, compact = false }: Props) => (
  <div className={`page-header${compact ? ' compact' : ''}`}>
    <span className="page-caption">{caption}</span>
    <h1>{title}</h1>
    {children && <p className="page-lead">{children}</p>}
  </div>
)
