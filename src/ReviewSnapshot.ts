import { syncFields, syncStorageKeys } from './MarginSync'

// Only the private sync envelope is packed. One pool per atomic write,
// so no reference ever depends on a previous write or on a different device.
type Codec = (value: unknown, json: boolean) => unknown

function mapJournal(input: unknown, convert: Codec) {
  const invalid = () => { throw new Error('同期前の控えを確認できません。') }
  function object(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid()
    return value as Record<string, unknown>
  }
  function mapFields(value: unknown, json: boolean) {
    const data = object(value)
    if (Object.keys(data).length !== syncFields.size) invalid()
    for (const field of Object.keys(data)) {
      if (!syncFields.has(field)) invalid()
      if (json || data[field] !== null) data[field] = convert(data[field], json)
    }
  }
  const state = object(input)
  if (state.base !== null) mapFields(object(state.base).data, true)
  if (state.backup !== null) {
    const backup = object(state.backup)
    mapFields(backup.before, false)
    mapFields(backup.after, false)
    if (backup.cloud !== null) mapFields(object(backup.cloud).data, true)
  }
  return state
}

export function encodeSnapshot(device: string, owner: string, rows: Map<string, string>, journal: string | null) {
  if (!journal || journal.length < 65536) {
    return JSON.stringify({ version: 1, device, owner, rows: [...rows], journal })
  }
  const pool: string[] = []
  const references = new Map<string, { index: number; count: number }>()
  const put: Codec = (value, json) => {
    const text = json ? JSON.stringify(value) : value
    if (typeof text !== 'string') throw new Error('同期前の控えを作成できません。')
    let ref = references.get(text)
    // At most five uses per index (rows, before, after, base and cloud).
    if (!ref || ref.count === 5) {
      ref = { index: pool.push(text) - 1, count: 0 }
      references.set(text, ref)
    }
    ref.count++
    return ref.index
  }
  const packed = mapJournal(JSON.parse(journal), put)
  const entries = [...rows].map(([name, text]) => [name, put(text, false)])
  return JSON.stringify({ version: 2, device, owner, rows: entries, journal: packed, pool })
}

export function decodeSnapshot(saved: string) {
  const value = JSON.parse(saved)
  if (value?.version !== 2) return value
  const { pool, rows } = value
  const invalid = () => { throw new Error('テスト端末の控えを読み込めません。') }
  if (!Array.isArray(pool) || pool.length > 5 * syncFields.size || !Array.isArray(rows) ||
    rows.length > syncStorageKeys.size) invalid()
  // Bound reference expansion even if several fields are identical.
  const uses = new Uint8Array(pool.length)
  const get: Codec = (index, json) => {
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= pool.length) return invalid()
    const text = pool[index]
    if (typeof text !== 'string' || ++uses[index] > 5) return invalid()
    return json ? JSON.parse(text) : text
  }
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 2) invalid()
    row[1] = get(row[1], false)
  }
  const journal = JSON.stringify(mapJournal(value.journal, get))
  if (uses.includes(0)) invalid()
  return { version: 1, device: value.device, owner: value.owner, rows, journal }
}
