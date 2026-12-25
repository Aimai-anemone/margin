import { checkedData, same, type MarginData, type SyncCopy } from './MarginSyncPlan'

type Field = keyof MarginData
type Changes = Partial<Record<Field, unknown>>
export type Delta = { revision: number; before: string; after: string; changes: Changes }
export const maxDeltaBytes = 64_000
const encoder = new TextEncoder()
const fields = [
  'entry', 'tasks', 'courses', 'timetableSettings', 'loosePlans', 'weeklySchedules',
  'fiveMinuteStarts', 'dailyRecords', 'habits', 'habitRecords',
] as const satisfies readonly Field[]

export const deltaError = '差分の内容を確認できません。端末のデータを残して停止しました。'
function invalid(): never { throw new Error(deltaError) }

export async function digest(bytes: Uint8Array<ArrayBuffer>) {
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function dataDigest(data: MarginData) {
  return digest(encoder.encode(JSON.stringify(data)))
}

function identity(field: Field, row: unknown) {
  if (!row || typeof row !== 'object') return invalid()
  if (field === 'habitRecords') {
    if (!('habitId' in row && 'date' in row) || typeof row.habitId !== 'string' || typeof row.date !== 'string') invalid()
    return JSON.stringify([row.habitId, row.date])
  }
  if (field === 'dailyRecords' || field === 'fiveMinuteStarts') {
    if (!('date' in row) || typeof row.date !== 'string') invalid()
    return row.date
  }
  if (!('id' in row) || typeof row.id !== 'string') invalid()
  return row.id
}

// Deletion and reordering start a new snapshot. A delta can only replace
// existing rows in place or append new rows, with no positional ambiguity.
function changes(before: MarginData, after: MarginData) {
  const patch: Changes = {}
  for (const field of fields) {
    if (same(before[field], after[field])) continue
    if (field === 'entry' || field === 'timetableSettings') {
      if (field === 'entry' && !after.entry) return null
      patch[field] = after[field]
      continue
    }
    const left = before[field]
    const right = after[field]
    if (right.length < left.length) return null
    const rows: unknown[] = []
    for (const [i, row] of right.entries()) {
      if (i < left.length && identity(field, left[i]) !== identity(field, row)) return null
      if (!same(left[i], row)) rows.push(row)
    }
    patch[field] = rows
  }
  return patch
}

export function appendDelta(log: Delta[], previous: SyncCopy, next: MarginData, before: string, after: string) {
  if (log.length >= 15 || before === after) return null
  const patch = changes(previous.data, next)
  if (!patch) return null
  const entries = [...log, { revision: previous.revision + 1, before, after, changes: patch }]
  const bytes = encoder.encode(JSON.stringify(entries))
  return bytes.length <= maxDeltaBytes ? { entries, bytes } : null
}

export async function decodeLog(bytes: Uint8Array<ArrayBuffer>, hash: string, base: number, revision: number, last: string) {
  if (bytes.length > maxDeltaBytes || await digest(bytes) !== hash) invalid()
  let entries: unknown
  try { entries = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) } catch { invalid() }
  if (!Array.isArray(entries) || !entries.length || entries.length > 15 || entries.length !== revision - base) invalid()
  for (const [i, entry] of entries.entries()) {
    if (entry?.revision !== base + i + 1 || !entry.changes || typeof entry.changes !== 'object' ||
      Object.keys(entry).length !== 4 || typeof entry.before !== 'string' || typeof entry.after !== 'string' ||
      !/^[0-9a-f]{64}$/.test(entry.before) || !/^[0-9a-f]{64}$/.test(entry.after) ||
      (i && entry.before !== entries[i - 1].after) || entry.before === entry.after) invalid()
  }
  if (entries.at(-1).after !== last) invalid()
  return entries as Delta[]
}

export async function replay(start: SyncCopy, log: Delta[], last: string) {
  let { data, revision } = start
  let hash = await dataDigest(data)
  for (const entry of log) {
    if (entry.revision <= revision) continue
    if (entry.revision !== ++revision || entry.before !== hash) invalid()
    const candidate: Record<Field, unknown> = { ...data }
    for (const field of fields) {
      if (!Object.hasOwn(entry.changes, field)) continue
      const value = entry.changes[field]
      if (field === 'entry' || field === 'timetableSettings') {
        candidate[field] = value
        continue
      }
      if (!Array.isArray(value)) invalid()
      const rows = new Map<string, unknown>()
      for (const row of data[field]) rows.set(identity(field, row), row)
      for (const row of value) rows.set(identity(field, row), row)
      candidate[field] = [...rows.values()]
    }
    const next = checkedData(candidate)
    if (!same(changes(data, next), entry.changes)) invalid()
    hash = await dataDigest(next)
    if (hash !== entry.after) invalid()
    data = next
  }
  if (hash !== last) invalid()
  return { revision, data }
}
