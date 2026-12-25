// Runs exclusively against the candidate with a synthetic account and isolated demo database.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { initializeApp, deleteApp } from 'firebase/app'
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from 'firebase/auth'
import {
  connectFirestoreEmulator, getFirestore, getDocFromServer, doc, setDoc, serverTimestamp, terminate, setLogLevel,
} from 'firebase/firestore'
import { owner, connectTestStorage, emptyData } from './sync-fixtures.mjs'

const projectId = 'demo-margin-auth'
async function open(id) {
  const app = initializeApp({ projectId, apiKey: projectId, appId: projectId }, id)
  const auth = getAuth(app)
  connectAuthEmulator(auth, 'http://127.0.0.1:9199', { disableWarnings: true })
  if (id !== 'guest') await signInWithEmailAndPassword(auth, id + '@example.test', 'test-only-' + id)
  const db = getFirestore(app)
  after(async () => { await terminate(db); await deleteApp(app) })
  if (id === owner) return connectTestStorage(app, 'delta')
  connectFirestoreEmulator(db, '127.0.0.1', 8189)
  return { db }
}
test('本番候補の権限で本人のみを許可し、旧全件領域を閉じ、ダッシュボードを保持', async () => {
  setLogLevel('silent')
  const { db, remote } = await open(owner)
  const dashboard = 'dashboards/' + owner
  const delta = 'marginDelta/' + owner
  const deny = p => assert.rejects(p, { code: 'permission-denied' })
  const first = await getDocFromServer(doc(db, dashboard))
  await setDoc(doc(db, dashboard), {
    version: 1, revision: (first.data()?.revision ?? 0) + 1, payload: 'fixture', updatedAt: serverTimestamp(),
  })
  const previous = (await getDocFromServer(doc(db, dashboard))).data()
  await remote.commit(await remote.read(), { ...emptyData(), entry: '仮の入口' }, () => {}, 'restore')
  await remote.commit(await remote.read(), { ...emptyData(), entry: '仮の変更' }, () => {})
  assert.equal((await remote.read()).data.entry, '仮の変更')
  assert.deepEqual((await getDocFromServer(doc(db, dashboard))).data(), previous)
  await deny(getDocFromServer(doc(db, 'margin', owner)))
  await deny(getDocFromServer(doc(db, 'marginDelta', 'margin-test-other')))
  for (const id of ['guest', 'margin-test-other']) {
    const outsider = await open(id)
    for (const path of [dashboard, delta, delta + '/parts/0', delta + '/changes/current']) {
      const target = doc(outsider.db, path)
      await deny(getDocFromServer(target))
      await deny(setDoc(target, (await getDocFromServer(doc(db, path))).data()))
    }
  }
})
