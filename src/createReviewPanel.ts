import { createElement, useSyncExternalStore } from 'react'
import type { SyncPanel } from './AccountSettings'
import { createMarginSync, type SyncRemote } from './MarginSync'
import type { openReviewDevice } from './ReviewDevice'
import type { openSyncDevice } from './SyncDevice'
import { registerRestoreGuard } from './SyncEvents'
import { createAutoSync, type AutoSync } from './AutoSync'
import { getAccountClient } from './AccountClient'
import type { AuthConfig } from './MarginAuth'
import SyncReview from './SyncReview'

declare const __MARGIN_AUTH__: AuthConfig | null

function editing() {
  return !!document.querySelector([
    '.entry-editor', '.course-editor', '.task-editor', '.weekly-editor', '.loose-plan-editor',
    '.habit-editor', '#daily-insight', '#five-minute-content', '[data-sync-draft]', 'dialog[open]',
  ].join(','))
}

export type Device = ReturnType<typeof openReviewDevice> | ReturnType<typeof openSyncDevice>
export type Connector = (uid: string) => SyncRemote

export function createReviewPanel(device: Device, onInterrupted: () => void, connect: Connector) {
  const { local, journal, delta } = device
  const live = 'beforeRestore' in device ? device : undefined
  if (!__MARGIN_AUTH__ || !!live === __MARGIN_AUTH__.emulator || local !== window.localStorage ||
    (!live && (!import.meta.env.DEV || import.meta.env.MODE !== 'auth-emulator' ||
      location.origin !== 'http://127.0.0.1:5183' || local instanceof Storage || journal instanceof Storage))) {
    throw new Error('同期環境を確認できません。')
  }
  type Session = { sync: ReturnType<typeof createMarginSync>; auto?: AutoSync }
  let session: Session | null | undefined
  const listeners = new Set<() => void>()
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }
  let receive: ((fields: string[]) => void) | undefined
  function listenForSync(fn: (fields: string[]) => void) {
    receive = fn
    return () => { receive = undefined }
  }

  function start() {
    const config = __MARGIN_AUTH__
    if (!config || device.signal?.aborted) return
    let stopped = false
    let unsubscribe: (() => void) | undefined
    const update = () => session?.auto?.environment(navigator.onLine, !document.hidden)
    const observer = new MutationObserver(() => session?.auto?.editorClosed())
    const unregister = live && registerRestoreGuard(() => {
      session?.auto?.pauseForRestore()
      live.beforeRestore()
    })
    function account(email: string | null, _error?: string, uid?: string) {
      if (stopped) return
      session?.auto?.dispose()
      session = undefined
      observer.disconnect()
      try {
        if (!email || !uid) return
        const remote = connect(uid)
        const sync = createMarginSync(local, journal, live?.account ?? uid, remote)
        session = { sync }
        if (delta && remote.watch) {
          session.auto = createAutoSync({
            sync, watch: remote.watch, subscribe: device.subscribe, automatic: device.automatic,
            editing, refresh: fields => receive?.(fields), recover: onInterrupted,
          })
          observer.observe(document.body, { childList: true, subtree: true, attributes: true,
            attributeFilter: ['data-sync-draft', 'open'] })
          session.auto.start(navigator.onLine, !document.hidden)
        }
      } catch {
        session?.auto?.dispose()
        session = null
      } finally {
        listeners.forEach(listener => listener())
      }
    }
    void getAccountClient(config).then(client => {
      if (!stopped) unsubscribe = client.watch(account)
    }).catch(() => account(null))
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    document.addEventListener('visibilitychange', update)
    device.signal?.addEventListener('abort', dispose, { once: true })
    function dispose() {
      stopped = true
      unregister?.()
      unsubscribe?.()
      session?.auto?.dispose()
      observer.disconnect()
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
      document.removeEventListener('visibilitychange', update)
      device.signal?.removeEventListener('abort', dispose)
    }
    return dispose
  }

  const Panel: SyncPanel = props => {
    const link = useSyncExternalStore(subscribe, () => session)
    if (link === undefined) return createElement('p', { role: 'status' }, '本人確認中…')
    return link ? createElement(SyncReview, { ...props, ...link, onInterrupted, delta, live })
      : createElement('p', { role: 'alert' }, '同期先を確認できません。ログインし直してください。')
  }
  return { Panel, start, listenForSync }
}
