import { prepareBackupForRestore, type BackupData } from './BackupValidation'

// Only data, never a storage handle or a Firebase client. The timestamp of an
// export is not a change to the user's records.
type CloudData = Required<Omit<BackupData, 'version' | 'createdAt'>>
const sections = {
  base: ['entry', 'tasks', 'courses', 'timetableSettings', 'loosePlans', 'weeklySchedules', 'fiveMinuteStarts'],
  daily: ['dailyRecords'],
  habits: ['habits', 'habitRecords'],
} as const satisfies Record<string, readonly (keyof CloudData)[]>
const order = ['base', 'daily', 'habits'] as const
type Section = typeof order[number]
export type MarginPart = { section: Section; payload: Uint8Array }
// Leave room for metadata under the emulator's 4 MiB atomic commit limit.
// Three separate sections at this size need at most nine parts in total.
export const PART_BYTES = 600_000
export const MAX_COMMIT_DATA_BYTES = 4_000_000
export const syncSizeError = '同期できるデータ量を超えています。同期せず、端末の内容を残しました。'
const encoder = new TextEncoder()

function invalid(): never {
  throw new Error('同期データの形式・容量・項目の対応を確認できません。')
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function checked(data: unknown): CloudData {
  if (!isObject(data)) invalid()
  // Unlike legacy JSON imports, a cloud snapshot must include all ten keys.
  const fields = Object.values(sections).flat()
  if (Object.keys(data).length !== fields.length || !fields.every(key => Object.hasOwn(data, key))) invalid()
  const known = { version: 1, createdAt: '2000-01-01T00:00:00.000Z', ...data }
  const result = prepareBackupForRestore(known).data
  if (!result || fields.some(key => result[key] === undefined)) invalid()
  return Object.fromEntries(fields.map(key => [key, result[key]])) as CloudData
}

// Check the exact wire size without splitting, decoding and validating the
// entire journal again on every local comparison.
export function measureMarginData(data: unknown, collect?: (section: Section, bytes: Uint8Array) => void) {
  const clean = checked(data)
  let total = 0
  for (const section of order) {
    const values = Object.fromEntries(sections[section].map(key => [key, clean[key]]))
    const bytes = encoder.encode(JSON.stringify(values))
    total += bytes.length
    if (total > MAX_COMMIT_DATA_BYTES) throw new Error(syncSizeError)
    collect?.(section, bytes)
  }
  return { clean, total }
}

export function encodeMarginParts(data: unknown): MarginPart[] {
  const parts: MarginPart[] = []
  measureMarginData(data, (section, bytes) => {
    for (let offset = 0; offset < bytes.length; offset += PART_BYTES) {
      parts.push({ section, payload: bytes.slice(offset, offset + PART_BYTES) })
    }
  })
  return parts
}

export function decodeMarginParts(parts: MarginPart[]): CloudData {
  if (parts.length < 3 || parts.length > 9) invalid()
  const data: Record<string, unknown> = {}
  let index = 0
  let total = 0
  for (const section of order) {
    const decoder = new TextDecoder('utf-8', { fatal: true })
    let json = ''
    while (parts[index]?.section === section) {
      const { payload } = parts[index++]
      if (!(payload instanceof Uint8Array) || !payload.length || payload.length > PART_BYTES) invalid()
      total += payload.length
      if (total > MAX_COMMIT_DATA_BYTES) invalid()
      // A multibyte character can span two parts.
      json += decoder.decode(payload, { stream: true })
    }
    let values: unknown
    try { values = JSON.parse(json + decoder.decode()) } catch { invalid() }
    if (!isObject(values) || Object.keys(values).length !== sections[section].length) invalid()
    for (const key of sections[section]) {
      if (!Object.hasOwn(values, key)) invalid()
      data[key] = values[key]
    }
  }
  if (index !== parts.length) invalid()
  return checked(data)
}
