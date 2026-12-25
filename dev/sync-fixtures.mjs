import { registerHooks } from 'node:module'

const hooks = registerHooks({
  resolve(path, context, next) {
    if (path.startsWith('./') && !/\.[a-z]+$/i.test(path) && context.parentURL?.endsWith('.ts')) {
      return next(path + '.ts', context)
    }
    return next(path, context)
  },
})
export const { createMarginSync } = await import('../src/MarginSync.ts')
export const { openSyncDevice } = await import('../src/SyncDevice.ts')
export const { beforeBackupRestore, registerRestoreGuard } = await import('../src/SyncEvents.ts')
export const { saveStoredText } = await import('../src/StorageSafety.ts')
export const { createAutoSync } = await import('../src/AutoSync.ts')
export const { openReviewDevice, withReviewTab } = await import('../src/ReviewDevice.ts')
export const { MAX_BACKUP_FILE_SIZE, isValidBackupData, prepareBackupForRestore } = await import('../src/BackupValidation.ts')
export const { restoreBackupValues } = await import('../src/BackupRestore.ts')
export const { connectTestStorage } = await import('../src/SyncEmulator.ts')
export const { appendDelta, dataDigest, decodeLog, digest, replay } = await import('../src/MarginDelta.ts')
export const { emptyData, checkedData, planMarginSync } = await import('../src/MarginSyncPlan.ts')
export const { encodeMarginParts, decodeMarginParts } = await import('../src/MarginCloudData.ts')
hooks.deregister()

export function memory(entries = []) {
  const values = new Map(entries)
  return {
    values, getItem: key => values.get(key) ?? null,
    setItem(key, value) { values.set(key, value) },
    removeItem(key) { values.delete(key) },
    put(key, data) { this.setItem(key, JSON.stringify(data)) },
    read(key) { return JSON.parse(this.getItem(key)) },
  }
}

export function task(id, title = id) {
  return { id, title, completed: false, deadline: '', firstStep: '', format: '' }
}

export const timer = {
  id: 'timer', date: '2026-01-01', startedAt: 1, endsAt: 300001, content: '端末限定', counted: false,
}
export const owner = 'margin-test-owner'
export const confirmed = { confirmed: true }

export function dailyFixture(count = 132) {
  const now = '2026-01-01T00:00:00.000Z'
  return Array.from({ length: count }, (_, i) => ({
    date: new Date(Date.UTC(2024, 0, i + 1)).toISOString().slice(0, 10),
    screenTimeMinutes: 90, unintendedMinutes: 10, insight: '風'.repeat(10000),
    loosePlans: [], createdAt: now, updatedAt: now,
  }))
}
