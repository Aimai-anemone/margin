// Local integration test. Never read .env, a backup file or browser storage.
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { after, test } from 'node:test'
import { initializeApp, deleteApp } from 'firebase/app'
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from 'firebase/auth'
import {
  Bytes, collection, connectFirestoreEmulator, deleteDoc, doc, getDocFromServer, getDocsFromServer,
  getFirestore, onSnapshot, runTransaction, serverTimestamp, setDoc, setLogLevel, terminate, writeBatch,
} from 'firebase/firestore'

const hooks = registerHooks({
  resolve(path, context, next) {
    if (path.startsWith('./') && !path.endsWith('.ts') && context.parentURL?.endsWith('.ts')) {
      return next(path + '.ts', context)
    }
    return next(path, context)
  },
})
const { encodeMarginParts, decodeMarginParts, PART_BYTES } = await import('../src/MarginCloudData.ts')
const { createDefaultTimetableSettings } = await import('../src/TimetableStorage.ts')
hooks.deregister()

const projectId = 'demo-margin-auth'
const owner = 'margin-test-owner'
const other = 'margin-test-other'
const root = 'margin/' + owner
const delta = 'marginDelta/' + owner
const dashboard = 'dashboards/' + owner
const slot = index => root + '/parts/' + index
setLogLevel('silent') // Expected permission denials must not log payloads.
async function device(name, id) {
  const app = initializeApp({ projectId, apiKey: projectId, appId: projectId }, name)
  const auth = getAuth(app)
  connectAuthEmulator(auth, 'http://127.0.0.1:9199', { disableWarnings: true })
  const db = getFirestore(app)
  connectFirestoreEmulator(db, '127.0.0.1', 8189)
  after(async () => { await terminate(db); await deleteApp(app) })
  if (id) {
    const { user } = await signInWithEmailAndPassword(auth, id + '@example.test', 'test-only-' + id)
    assert.equal(user.uid, id)
  }
  return db
}

const now = '2026-01-01T00:00:00.000Z'
const data = {
  entry: 'テスト', timetableSettings: createDefaultTimetableSettings(),
  tasks: [{ id: 't', title: '課題', deadline: '2026-01-01T15:00', format: '', firstStep: '', completed: false }],
  courses: [{ id: 'c', name: '講義', weekday: '月曜日', period: '1限', academicYear: 2026, term: 1,
    defaultFormat: '', defaultFirstStep: '', classroom: '', teacher: '' }],
  loosePlans: [{ id: 'p', title: '散歩', date: '2026-01-01', dayPeriod: 'morning', memo: '', completed: true }],
  weeklySchedules: [{ id: 'w', title: '運動', weekday: '火曜日', startTime: '09:00', endTime: '10:00' }],
  fiveMinuteStarts: [{ date: '2026-01-01', count: 1 }],
  dailyRecords: [{ date: '2026-01-01', screenTimeMinutes: 90, unintendedMinutes: 10,
    insight: '架空の日記', loosePlans: [], createdAt: now, updatedAt: now }],
  habits: [{ id: 'h', name: '本', steps: { 1: '開く', 2: '読む', 3: '読み切る' }, frequency: 'daily',
    weekdays: [], trigger: '', status: 'active', createdAt: now, updatedAt: now }],
  habitRecords: [{ id: 'r', habitId: 'h', date: '2026-01-01', habitName: '本', result: 2,
    selectedContent: '読む', createdAt: now, updatedAt: now }],
}
const small = encodeMarginParts(data)
const large = {
  ...data,
  dailyRecords: Array.from({ length: 132 }, (_, index) => ({
    ...data.dailyRecords[0], date: new Date(Date.UTC(2024, 0, index + 1)).toISOString().slice(0, 10),
    insight: '風'.repeat(10000),
  })),
}
const big = encodeMarginParts(large)
const denied = promise => assert.rejects(promise, { code: 'permission-denied' })
const read = async (db, path) => (await getDocFromServer(doc(db, path))).data()
const head = (revision, parts = small) => ({
  version: 1, revision, updatedAt: serverTimestamp(), parts: parts.map(part => part.section),
})
const part = (revision, index, parts = small) => ({
  revision, section: parts[index].section, payload: Bytes.fromUint8Array(parts[index].payload),
})
const dashboardCopy = revision => ({
  revision, updatedAt: serverTimestamp(), version: 1,
  payload: JSON.stringify({ apps: { margin: '', map: '' }, priority: null, resume: null,
    shortcuts: [], later: [], pomodoroSettings: null }),
})

