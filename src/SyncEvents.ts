// Only notify after a successful save. No record contents leave the caller.
const listeners = new Set<() => void>()
let pauseForRestore: (() => void) | undefined

export function onSaved(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function notifySaved() {
  for (const listener of listeners) {
    try { listener() } catch { /* A notification cannot undo an already successful write. */ }
  }
}

export function registerRestoreGuard(guard: () => void) {
  pauseForRestore = guard
  return () => { if (pauseForRestore === guard) pauseForRestore = undefined }
}

export function beforeBackupRestore() {
  pauseForRestore?.()
}
