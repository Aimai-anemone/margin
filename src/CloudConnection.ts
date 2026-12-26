import { getApp } from 'firebase/app'
import { getAuth } from 'firebase/auth'
import { getFirestore, setLogLevel } from 'firebase/firestore'
import { deltaRemote } from './DeltaEmulator'
import type { AuthConfig } from './MarginAuth'
import { stale } from './MarginSync'

export function connectCloud(config: AuthConfig, verifiedUid: string, signal: AbortSignal) {
  const app = getApp('margin-pwa')
  const auth = getAuth(app)
  const user = auth.currentUser
  const check = () => {
    if (config.emulator || config.projectId.startsWith('demo-') || !window.isSecureContext ||
      location.protocol !== 'https:' || auth.emulatorConfig || signal.aborted ||
      app.options.projectId !== config.projectId || app.options.appId !== config.appId ||
      !verifiedUid || !user || user !== auth.currentUser || user.uid !== verifiedUid) throw new Error(stale)
  }
  check()
  setLogLevel('silent')
  return deltaRemote(getFirestore(app), verifiedUid, check,
    { reads: 0, writes: 0, deletes: 0, download: 0, upload: 0 })
}