function batchFor(db, revision, parts, previousSize, skip = -1, path = root) {
  const batch = writeBatch(db)
  batch.set(doc(db, path), head(revision, parts))
  parts.forEach((_, index) => {
    if (index !== skip) batch.set(doc(db, path, 'parts', String(index)), part(revision, index, parts))
  })
  for (let i = parts.length; i < previousSize; i++) batch.delete(doc(db, path, 'parts', String(i)))
  return batch
}

async function receive(db) {
  const meta = await read(db, root)
  const parts = await Promise.all(meta.parts.map(async (section, i) => {
    const saved = await read(db, slot(i))
    assert.equal(saved.revision, meta.revision)
    assert.equal(saved.section, section)
    return { section, payload: saved.payload.toUint8Array() }
  }))
  return decodeMarginParts(parts)
}

test('全10項目の復元検証、UTF-8分割、容量、欠落と重複の拒否', () => {
  assert.deepEqual(decodeMarginParts(small), data)
  assert.equal(big.length, 9)
  assert.deepEqual(decodeMarginParts(big), large)
  assert.throws(() => encodeMarginParts({ ...data, dailyRecords: [...large.dailyRecords,
    ...large.dailyRecords.slice(0, 20).map(record => ({ ...record, date: record.date.replace('2024', '2025') }))] }))
  assert.throws(() => encodeMarginParts({ ...data, habits: [] }))
  assert.throws(() => encodeMarginParts({ ...data, habits: undefined }))
  assert.throws(() => encodeMarginParts({ ...data, dailyRecords: [...data.dailyRecords, ...data.dailyRecords] }))
  assert.throws(() => encodeMarginParts({ ...data, activeTimer: {} }))
  assert.throws(() => decodeMarginParts(big.slice(1)))
  assert.throws(() => decodeMarginParts([...small].reverse()))
  assert.throws(() => decodeMarginParts([{ section: 'base', payload: Uint8Array.of(255) }, ...small.slice(1)]))
  assert.throws(() => decodeMarginParts([
    ...small.slice(0, 2), { section: 'habits', payload: new TextEncoder().encode(
      JSON.stringify({ habits: [], habitRecords: data.habitRecords })) },
  ]))
})

