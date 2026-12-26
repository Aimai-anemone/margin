import { restoreBackupValues, backupRestoreMessage } from './BackupRestore'
import { COURSES_STORAGE_KEY } from './CourseStorage'
import { DAILY_RECORDS_STORAGE_KEY } from './DailyRecordStorage'
import { ENTRY_STORAGE_KEY } from './EntryStorage'
import { FIVE_MINUTE_STORAGE_KEY, isTimer } from './FiveMinuteStorage'
import { HABITS_STORAGE_KEY, HABIT_RECORDS_STORAGE_KEY, habitRecoveryRequired } from './HabitStorage'
import { LOOSE_PLANS_STORAGE_KEY } from './LoosePlanStorage'
import { TASKS_STORAGE_KEY } from './TaskStorage'
import { TIMETABLE_SETTINGS_KEY } from './TimetableStorage'
import { WEEKLY_SCHEDULES_STORAGE_KEY } from './WeeklyScheduleStorage'
import type { SafeStorage } from './StorageSafety'
import { measureMarginData } from './MarginCloudData'
import {
  checkedData, emptyData, planMarginSync, same, type Decisions, type MarginData, type SyncCopy,
} from './MarginSyncPlan'

// No default storage or network client. The caller supplies both explicitly.
export type SyncRemote = {
  watch?: (hint: (revision: number | null) => void, error: () => void) => () => void
  read: (known?: SyncCopy | null) => Promise<SyncCopy | null>
  commit: (expected: SyncCopy | null, data: MarginData, checkLocal: () => void, reason?: 'restore') => Promise<void>
}
const keys = {
  entry: ENTRY_STORAGE_KEY, tasks: TASKS_STORAGE_KEY, courses: COURSES_STORAGE_KEY,
  timetableSettings: TIMETABLE_SETTINGS_KEY, loosePlans: LOOSE_PLANS_STORAGE_KEY,
  weeklySchedules: WEEKLY_SCHEDULES_STORAGE_KEY, dailyRecords: DAILY_RECORDS_STORAGE_KEY,
  fiveMinuteStarts: FIVE_MINUTE_STORAGE_KEY, habits: HABITS_STORAGE_KEY, habitRecords: HABIT_RECORDS_STORAGE_KEY,
} satisfies Record<keyof MarginData, string>
const fields = Object.keys(keys) as (keyof MarginData)[]
export const syncStorageKeys: ReadonlySet<string> = new Set(Object.values(keys))
export const syncFields: ReadonlySet<string> = new Set(fields)
type Raw = Record<keyof MarginData, string | null>
export const stale = '確認後にデータが変わりました。再度比較してください。'
const broken = '同期用のデータを確認できません。上書きを中止しました。'

function snapshot(store: SafeStorage): Raw {
  if (habitRecoveryRequired(store)) throw new Error(broken)
  return Object.fromEntries(fields.map(field => [field, store.getItem(keys[field])])) as Raw
}

function sameSnapshot(left: Raw, right: Raw) {
  return fields.every(field => left[field] === right[field])
}

