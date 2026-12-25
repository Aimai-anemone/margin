import { useEffect, useState } from 'react'
import type { AuthConfig } from './MarginAuth'
import { connectCloud } from './CloudConnection'
import { openSyncDevice } from './SyncDevice'
import SyncReviewApp from './SyncReviewApp'

type Device = ReturnType<typeof openSyncDevice>
type Ready = { device: Device; interrupted: boolean }

// A single writer owns the original ten keys and the recovery journal.
// Check for interrupted writes before mounting any component that saves data.
export default function ConnectedApp({ config }: { config: AuthConfig }) {
  const [ready, setReady] = useState<Ready>()
  const [message, setMessage] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    const signal = controller.signal
    const release = () => controller.abort()
    const resume = (event: PageTransitionEvent) => { if (event.persisted) location.reload() }
    window.addEventListener('pagehide', release)
    window.addEventListener('pageshow', resume)
    async function start() {
      try {
        await navigator.locks.request('margin:app:local-writer', { ifAvailable: true }, async lock => {
          if (signal.aborted) return
          if (!lock) {
            setMessage('別のタブでMarginが開いています。先にそのタブを閉じてください。')
            return
          }
          const device = openSyncDevice(localStorage, config.projectId, config.ownerHash, signal)
          const interrupted = device.interrupted()
          setReady({ device, interrupted })
          await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }))
        })
      } catch {
        if (!signal.aborted) setMessage('保存状態を確認できません。データを消さずにブラウザーの保存設定と空き容量を確認してください。')
      }
    }
    if (navigator.locks) void start()
    return () => {
      release()
      window.removeEventListener('pagehide', release)
      window.removeEventListener('pageshow', resume)
    }
  }, [config])

  if (!navigator.locks) return <main className="app">
    <p role="alert">このブラウザーでは複数タブの同時書き込みを防げません。データを消さずにブラウザーを更新してください。</p>
  </main>
  if (message) return <main className="app">
    <p role="alert">{message}</p>
    <button className="primary-button" onClick={() => location.reload()}>読み直す</button>
  </main>
  if (!ready) return <main className="app"><p role="status">保存状態を確認しています…</p></main>
  return <SyncReviewApp {...ready} connect={uid => connectCloud(config, uid, ready.device.signal)} />
}
