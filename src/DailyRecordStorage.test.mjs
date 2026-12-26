// Run with Node 24: node --test src/DailyRecordStorage.test.mjs
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// Resolve the extensionless imports that Vite resolves in the app.
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('./') && !/\.[a-z]+$/i.test(specifier) && context.parentURL?.endsWith('.ts')) {
      return nextResolve(`${specifier}.ts`, context)
    }
    return nextResolve(specifier, context)
  },
})
const {
  DAILY_RECORDS_STORAGE_KEY, DailyRecordExistsError, loadDailyRecords, saveDailyRecord, writeDailyRecords,
} = await import('./DailyRecordStorage.ts')
const { getLocalDate } = await import('./LoosePlanStorage.ts')
const { summarizeDailyRecords } = await import('./DailyRecordSummary.ts')
const { prepareBackupForRestore } = await import('./BackupValidation.ts')
const { selectMemory } = await import('./TodayAtmosphere.ts')
hooks.deregister()

const recordInput = (date, insight = '日次記録の試験') => ({
  date, insight, screenTimeMinutes: 60, unintendedMinutes: 15, loosePlans: [],
})

const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')

function useStorage(initial = []) {
  const values = new Map(initial)
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
    },
  })
  return values
}

test.afterEach(() => {
  if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage)
  else delete globalThis.localStorage
})

test('過去日に追加と更新ができ、今日・他の日・予定の元データを保持する', () => {
  const otherStorage = [['margin-loose-plans', '[]'], ['margin-tasks', '[]'], ['margin-timetable-settings', '{}']]
  const storage = useStorage(otherStorage)
  const [today] = saveDailyRecord(recordInput(getLocalDate()), 'create')
  const [, other] = saveDailyRecord(recordInput('2024-02-29'), 'create')
  const date = '2023-12-31'
  const [, , added] = saveDailyRecord(recordInput(date), 'create')
  const [, , updated] = saveDailyRecord(recordInput(date, '更新後の日次記録'), 'update')
  assert.equal(updated.createdAt, added.createdAt)
  assert.deepEqual(loadDailyRecords().records, [today, other, updated])
  assert.equal(storage.size, otherStorage.length + 1)
  for (const [key, value] of otherStorage) assert.equal(storage.get(key), value)

  // Simulate opening the app with only the previously saved serialized values.
  useStorage(storage)
  assert.deepEqual(loadDailyRecords().records, [today, other, updated])
})

test('未来日、不正日付、重複追加、存在しない日の更新を拒否する', () => {
  const storage = useStorage()
  const [today] = saveDailyRecord(recordInput(getLocalDate()), 'create')
  // Previously restored backups may contain future dates. Keep their data intact.
  const futureRecord = { ...today, date: getLocalDate(1) }
  writeDailyRecords([today, futureRecord])
  const before = storage.get(DAILY_RECORDS_STORAGE_KEY)
  for (const [date, operation] of [[futureRecord.date, 'create'], [futureRecord.date, 'update'], ['2023-02-29', 'create'], ['2023-12-31', 'update']]) {
    assert.throws(() => saveDailyRecord(recordInput(date), operation))
  }
  assert.throws(() => saveDailyRecord(recordInput(today.date), 'create'), DailyRecordExistsError)
  assert.equal(storage.get(DAILY_RECORDS_STORAGE_KEY), before)
})

test('保存された過去日は既存の集計・記憶の再生・version 1バックアップで扱える', () => {
  useStorage()
  const date = getLocalDate(-8)
  const [added] = saveDailyRecord(recordInput(date), 'create')
  const records = saveDailyRecord({ ...recordInput(date, '更新した記憶'), screenTimeMinutes: 90 }, 'update')
  const all = summarizeDailyRecords(records, 'all', getLocalDate())
  assert.equal(all.recordCount, 1)
  assert.equal(all.screenTimeTotalMinutes, 90)
  assert.equal(selectMemory(records, getLocalDate()).record.insight, '更新した記憶')
  const backup = { version: 1, createdAt: added.createdAt, entry: '', tasks: [], courses: [], dailyRecords: records }
  const prepared = prepareBackupForRestore(JSON.parse(JSON.stringify(backup)))
  assert.equal(prepared.error, undefined)
  assert.deepEqual(prepared.data.dailyRecords, records)
})