function parse(text: string): unknown {
  try { return JSON.parse(text) } catch { throw new Error(broken) }
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function localData(raw: Raw, measure?: (bytes: number) => void) {
  const data: Record<string, unknown> = emptyData()
  for (const field of fields) {
    const text = raw[field]
    if (text === null) continue
    if (field === 'fiveMinuteStarts') {
      const state = parse(text)
      if (!object(state) || !(state.activeTimer === null || isTimer(state.activeTimer))) throw new Error(broken)
      // Only completed counts are shared. The timer belongs to this device.
      data[field] = state.counts
    } else data[field] = field === 'entry' ? text : parse(text)
  }
  const { clean, total } = measureMarginData(data)
  measure?.(total)
  return clean
}

function nextSnapshot(raw: Raw, current: MarginData, next: MarginData) {
  const result = { ...raw }
  for (const field of fields) {
    if (same(current[field], next[field])) continue
    if (field === 'fiveMinuteStarts') {
      const state = raw[field] === null ? { activeTimer: null } : parse(raw[field])
      if (!object(state)) throw new Error(broken)
      result[field] = JSON.stringify({ ...state, counts: next.fiveMinuteStarts })
    } else result[field] = field === 'entry' ? next.entry : JSON.stringify(next[field])
  }
  if (!same(localData(result), next)) throw new Error(broken)
  return result
}

function copy(value: unknown): SyncCopy | null {
  if (value === null) return null
  if (!object(value) || typeof value.revision !== 'number' ||
    !Number.isSafeInteger(value.revision) || value.revision < 1) throw new Error(broken)
  return { revision: value.revision, data: checkedData(value.data) }
}

function checkedRaw(value: unknown): Raw {
  if (!object(value) || fields.some(field => value[field] !== null && typeof value[field] !== 'string')) {
    throw new Error(broken)
  }
  const raw = value as Raw
  localData(raw)
  return raw
}

function write(store: SafeStorage, current: Raw, next: Raw) {
  const changes = fields.filter(field => current[field] !== next[field])
    .map(field => ({ key: keys[field], value: next[field] }))
  const result = restoreBackupValues(changes, store)
  if (result.status !== 'success') throw new Error(backupRestoreMessage(result))
}

// The journal must be separate from the ten app keys and scoped to one account.
// Keep both sides of the last change, including the exact pre-sync local strings.
type Backup = { before: Raw; after: Raw; cloud: SyncCopy | null; sentRevision?: number }
type Journal = { base: SyncCopy | null; backup: Backup | null; applying: boolean; sending?: boolean; undoing?: boolean }

export function journalKey(account: string) {
  return 'margin-sync-v1:' + account
}

function readJournal(text: string | null): Journal {
  if (text === null) return { base: null, backup: null, applying: false }
  const value = parse(text)
  if (!object(value) || typeof value.applying !== 'boolean' ||
    (value.sending !== undefined && value.sending !== true) ||
    (value.undoing !== undefined && value.undoing !== true) ||
    [value.applying, value.sending, value.undoing].filter(Boolean).length > 1) throw new Error(broken)
  const base = copy(value.base)
  if (value.backup === null && base && !value.applying && !value.sending && !value.undoing) return { base, backup: null, applying: false }
  if (!object(value.backup)) throw new Error(broken)
  const { before, after, cloud, sentRevision } = value.backup
  const previous = copy(cloud)
  if ((value.sending || value.undoing) && sentRevision === undefined) throw new Error(broken)
  if (value.undoing && (!previous || base)) throw new Error(broken)
  if (sentRevision !== undefined && (typeof sentRevision !== 'number' || !Number.isSafeInteger(sentRevision) ||
    sentRevision !== (previous?.revision ?? 0) + 1)) {
    throw new Error(broken)
  }
  return { base, applying: value.applying, sending: value.sending, undoing: value.undoing, backup: {
    before: checkedRaw(before), after: checkedRaw(after), cloud: previous, sentRevision,
  } }
}

export function needsLocalRecovery(journal: SafeStorage, account: string) {
  return readJournal(journal.getItem(journalKey(account))).applying
}

export function canReplaceLocal(journal: SafeStorage, account: string) {
  const state = readJournal(journal.getItem(journalKey(account)))
  return !state.applying && !state.sending && !state.undoing
}

export function createMarginSync(store: SafeStorage, journal: SafeStorage, account: string, remote: SyncRemote) {
  if (!account.trim() || !store || !journal || store === journal) throw new Error(broken)
  const key = journalKey(account)
  function remember(value: Journal) {
    const text = JSON.stringify(value)
    journal.setItem(key, text)
    if (journal.getItem(key) !== text) throw new Error('同期前の退避を確認できません。')
    return text
  }

  async function preview(guard?: () => void, imported = false) {
    let marker = journal.getItem(key)
    const state = readJournal(marker)
    if (state.applying) throw new Error('前回の反映が中断されました。先に端末を復旧してください。')
    const raw = snapshot(store)
    const local = localData(raw)
    const checkLocal = () => {
      guard?.()
      if (journal.getItem(key) !== marker || !sameSnapshot(snapshot(store), raw)) throw new Error(stale)
    }
    const cloud = copy(await remote.read(state.base))
    checkLocal()
    // A lost acknowledgement is not proof of a failed commit. If the server
    // has the exact sent copy, compare subsequent edits to the local copy at send.
    if (state.undoing) throw new Error(stale)
    const uncertain = !!state.sending
    // A JSON file has no sync history. Missing rows in it are not deletions.
    if (imported && state.base) planMarginSync(state.base, state.base.data, cloud)
    let anchor = imported ? null : state.base
    let confirmedUpload: Backup | undefined
    if (state.sending && state.backup) {
      const previous = state.backup.cloud
      if (!same(previous, cloud)) {
        if (!cloud || cloud.revision <= (previous?.revision ?? 0)) throw new Error(stale)
        if (same(cloud.data, localData(state.backup.after))) {
          anchor = { revision: previous?.revision ?? 0, data: localData(state.backup.before) }
          if (cloud.revision === state.backup.sentRevision) confirmedUpload = state.backup
        }
      }
    }
    // Clearing the entry intentionally removes its key, unlike the other fields.
    // Confirm deletion of an entry alone. Treat wider loss as a device reset.
    const missing = fields.filter(field => anchor && raw[field] === null &&
      !same(local[field], anchor.data[field]) && !same(local[field], cloud?.data[field]))
    const candidate = { ...local }
    const reset = fields.every(field => raw[field] === null)
    if (cloud) {
      for (const field of missing) {
        if (field !== 'entry' || missing.length > 1 || reset) Object.assign(candidate, { [field]: cloud.data[field] })
      }
    }
    const plan = planMarginSync(anchor, candidate, cloud)
    const cleared = state.base && same(local, emptyData()) && !same(local, state.base.data) && !same(local, cloud?.data)
    const needsConfirmation = imported || plan.initial || missing.length > 0 || Boolean(cleared) || uncertain
    return {
      initial: !state.base, needsConfirmation, uncertain, missing: [...missing], conflicts: structuredClone(plan.conflicts),
      local: structuredClone(local), cloud: structuredClone(cloud), proposed: structuredClone(plan.next),
      resolve(choices: Decisions) {
        return structuredClone(planMarginSync(anchor, candidate, cloud, choices).next)
      },
      async apply(options: { confirmed?: boolean; choices?: Decisions; restoredBackup?: boolean } = {}) {
        if (needsConfirmation && options.confirmed !== true) throw new Error('同期前に両方の内容を確認してください。')
        const { next, conflicts } = options.choices?.size ? planMarginSync(anchor, candidate, cloud, options.choices) : plan
        if (conflicts.length) throw new Error('競合した項目ごとに残す内容を選んでください。')
        checkLocal()
        if (!same(copy(await remote.read(cloud)), cloud)) throw new Error(stale)
        checkLocal()
        if (!next) {
          if (uncertain) remember({ base: state.base, backup: state.backup, applying: false })
          return
        }
        const upload = !same(next, cloud?.data)
        const after = nextSnapshot(raw, local, next)
        const base = { revision: (cloud?.revision ?? 0) + Number(upload), data: next }
        if (!upload && sameSnapshot(after, raw)) {
          if (uncertain || !same(state.base, base)) remember({ base, backup: state.backup, applying: false })
          return
        }
        // Finishing an acknowledged upload after restart is still the same sync.
        // Keep its original server copy so the user can undo either side.
        const backup = confirmedUpload && !upload && sameSnapshot(raw, confirmedUpload.before)
          ? confirmedUpload : { before: raw, after, cloud, sentRevision: upload ? base.revision : undefined }
        marker = remember({ base: state.base, backup, applying: !upload, ...(upload && { sending: true }) })
        if (upload) {
          await remote.commit(cloud, next, checkLocal, options.restoredBackup ? 'restore' : undefined)
        }
        checkLocal()
        // From here until the final marker, a restart must recover before syncing.
        if (!sameSnapshot(after, raw)) {
          if (upload) remember({ base: state.base, applying: true, backup })
          write(store, raw, after)
        }
        remember({ base, backup, applying: false })
      },
    }
  }

  function restoreLocal() {
    const state = readJournal(journal.getItem(key))
    if (state.sending || state.undoing) throw new Error(stale)
    if (!state.backup) throw new Error('同期前の退避がありません。')
    const { before, after } = state.backup
    const current = snapshot(store)
    // Never rewind a timer or any other edits made after the preview.
    if (fields.some(field => current[field] !== after[field] &&
      (!state.applying || current[field] !== before[field]))) throw new Error(stale)
    remember({ base: state.base, backup: state.backup, applying: true })
    write(store, current, before)
    // Explicitly unlink the baseline. Undo must not propagate a deletion.
    remember({ base: null, backup: state.backup, applying: false })
  }

  // A cloud undo is a separate, explicitly confirmed new revision. Never
  // delete a first upload or roll back changes made by another device.
  async function previewCloudRestore() {
    let marker = journal.getItem(key)
    const state = readJournal(marker)
    const backup = state.backup
    const previous = backup?.cloud
    if (!backup || !previous || state.applying || state.sending || state.undoing ||
      backup.sentRevision !== previous.revision + 1) {
      throw new Error('この端末の直前の送信を確認できません。')
    }
    const raw = snapshot(store)
    localData(raw)
    const check = () => {
      if (journal.getItem(key) !== marker || !sameSnapshot(snapshot(store), raw)) throw new Error(stale)
    }
    const current = copy(await remote.read())
    check()
    if (!current || current.revision !== backup.sentRevision || !same(current.data, localData(backup.after))) {
      throw new Error(stale)
    }
    return {
      previous: structuredClone(previous), current: structuredClone(current),
      async apply(confirmed: boolean) {
        if (confirmed !== true) throw new Error('復旧する内容を確認してください。')
        check()
        if (!same(copy(await remote.read()), current)) throw new Error(stale)
        check()
        marker = remember({ base: null, backup, applying: false, undoing: true })
        await remote.commit(current, previous.data, check, 'restore')
        check()
        // Keep the pre-undo copy for review and require a fresh comparison.
        remember({ base: null, backup: { before: backup.before, after: backup.after, cloud: current }, applying: false })
      },
    }
  }

  // A lost reply to an undo must never turn into a new upload. Only settle
  // the local marker when the server matches one of the two expected copies.
  async function checkCloudRestore() {
    const marker = journal.getItem(key)
    const { undoing, backup } = readJournal(marker)
    if (!undoing || !backup?.cloud || !backup.sentRevision) throw new Error(stale)
    const sent = { revision: backup.sentRevision, data: localData(backup.after) }
    const current = copy(await remote.read())
    if (journal.getItem(key) !== marker || !current) throw new Error(stale)
    const restored = current.revision === sent.revision + 1 && same(current.data, backup.cloud.data)
    if (!restored && !same(current, sent)) throw new Error(stale)
    remember({ base: null, applying: false, backup: restored
      ? { before: backup.before, after: backup.after, cloud: sent } : backup })
    return restored
  }

  function previousCopies() {
    const { backup } = readJournal(journal.getItem(key))
    return backup && { local: localData(backup.before), cloud: backup.cloud }
  }

  function status(measure?: (bytes: number) => void) {
    const state = readJournal(journal.getItem(key))
    const current = snapshot(store)
    const data = state.applying ? null : localData(current, measure)
    const backup = state.backup
    return {
      revision: state.base?.revision, interrupted: state.applying, uncertain: !!(state.sending || state.undoing),
      ...(state.undoing && { checkingRestore: true }),
      pending: !!state.base && !!data && !same(data, state.base.data),
      canRestoreLocal: !!backup && !state.sending && !state.undoing &&
        (state.applying || sameSnapshot(current, backup.after) && !sameSnapshot(current, backup.before)),
      canRestoreCloud: !!backup?.cloud && backup.sentRevision === backup.cloud.revision + 1 &&
        (!state.base || state.base.revision === backup.sentRevision) && !state.applying && !state.sending && !state.undoing,
    }
  }

  return { preview, restoreLocal, previewCloudRestore, checkCloudRestore, previousCopies, status, currentData: () => localData(snapshot(store)) }
}
