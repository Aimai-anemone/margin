import { useEffect, useState } from 'react'
import App from './App'
import AccountSettings, { type SyncPanel } from './AccountSettings'
import { MarginTheme } from './ui/MarginControls'
import { createReviewPanel, type Device, type Connector } from './createReviewPanel'

// Do not mount the timer or initialize default settings on a half-applied device.
function Recovery({ panel, resume }: { panel: SyncPanel; resume: () => void }) {
  const [busy, setBusy] = useState(false)
  return <MarginTheme>
    <main className="app">
      <h1 className="card-title">同期前の状態に戻す</h1>
      <p role="alert">同期が途中で止まりました。本人アカウントで「端末の復旧を確認」を選んでください。</p>
      <AccountSettings panel={panel} controls={{ busy, setBusy, refresh: resume }} />
    </main>
  </MarginTheme>
}

export default function SyncReviewApp({ device, interrupted, connect }: {
  device: Device; interrupted: boolean; connect: Connector
}) {
  const [recovering, setRecovering] = useState(interrupted)
  const [review] = useState(() => createReviewPanel(device, () => setRecovering(true), connect))
  useEffect(() => review.start(), [review])
  return recovering
    ? <Recovery panel={review.Panel} resume={() => setRecovering(device.interrupted())} />
    : <App syncPanel={review.Panel} listenForSync={review.listenForSync} />
}
