import { canReplaceLocal, journalKey, needsLocalRecovery, stale } from './MarginSync'
import { decodeSnapshot, encodeSnapshot } from './ReviewSnapshot'
import { onSaved } from './SyncEvents'
import type { SafeStorage } from './StorageSafety'

// Only the journal and the opt-in are new. App data stays in the original ten keys.
export function openSyncDevice(local: SafeStorage, project: string, ownerHash: string, signal: AbortSignal) {
  const account = project + ':' + ownerHash
  const key = journalKey(account)
  const preference = key + ':mode'
  const check = () => {
    if (signal.aborted) throw new Error(stale)
  }
  const journal: SafeStorage = {
    getItem(name) {
      check()
      if (name !== key) throw new Error(stale)
      const raw = local.getItem(key)
      if (raw === null) return null
      const value = decodeSnapshot(raw)
      if (value?.version !== 1 || value.device !== 'local' || value.owner !== account ||
        !Array.isArray(value.rows) || value.rows.length || typeof value.journal !== 'string') throw new Error(stale)
      return value.journal
    },
    setItem(name, value) {
      check()
      if (name !== key) throw new Error(stale)
      local.setItem(key, encodeSnapshot('local', account, new Map(), value))
    },
    removeItem() { throw new Error(stale) },
  }
  function mode() {
    check()
    const value = local.getItem(preference)
    if (value !== null && !['on', 'off', 'restored'].includes(value)) throw new Error(stale)
    return value
  }
  function setMode(value: string) {
    check()
    local.setItem(preference, value)
    if (mode() !== value) throw new Error(stale)
  }
  function automatic(enable?: boolean) {
    if (enable !== undefined) {
      if (mode() === 'restored') {
        if (enable) throw new Error(stale)
        return false
      }
      setMode(enable ? 'on' : 'off')
    }
    return mode() === 'on'
  }
  return {
    local, account, journal, automatic, signal, subscribe: onSaved, delta: true,
    interrupted: () => needsLocalRecovery(journal, account),
    beforeRestore() {
      check()
      if (!canReplaceLocal(journal, account)) throw new Error(stale)
      // Persist the fence BEFORE any JSON replacement. A reload, logout or
      // interrupted import must never cause an automatic upload.
      setMode('restored')
    },
    restored: () => mode() === 'restored',
    reviewed() { if (mode() === 'restored') setMode('off') },
  }
}
