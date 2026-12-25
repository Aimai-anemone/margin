import { journalKey, needsLocalRecovery, stale, syncStorageKeys } from './MarginSync'
import type { SafeStorage } from './StorageSafety'
import { encodeSnapshot, decodeSnapshot } from './ReviewSnapshot'
import { FIVE_MINUTE_STORAGE_KEY, isTimer } from './FiveMinuteStorage'

// Only the emulator preview uses these slots. Never enumerate the browser's
// storage, fall back to plain Margin keys, or re-seed an existing device.
export const reviewOwner = 'margin-test-owner'
const marker = journalKey(reviewOwner)
const invalid = 'テスト端末の保存状態を確認できません。データは初期化していません。'

function timerOnly(before: string | undefined, after: string) {
  try {
    const old = before === undefined ? { counts: [] } : JSON.parse(before)
    const next = JSON.parse(after)
    return Array.isArray(next.counts) && (next.activeTimer === null || isTimer(next.activeTimer)) &&
      JSON.stringify(old.counts) === JSON.stringify(next.counts)
  } catch { return false }
}

function deviceKey(device: string) {
  if (!['full', 'empty', 'delta-full', 'delta-empty'].includes(device)) throw new Error(invalid)
  return 'margin-review:demo-margin-auth:' + reviewOwner + ':' + device + ':v1'
}

// Take ownership before the first read, including recovery and timer startup.
// Never queue an old operation for a later run in a different tab.
export async function withReviewTab(locks: LockManager, device: string, signal: AbortSignal,
  start: () => Promise<void>) {
  return locks.request(deviceKey(device), { mode: 'exclusive', ifAvailable: true }, async lock => {
    if (!lock || signal.aborted) return false
    const closed = new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }))
    await start()
    await closed
    return true
  })
}

export function openReviewDevice(storage: SafeStorage, device: string, seed: Storage, signal?: AbortSignal) {
  if (seed === storage || signal?.aborted) throw new Error(invalid)
  const key = deviceKey(device)
  let saved = storage.getItem(key)
  const rows = new Map<string, string>()
  let journalText: string | null = null
  const listeners = new Set<() => void>()
  const autoKey = key + ':auto'

  function subscribe(listener: () => void) {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }

  // Opt-in belongs to this test device only. Never include it in shared data.
  function automatic(enabled?: boolean) {
    check()
    if (enabled !== undefined) storage.setItem(autoKey, enabled ? 'on' : 'off')
    return storage.getItem(autoKey) === 'on'
  }

  // Each synchronous write replaces one complete device image. The marker
  // cannot disappear independently of the local rows on a browser restart.
  function check() {
    if (signal?.aborted || storage.getItem(key) !== saved) throw new Error(stale)
  }
  function persist(next: Map<string, string>, text: string | null) {
    const value = encodeSnapshot(device, reviewOwner, next, text)
    check()
    storage.setItem(key, value)
    saved = value
    check()
  }
  if (saved === null) {
    for (let i = 0; i < seed.length; i++) {
      const name = seed.key(i)
      if (name === null || !syncStorageKeys.has(name)) throw new Error(invalid)
      const value = seed.getItem(name)
      if (value === null) throw new Error(invalid)
      rows.set(name, value)
    }
    persist(rows, null)
  } else {
    const value = decodeSnapshot(saved)
    if (value?.version !== 1 || value.device !== device || value.owner !== reviewOwner ||
      !Array.isArray(value.rows) || !(value.journal === null || typeof value.journal === 'string')) {
      throw new Error(invalid)
    }
    for (const row of value.rows) {
      if (!Array.isArray(row) || row.length !== 2 || !syncStorageKeys.has(row[0]) ||
        typeof row[1] !== 'string' || rows.has(row[0])) throw new Error(invalid)
      rows.set(row[0], row[1])
    }
    journalText = value.journal
  }

  const journal: SafeStorage = {
    getItem(name) {
      if (name !== marker) throw new Error(invalid)
      check()
      return journalText
    },
    setItem(name, text) {
      if (name !== marker) throw new Error(invalid)
      persist(rows, text)
      journalText = text
    },
    removeItem() { throw new Error(invalid) },
  }
  const local: Storage = {
    get length() { return rows.size },
    key(index: number) { return [...rows.keys()][index] ?? null },
    getItem(name: string) { check(); return rows.get(name) ?? null },
    setItem(name: string, value: string) {
      if (!syncStorageKeys.has(name) || typeof value !== 'string') throw new Error(invalid)
      const before = rows.get(name)
      const changed = before !== value && !(name === FIVE_MINUTE_STORAGE_KEY && timerOnly(before, value))
      persist(new Map(rows).set(name, value), journalText)
      rows.set(name, value)
      if (changed) listeners.forEach(listener => listener())
    },
    removeItem(name: string) {
      const next = new Map(rows)
      next.delete(name)
      persist(next, journalText)
      if (rows.delete(name)) listeners.forEach(listener => listener())
    },
    clear() { throw new Error(invalid) },
  }
  return { local, journal, subscribe, automatic, signal, delta: device.startsWith('delta-'),
    interrupted: () => needsLocalRecovery(journal, reviewOwner) }
}
