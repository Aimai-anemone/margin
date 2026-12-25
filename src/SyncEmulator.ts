// Imported only by the isolated review page and the Node emulator test.
import type { FirebaseApp } from 'firebase/app'
import { getAuth } from 'firebase/auth'
import {
  Bytes, connectFirestoreEmulator, doc, getDocFromServer, getFirestore, runTransaction,
  serverTimestamp, setLogLevel, Timestamp, type DocumentSnapshot,
} from 'firebase/firestore'
import { decodeMarginParts, encodeMarginParts, type MarginPart } from './MarginCloudData'
import { stale, type SyncRemote } from './MarginSync'
import { deltaRemote } from './DeltaEmulator'

// Logical document operations and binary content only. No account or payload logging.
export type SyncTraffic = { reads: number; writes: number; deletes: number; download: number; upload: number }

const owner = 'margin-test-owner'
const project = 'demo-margin-auth'
const connected = new WeakSet<FirebaseApp>()

function meta(snapshot: DocumentSnapshot) {
  const value = snapshot.data()
  if (!value) return null
  if (value.version !== 1 || !Number.isSafeInteger(value.revision) || value.revision < 1 ||
    !(value.updatedAt instanceof Timestamp) || !Array.isArray(value.parts) ||
    value.parts.length < 3 || value.parts.length > 9) throw new Error(stale)
  return { revision: Number(value.revision), parts: value.parts as MarginPart['section'][] }
}

export function connectTestStorage(app: FirebaseApp, mode: 'full' | 'delta' = 'full') {
  if (app.options.projectId !== project || app.options.apiKey !== project || app.options.appId !== project) {
    throw new Error('テスト用の接続先を確認してください。')
  }
  const auth = getAuth(app)
  const user = auth.currentUser
  function checkOwner() {
    if (auth.emulatorConfig?.host !== '127.0.0.1' || auth.emulatorConfig.port !== 9199 ||
      user?.uid !== owner || auth.currentUser !== user) throw new Error('テスト用の本人確認が必要です。')
  }
  checkOwner()
  setLogLevel('silent')
  const db = getFirestore(app)
  if (!connected.has(app)) {
    connectFirestoreEmulator(db, '127.0.0.1', 8189)
    connected.add(app)
  }
  const traffic: SyncTraffic = { reads: 0, writes: 0, deletes: 0, download: 0, upload: 0 }
  if (mode === 'delta') return { db, remote: deltaRemote(db, owner, checkOwner, traffic), traffic }
  const root = doc(db, 'margin', owner)
  const slot = (i: number) => doc(root, 'parts', String(i))
  const remote: SyncRemote = {
    async read() {
      checkOwner()
      const head = meta(await getDocFromServer(root))
      traffic.reads++
      checkOwner()
      if (!head) return null
      const parts = await Promise.all(head.parts.map(async (section, i) => {
        const row = (await getDocFromServer(slot(i))).data()
        if (row?.revision !== head.revision || row.section !== section || !(row.payload instanceof Bytes)) {
          throw new Error(stale)
        }
        return { section, payload: row.payload.toUint8Array() }
      }))
      if (meta(await getDocFromServer(root))?.revision !== head.revision) throw new Error(stale)
      traffic.reads += parts.length + 1
      traffic.download += parts.reduce((sum, p) => sum + p.payload.length, 0)
      checkOwner()
      return { revision: head.revision, data: decodeMarginParts(parts) }
    },
    async commit(expected, next, checkLocal) {
      checkOwner()
      const parts = encodeMarginParts(next)
      const removed = await runTransaction(db, async tx => {
        const current = meta(await tx.get(root))
        traffic.reads++
        if (current?.revision !== expected?.revision) throw new Error(stale)
        checkOwner()
        checkLocal()
        const revision = (current?.revision ?? 0) + 1
        tx.set(root, { version: 1, revision, updatedAt: serverTimestamp(), parts: parts.map(p => p.section) })
        parts.forEach(({ section, payload }, i) => tx.set(slot(i), {
          revision, section, payload: Bytes.fromUint8Array(payload),
        }))
        for (let i = parts.length; i < (current?.parts.length ?? 0); i++) tx.delete(slot(i))
        return Math.max(0, (current?.parts.length ?? 0) - parts.length)
      })
      traffic.deletes += removed
      traffic.writes += 1 + parts.length
      traffic.upload += parts.reduce((sum, p) => sum + p.payload.length, 0)
      checkOwner()
    },
  }
  return { db, remote, traffic }
}
