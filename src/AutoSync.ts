import { type createMarginSync, type SyncRemote } from './MarginSync'
import { syncSizeError } from './MarginCloudData'
import { same, type MarginData } from './MarginSyncPlan'

type Phase = 'off' | 'initial' | 'waiting' | 'syncing' | 'current' | 'offline' | 'hidden' |
  'editing' | 'review' | 'conflict' | 'confirm' | 'recovery' | 'capacity' | 'limit' | 'failed'
type Options = {
  sync: ReturnType<typeof createMarginSync>
  subscribe: (listener: () => void) => () => void
  automatic: (enabled?: boolean) => boolean
  watch: NonNullable<SyncRemote['watch']>
  editing: () => boolean
  refresh: (fields: (keyof MarginData)[]) => void
  recover: () => void
  delay?: number
}

export type AutoSync = ReturnType<typeof createAutoSync>

// One in-flight operation;
// notifications invalidate a comparison, never overwrite a user's decision.
export function createAutoSync(options: Options) {
  const { sync, delay = 900 } = options
  const listeners = new Set<() => void>()
  let state = { phase: 'off' as Phase, enabled: false }
  let active = false
  let online = true
  let visible = true
  let manual = false
  let running = false
  let reconnect = false
  let epoch = 0
  let dirty = false
  let revision: number | undefined
  let hinted: number | null | undefined
  let stopWatch: (() => void) | undefined
  let stopLocal: (() => void) | undefined
  let timer: ReturnType<typeof setTimeout> | undefined

  function show(phase: Phase, enabled = state.enabled) {
    state = { phase, enabled }
    listeners.forEach(listener => listener())
  }

  function stop() {
    epoch++
    clearTimeout(timer)
    stopWatch?.()
    stopWatch = undefined
    hinted = undefined
    dirty = false
  }

  function hold(phase: Phase) {
    reconnect = false
    stop()
    show(phase)
    if (phase === 'recovery') options.recover()
  }

  function failure(error: unknown) {
    if (error instanceof Error && error.message === syncSizeError) return hold('limit')
    if (error instanceof Error && ['QuotaExceededError', 'NS_ERROR_DOM_QUOTA_REACHED'].includes(error.name)) {
      return hold('capacity')
    }
    hold('failed')
  }

  function schedule() {
    if (!stopWatch || running) return
    clearTimeout(timer)
    show('waiting')
    timer = setTimeout(run, delay)
  }

  async function run() {
    if (!stopWatch || running) return
    const generation = epoch
    running = true
    dirty = false
    hinted = undefined
    show('syncing')
    let receiving = false
    function guard() {
      if (generation !== epoch || (receiving && options.editing())) throw new Error('中断')
    }
    try {
      const preview = await sync.preview(guard)
      guard()
      if (preview.conflicts.length) return hold('conflict')
      if (preview.initial || preview.needsConfirmation || !preview.proposed || !preview.cloud) return hold('confirm')
      const next = preview.proposed
      const changed = (Object.keys(next) as (keyof MarginData)[])
        .filter(field => !same(preview.local[field], next[field]))
      receiving = changed.length > 0
      if (receiving && options.editing()) return show('editing')
      const upload = !same(next, preview.cloud.data)
      if (upload || receiving || revision !== preview.cloud.revision) await preview.apply()
      revision = preview.cloud.revision + Number(upload)
      // The synchronous local writes during apply also emit change events.
      // Its final guard verified all ten keys immediately before those writes.
      dirty = false
      if (receiving) options.refresh(changed)
      if (generation === epoch) show('current')
    } catch (error) {
      if (generation !== epoch) return
      try {
        const status = sync.status()
        if (status.interrupted) return hold('recovery')
        if (status.uncertain) return hold('confirm')
      } catch (cause) { return failure(cause) }
      if (receiving && options.editing()) return show('editing')
      if (!dirty && (hinted === undefined || hinted === revision)) failure(error)
    } finally {
      running = false
      if (generation !== epoch) {
        if (reconnect && active && !manual) connect()
      } else if (state.phase !== 'editing' && (dirty || (hinted !== undefined && hinted !== revision))) {
        schedule()
      }
    }
  }

  function connect() {
    stop()
    reconnect = running
    if (!active || manual || running) return
    try {
      const enabled = options.automatic()
      if (!enabled) return show('off', false)
      show('waiting', true)
      const status = sync.status()
      revision = status.revision
      if (status.interrupted) return hold('recovery')
      if (status.uncertain) return hold('confirm')
      if (!revision) return show('initial')
      if (!online || !visible) return show(!online ? 'offline' : 'hidden')
      const generation = epoch
      stopWatch = options.watch(value => {
        if (epoch !== generation || value === revision) return
        hinted = value
        schedule()
      }, () => {
        if (epoch === generation) hold('failed')
      })
      // On resume compare with the server even if the revision number matches.
      schedule()
    } catch (error) { failure(error) }
  }

  return {
    snapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    start(isOnline = true, isVisible = true) {
      active = true
      online = isOnline
      visible = isVisible
      stopLocal = options.subscribe(() => {
        dirty = true
        if (state.phase !== 'editing') schedule()
      })
      connect()
    },
    dispose() {
      active = false
      stopLocal?.()
      stop()
    },
    environment(isOnline: boolean, isVisible: boolean) {
      if (online === isOnline && visible === isVisible) return
      online = isOnline
      visible = isVisible
      connect()
    },
    editorClosed() {
      if (state.phase === 'editing' && !options.editing()) schedule()
    },
    pauseForRestore() {
      if (!active || manual || running) throw new Error('同期の終了を待ってください。')
      stop()
      if (options.automatic(false)) throw new Error('自動同期を停止できません。')
      show('off', false)
    },
    enable(enabled: boolean) {
      if (!active || manual || running) return
      try {
        if (enabled && !sync.status().revision) return show('initial')
        if (options.automatic(enabled) !== enabled) return hold('failed')
        connect()
      } catch (error) { failure(error) }
    },
    beginManual() {
      if (!active || running || options.editing()) return false
      stop()
      manual = true
      show('review')
      return true
    },
    endManual() {
      if (!manual) return
      manual = false
      connect()
    },
  }
}
