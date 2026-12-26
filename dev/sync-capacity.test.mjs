import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import {
  confirmed, createMarginSync, dailyFixture, emptyData, encodeMarginParts, isValidBackupData,
  MAX_BACKUP_FILE_SIZE, memory, openReviewDevice, owner, prepareBackupForRestore, restoreBackupValues, task,
} from './sync-fixtures.mjs'

const daily = 'margin-daily-records'
const entry = 'margin-entry'
const first = { revision: 1, data: { ...emptyData(), dailyRecords: dailyFixture() } }
const remote = { read: async () => first, commit: () => assert.fail('受信時の送信') }
function restart(store, link = remote) {
  const d = openReviewDevice(store, 'empty', { length: 0 })
  return { ...d, sync: createMarginSync(d.local, d.journal, owner, link) }
}
function limit(store, units) {
  const save = store.setItem
  store.setItem = (key, value) => {
    if (value.length > units) throw new DOMException('テスト容量', 'QuotaExceededError')
    save(key, value)
  }
  return () => { store.setItem = save }
}

test('約4MBを受信し、再起動・差分受信・端末復旧後の原文を全件比較', async t => {
  const store = memory()
  const pieces = encodeMarginParts(first.data)
  assert.equal(pieces.length, 9)
  limit(store, 3_000_000)
  await (await restart(store).sync.preview()).apply(confirmed)
  const [saved] = store.values.values()
  t.diagnostic('送受信バイト数 ' + pieces.reduce((n, p) => n + p.payload.length, 0) +
    ' / 受信後の端末保存文字列長 ' + saved.length)
  assert.ok(saved.length < 1_400_000)
  const original = JSON.stringify(first.data.dailyRecords)
  assert.ok(restart(store).local.getItem(daily) === original)
  const second = structuredClone(first)
  second.revision++
  second.data.dailyRecords[0].insight = '変更後'
  const next = { ...remote, read: async () => second }
  await (await restart(store, next).sync.preview()).apply()
  assert.equal(restart(store).sync.currentData().dailyRecords[0].insight, '変更後')
  restart(store).sync.restoreLocal()
  assert.ok(restart(store).local.getItem(daily) === original)
  assert.equal(restart(store).interrupted(), false)
})

test('退避容量不足なら送信せず、直前の控え・未同期の変更を両方保持', async () => {
  const store = memory()
  await (await restart(store).sync.preview()).apply(confirmed)
  const original = restart(store).local.getItem(daily)
  const changed = JSON.parse(original)
  changed[0].insight = '端末の変更'
  restart(store).local.setItem(daily, JSON.stringify(changed))
  const [saved] = store.values.values()
  const modified = structuredClone(first)
  modified.revision++
  modified.data.dailyRecords[1].insight = '端末外の変更'
  let sends = 0
  const sync = restart(store, { read: async () => modified, commit: () => { sends++ } }).sync
  const release = limit(store, saved.length)
  await assert.rejects((await sync.preview()).apply(), { name: 'QuotaExceededError' })
  assert.equal(sends, 0)
  assert.ok([...store.values.values()][0] === saved)
  assert.ok(restart(store).sync.status().pending)
  assert.deepEqual(restart(store).sync.previousCopies().local.dailyRecords, [])
  release()
  assert.equal(restart(store).sync.currentData().dailyRecords[0].insight, '端末の変更')
})

test('大容量受信の最終確定で容量不足になっても、再起動後に空端末へ復旧', async () => {
  const store = memory()
  const save = store.setItem
  store.setItem = (key, text) => {
    const v = JSON.parse(text)
    if (v.version === 2 && v.journal.base && !v.journal.applying) {
      throw new DOMException('テスト容量', 'QuotaExceededError')
    }
    save(key, text)
  }
  await assert.rejects((await restart(store).sync.preview()).apply(confirmed), { name: 'QuotaExceededError' })
  assert.ok(restart(store).interrupted())
  await assert.rejects(restart(store).sync.preview(), /復旧/)
  restart(store).sync.restoreLocal()
  assert.equal(restart(store).local.length, 0)
  assert.equal(restart(store).interrupted(), false)
})

