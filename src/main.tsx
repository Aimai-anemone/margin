import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import type { AuthConfig } from './MarginAuth'

declare const __MARGIN_AUTH__: AuthConfig | null
declare const __MARGIN_SYNC_ORIGIN__: string

// 確認画面は開発・専用検証ビルド限定。通常画面とCSSを混在させない。
const isAstryxPreview = (import.meta.env.DEV || import.meta.env.MODE === 'astryx-preview') &&
  new URLSearchParams(window.location.search).get('ui-preview') === 'astryx'

async function start() {
  if (!isAstryxPreview) await import('./index.css')
  const root = createRoot(document.getElementById('root')!)
  const config = __MARGIN_AUTH__
  if (!isAstryxPreview && import.meta.env.PROD && __MARGIN_SYNC_ORIGIN__ &&
    location.origin === __MARGIN_SYNC_ORIGIN__ && location.pathname.startsWith(import.meta.env.BASE_URL) &&
    config && !config.emulator) {
    const { default: ConnectedApp } = await import('./ConnectedApp')
    root.render(<StrictMode><ConnectedApp config={config} /></StrictMode>)
    return
  }
  const { default: Screen } = isAstryxPreview
    ? await import('./AstryxPreview')
    : await import('./App')
  root.render(
    <StrictMode><Screen /></StrictMode>,
  )
}

void start()
