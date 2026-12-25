import { type decodeMarginParts, measureMarginData } from './MarginCloudData'
import { createDefaultTimetableSettings } from './TimetableStorage'

export type MarginData = ReturnType<typeof decodeMarginParts>
export type SyncCopy = { revision: number; data: MarginData }
export type Decisions = ReadonlyMap<string, 'local' | 'cloud'>
export type Conflict = {
  key: string
  field: keyof MarginData
  local: unknown
  cloud: unknown
}

// Reuse the same whitelist, limits and stable field order in both directions.
export function checkedData(value: unknown): MarginData {
  return measureMarginData(value).clean
}

export function same(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b)
}

export function emptyData(): MarginData {
  return checkedData({
    entry: '', tasks: [], courses: [], timetableSettings: createDefaultTimetableSettings(),
    loosePlans: [], weeklySchedules: [], fiveMinuteStarts: [], dailyRecords: [],
    habits: [], habitRecords: [],
  })
}

function id(item: unknown) {
  if (item && typeof item === 'object' && 'id' in item && typeof item.id === 'string') return item.id
  throw new Error('同期する項目の ID を確認できません。')
}

// A missing baseline is never evidence that a record was deleted.
export function planMarginSync(
  base: SyncCopy | null, local: MarginData, remote: SyncCopy | null, choices?: Decisions,
) {
  const conflicts: Conflict[] = []
  if (base && (!remote || remote.revision < base.revision ||
    (remote.revision === base.revision && !same(remote.data, base.data)))) {
    throw new Error('前回の同期と保存先の更新番号が一致しません。')
  }
  const empty = emptyData()
  const initial = !base && !same(local, remote?.data ?? empty)
  if (!remote) return { initial, conflicts, next: same(local, empty) ? null : local }
  if (!base && same(local, empty)) return { initial, conflicts, next: remote.data }
  if (same(local, remote.data) || (base && same(base.data, remote.data))) return { initial, conflicts, next: local }
  if (base && same(local, base.data)) return { initial, conflicts, next: remote.data }

  const before = base?.data ?? empty
  const cloud = remote.data
  function pick<T>(field: keyof MarginData, identity: string, old: T, left: T, right: T): T {
    if (same(left, right)) return left
    if (same(left, old)) return right
    if (same(right, old)) return left
    const key = JSON.stringify([field, identity])
    const choice = choices?.get(key)
    if (choice !== 'local' && choice !== 'cloud') conflicts.push({ key, field, local: left, cloud: right })
    return choice === 'cloud' ? right : left
  }

  function list<T>(field: keyof MarginData, original: T[], left: T[], right: T[], key: (row: T) => string) {
    const index = (rows: T[]) => new Map(rows.map(row => [key(row), row]))
    const old = index(original)
    const here = index(left)
    const there = index(right)
    const rows: T[] = []
    for (const identity of new Set([...there.keys(), ...here.keys()])) {
      const value = pick(field, identity, old.get(identity), here.get(identity), there.get(identity))
      if (value !== undefined) rows.push(value)
    }
    return rows
  }

  // A complete deletion conflicts with edits to the habit OR its history.
  // Otherwise merge records by habit and day, even if two devices assigned different IDs.
  const removed = new Set<string>()
  const histories = (data: MarginData, habitId: string) => ({
    habit: data.habits.find(h => h.id === habitId),
    records: data.habitRecords.filter(r => r.habitId === habitId),
  })
  const habits: MarginData['habits'] = []
  const habitRecords: MarginData['habitRecords'] = []
  for (const { id } of before.habits) {
    if (local.habits.some(h => h.id === id) && cloud.habits.some(h => h.id === id)) continue
    removed.add(id)
    const kept = pick('habits', id, histories(before, id), histories(local, id), histories(cloud, id))
    if (kept.habit) habits.push(kept.habit)
    habitRecords.push(...kept.records)
  }
  const remaining = (data: MarginData) => data.habits.filter(h => !removed.has(h.id))
  const records = (data: MarginData) => data.habitRecords.filter(r => !removed.has(r.habitId))
  habits.push(...list('habits', remaining(before), remaining(local), remaining(cloud), id))
  habitRecords.push(...list('habitRecords', records(before), records(local), records(cloud),
    item => JSON.stringify([item.habitId, item.date])))

  const next = {
    entry: pick('entry', '', before.entry, local.entry, cloud.entry),
    timetableSettings: pick('timetableSettings', '', before.timetableSettings, local.timetableSettings, cloud.timetableSettings),
    tasks: list('tasks', before.tasks, local.tasks, cloud.tasks, id),
    courses: list('courses', before.courses, local.courses, cloud.courses, id),
    loosePlans: list('loosePlans', before.loosePlans, local.loosePlans, cloud.loosePlans, id),
    weeklySchedules: list('weeklySchedules', before.weeklySchedules, local.weeklySchedules, cloud.weeklySchedules, id),
    dailyRecords: list('dailyRecords', before.dailyRecords, local.dailyRecords, cloud.dailyRecords, item => item.date),
    fiveMinuteStarts: list('fiveMinuteStarts', before.fiveMinuteStarts, local.fiveMinuteStarts, cloud.fiveMinuteStarts, item => item.date),
    habits, habitRecords,
  }
  return { initial, conflicts, next: conflicts.length ? null : checkedData(next) }
}