test('本人専用の権限・分割保存・ダッシュボードとの共存', { timeout: 60000 }, async t => {
  const first = await device('first', owner)
  const second = await device('second', owner)
  const stranger = await device('other', other)
  const guest = await device('guest')
  const dashRef = doc(first, dashboard)
  const dashRevision = ((await read(first, dashboard))?.revision ?? 0) + 1
  const previous = await read(first, root)
  const revision = (previous?.revision ?? 0) + 1
  await t.test('ダッシュボードの本人保存とリアルタイム受信', async () => {
    const received = new Promise((resolve, reject) => {
      const stop = onSnapshot(doc(second, dashboard), snapshot => {
        if (snapshot.data()?.revision === dashRevision) { stop(); resolve() }
      }, reject)
    })
    await runTransaction(first, async tx => {
      const current = await tx.get(dashRef)
      assert.equal(current.data()?.revision ?? 0, dashRevision - 1)
      tx.set(dashRef, dashboardCopy(dashRevision))
    })
    await received
  })
  await t.test('初回・通常更新を一括で確定し、別端末で復元', async () => {
    await batchFor(first, revision, small, previous?.parts.length ?? 0).commit()
    assert.deepEqual(await receive(second), data)
  })
  for (const [label, db] of [['未ログイン', guest], ['別アカウント', stranger]]) {
    await t.test(label + 'の読み書き拒否（両アプリ）', async () => {
      for (const path of [root, slot(0), dashboard, delta, delta + '/parts/0', delta + '/changes/current']) {
        await denied(read(db, path))
        await denied(deleteDoc(doc(db, path)))
      }
      await denied(setDoc(doc(db, dashboard), dashboardCopy(dashRevision + 1)))
      await denied(batchFor(db, revision + 1, small, 3).commit())
    })
  }
  await t.test('別UID・一覧取得・未知の場所・直接削除を拒否', async () => {
    for (const db of [first, stranger]) {
      await denied(read(db, 'margin/' + other))
      await denied(read(db, 'marginDelta/' + other))
      await denied(setDoc(doc(db, 'dashboards', other), dashboardCopy(1)))
      await denied(batchFor(db, 1, small, 0, -1, 'margin/' + other).commit())
    }
    for (const path of ['dashboards', 'margin', root + '/parts', 'marginDelta', delta + '/parts', delta + '/changes']) {
      await denied(getDocsFromServer(collection(first, path)))
    }
    for (const path of [root + '/unknown/0', slot(9), slot('00'), dashboard + '/parts/0']) {
      await denied(read(first, path))
      await denied(setDoc(doc(first, path), part(1, 0)))
    }
    for (const path of [root, dashboard, slot(0)]) await denied(deleteDoc(doc(first, path)))
  })
  await t.test('古い版・飛び番・余計な項目・不正時刻・部分更新の拒否', async () => {
    await denied(setDoc(dashRef, dashboardCopy(dashRevision)))
    await denied(setDoc(dashRef, { ...dashboardCopy(dashRevision + 1), extra: true }))
    await denied(batchFor(first, revision, small, 3).commit())
    await denied(batchFor(first, revision + 2, small, 3).commit())
    await denied(batchFor(first, revision + 1, small, 3, 1).commit())
    await denied(setDoc(doc(first, slot(0)), part(revision, 0)))
    for (const invalid of [{ version: 2 }, { updatedAt: new Date(0) }, { extra: true },
      { parts: ['base', 'daily', 'daily'] }]) {
      const batch = writeBatch(first)
      batch.set(doc(first, root), { ...head(revision + 1), ...invalid })
      small.forEach((_, i) => batch.set(doc(first, slot(i)), part(revision + 1, i)))
      await denied(batch.commit())
    }
    for (const invalid of [{ section: 'daily' }, { extra: true }, { payload: 'invalid' },
      { payload: Bytes.fromUint8Array(new Uint8Array(PART_BYTES + 1)) }]) {
      const batch = batchFor(first, revision + 1, small, 3, 0)
      batch.set(doc(first, slot(0)), { ...part(revision + 1, 0), ...invalid })
      await denied(batch.commit())
    }
    assert.equal((await read(second, root)).revision, revision)
    assert.deepEqual(await receive(second), data)
  })
  await t.test('約4MBの9分割保存、縮小時の余剰データ除去、両アプリの独立性', async () => {
    // A client bypassing the encoder cannot exceed the combined size either.
    const oversized = [{ section: 'base', payload: new Uint8Array(50000) }, ...big.slice(1)]
    await denied(batchFor(second, revision + 1, oversized, 3).commit())
    assert.deepEqual(await receive(first), data)
    await batchFor(second, revision + 1, big, 3).commit()
    assert.deepEqual(await receive(first), large)
    await denied(batchFor(first, revision + 2, small, 3).commit())
    await batchFor(first, revision + 2, small, big.length).commit()
    assert.equal(await read(second, slot(3)), undefined)
    assert.equal((await read(second, dashboard)).revision, dashRevision)
    await setDoc(dashRef, dashboardCopy(dashRevision + 1))
    assert.deepEqual(await receive(second), data)
  })
  await t.test('同じ版からの同時保存は片方のみ確定し、内容が混ざらない', async () => {
    const copies = [data, { ...data, entry: '別の端末', dailyRecords: [] }]
    const results = await Promise.allSettled([first, second].map((db, i) =>
      batchFor(db, revision + 3, encodeMarginParts(copies[i]), 3).commit()))
    const winner = results.findIndex(result => result.status === 'fulfilled')
    assert.notEqual(winner, -1)
    assert.equal(results[1 - winner].reason?.code, 'permission-denied')
    assert.deepEqual(await receive(first), copies[winner])
  })
})