test('大容量の控えの参照欠落・不正な参照は初期化せず拒否', async () => {
  const store = memory()
  await (await restart(store).sync.preview()).apply(confirmed)
  const [key, saved] = [...store.values][0]
  for (const change of [
    v => v.pool.pop(),
    v => { v.rows[0][1] = -1 },
    v => { v.journal.backup.after.dailyRecords = 999 },
    v => { delete v.journal.base.data.dailyRecords },
  ]) {
    const value = JSON.parse(saved)
    change(value)
    const bad = JSON.stringify(value)
    store.setItem(key, bad)
    assert.throws(() => restart(store).interrupted())
    assert.ok(store.getItem(key) === bad)
  }
})

test('同期上限の超過・合算による超過は端末と保存先を変更せず停止', async () => {
  const store = memory()
  let sends = 0
  const link = { ...remote, commit: () => { sends++ } }
  const records = dailyFixture(133)
  for (const rows of [records, records.slice(-1)]) {
    const d = restart(store, link)
    d.local.setItem(daily, JSON.stringify(rows))
    const [saved] = store.values.values()
    await assert.rejects(d.sync.preview(), /データ量/)
    assert.ok([...store.values.values()][0] === saved)
    assert.equal(sends, 0)
  }
})

test('大容量のversion 1 JSONを検証して復元し、途中で容量を超えた場合は巻き戻す', async t => {
  const data = { version: 1, createdAt: '2026-01-01T00:00:00.000Z', ...first.data, entry: '新しい入口' }
  assert.ok(isValidBackupData(data))
  const file = new Blob([JSON.stringify(data, null, 2)])
  t.diagnostic('JSONバイト数 ' + file.size)
  assert.ok(file.size < MAX_BACKUP_FILE_SIZE)
  const result = prepareBackupForRestore(JSON.parse(await file.text()))
  assert.ok(result.data)
  const values = [{ key: entry, value: result.data.entry }, { key: daily, value: JSON.stringify(result.data.dailyRecords) }]
  const store = memory()
  const d = restart(store)
  d.local.setItem(entry, '元の入口')
  const release = limit(store, 1_000_000)
  assert.deepEqual(restoreBackupValues(values, d.local), { status: 'rolled-back', quotaExceeded: true })
  assert.equal(restart(store).local.getItem(entry), '元の入口')
  assert.equal(restart(store).local.getItem(daily), null)
  release()
  assert.equal(restoreBackupValues(values, d.local).status, 'success')
  assert.ok(restart(store).local.getItem(daily) === JSON.stringify(data.dailyRecords))
})

test('課題5,000件と日次記録3,000件を同時に受信し、再起動後にも復旧できる', async () => {
  const store = memory()
  const data = {
    ...emptyData(),
    tasks: Array.from({ length: 5000 }, (_, i) => task(String(i))),
    dailyRecords: Array.from({ length: 3000 }, (_, i) => ({
      ...first.data.dailyRecords[0], date: new Date(Date.UTC(2010, 0, i + 1)).toISOString().slice(0, 10),
      insight: '日記' + i,
    })),
  }
  const link = { ...remote, read: async () => ({ revision: 1, data }) }
  await (await restart(store, link).sync.preview()).apply(confirmed)
  const received = restart(store).sync.currentData()
  assert.ok(isDeepStrictEqual(received, data))
  restart(store).sync.restoreLocal()
  assert.equal(restart(store).local.length, 0)
})

test('第2-Eの大きな端末データを起動だけでは書き換えず、保存後にも控えを復旧できる', async () => {
  const store = memory()
  const d = restart(store)
  const [key, old] = [...store.values][0]
  const source = memory()
  const journal = memory()
  await (await createMarginSync(source, journal, owner, remote).preview()).apply(confirmed)
  const legacy = JSON.stringify({ ...JSON.parse(old), rows: [...source.values], journal: [...journal.values.values()][0] })
  store.setItem(key, legacy)
  assert.throws(() => d.local.setItem(entry, '以前のタブ'))
  const next = restart(store)
  assert.ok(next.sync.status().canRestoreLocal)
  assert.ok(store.getItem(key) === legacy)
  next.local.setItem(daily, next.local.getItem(daily))
  assert.ok(store.getItem(key).length < legacy.length / 2)
  restart(store).sync.restoreLocal()
  assert.equal(restart(store).local.length, 0)
})
