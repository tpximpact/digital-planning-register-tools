import { loader } from '@monaco-editor/react'

/**
 * Monaco is served from this site (copied into the build by monacoAssets() in
 * src/dev/vite-plugins.ts), not from a CDN that council networks might block.
 * Pasted JSON never leaves the browser.
 */
loader.config({ paths: { vs: new URL('./monaco/vs', document.baseURI).href.replace(/\/$/, '') } })

/** Marker severities, as numbers so we don't need Monaco loaded to reference them */
export const MarkerSeverity = { Hint: 1, Info: 2, Warning: 4, Error: 8 } as const
