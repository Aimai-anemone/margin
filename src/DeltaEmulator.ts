import {
  Bytes, doc, getDocFromServer, onSnapshot, runTransaction, serverTimestamp, Timestamp,
  type DocumentSnapshot, type Firestore,
} from 'firebase/firestore'
import { decodeMarginParts, encodeMarginParts, type MarginPart } from './MarginCloudData'
import { appendDelta, dataDigest, decodeLog, digest, replay, type Delta } from './MarginDelta'
import { stale, type SyncRemote } from './MarginSync'
import { checkedData, same } from './MarginSyncPlan'
import type { SyncTraffic } from './SyncEmulator'

type Head = {
  revision: number
  base: number
  parts: MarginPart['section'][]
  hash: string
  logHash: string
}

function head(snapshot: DocumentSnapshot): Head | null {
  const d = snapshot.data()
  if (!d) return null
  if (d.version !== 2 || !(d.updatedAt instanceof Timestamp) ||
    !Number.isSafeInteger(d.revision) || !Number.isSafeInteger(d.base) || d.base < 1 ||
    d.base > d.revision || d.revision - d.base > 15 ||
    !Array.isArray(d.parts) || d.parts.length < 3 || d.parts.length > 9 ||
    !d.parts.every(p => ['base', 'daily', 'habits'].includes(p)) ||
    !/^base(,base)*,daily(,daily)*,habits(,habits)*$/.test(d.parts.join(',')) ||
    typeof d.hash !== 'string' || !/^[0-9a-f]{64}$/.test(d.hash) ||
    typeof d.logHash !== 'string' || (d.base === d.revision ? d.logHash !== '' : !/^[0-9a-f]{64}$/.test(d.logHash))) {
    throw new Error(stale)
  }
  return { revision: d.revision, base: d.base, parts: d.parts, hash: d.hash, logHash: d.logHash }
}

// Both connectors verify their environment and current owner before use.
export function deltaRemote(db: Firestore, owner: string, checkOwner: () => void, traffic: SyncTraffic): SyncRemote {
  const root = doc(db, 'marginDelta', owner)
  const part = (i: number) => doc(root, 'parts', String(i))
  const changes = doc(root, 'changes', 'current')
  let cached: { head: Head; log: Delta[] } | undefined

  async function readHead() {
    checkOwner()
    const snapshot = await getDocFromServer(root)
    traffic.reads++
    checkOwner()
    return head(snapshot)
  }

  async function readLog(h: Head) {
    if (!h.logHash) return []
    if (cached && same(cached.head, h)) return cached.log
    const row = (await getDocFromServer(changes)).data()
    traffic.reads++
    checkOwner()
    if (row?.revision !== h.revision || row.hash !== h.logHash || !(row.payload instanceof Bytes)) throw new Error(stale)
    const bytes = row.payload.toUint8Array()
    traffic.download += bytes.length
    return decodeLog(bytes.slice(), h.logHash, h.base, h.revision, h.hash)
  }

  return {
    // Only the revision is a hint. All content still passes through read()
    // and the transaction's independent version and owner checks.
    watch(hint, error) {
      checkOwner()
      return onSnapshot(root, { includeMetadataChanges: true }, snapshot => {
        if (snapshot.metadata.hasPendingWrites || snapshot.metadata.fromCache) return
        try {
          checkOwner()
          traffic.reads++
          hint(head(snapshot)?.revision ?? null)
        } catch { error() }
      }, error)
    },
    async read(known) {
      const h = await readHead()
      if (!h) {
        cached = undefined
        return null
      }
      if (known && known.revision > h.revision) throw new Error(stale)
      if (known?.revision === h.revision) {
        if (await dataDigest(known.data) !== h.hash) throw new Error(stale)
        checkOwner()
        return known
      }
      const log = await readLog(h)
      let start = known
      if (!start || start.revision < h.base) {
        const parts = await Promise.all(h.parts.map(async (section, i) => {
          const row = (await getDocFromServer(part(i))).data()
          traffic.reads++
          if (row?.revision !== h.base || row.section !== section || !(row.payload instanceof Bytes)) throw new Error(stale)
          const payload = row.payload.toUint8Array()
          traffic.download += payload.length
          return { section, payload }
        }))
        start = { revision: h.base, data: decodeMarginParts(parts) }
      }
      const result = await replay(start, log, h.hash)
      if (result.revision !== h.revision || !same(await readHead(), h)) throw new Error(stale)
      cached = { head: h, log }
      return result
    },

    async commit(expected, data, checkLocal, reason) {
      const next = checkedData(data)
      const h = await readHead()
      if (expected?.revision !== h?.revision || (expected && await dataDigest(expected.data) !== h?.hash)) throw new Error(stale)
      const revision = (h?.revision ?? 0) + 1
      const hash = await dataDigest(next)
      const delta = expected && h && !reason
        ? appendDelta(await readLog(h), expected, next, h.hash, hash) : null
      const parts = delta ? [] : encodeMarginParts(next)
      const metadata: Head = {
        revision, hash, base: delta && h ? h.base : revision,
        parts: delta && h ? h.parts : parts.map(p => p.section),
        logHash: delta ? await digest(delta.bytes) : '',
      }
      checkOwner()
      await runTransaction(db, async tx => {
        const current = head(await tx.get(root))
        traffic.reads++
        if (!same(current, h)) throw new Error(stale)
        checkOwner()
        checkLocal()
        tx.set(root, { ...metadata, version: 2, updatedAt: serverTimestamp() })
        if (delta) {
          tx.set(changes, { revision, hash: metadata.logHash, payload: Bytes.fromUint8Array(delta.bytes) })
        } else {
          if (h?.logHash) tx.delete(changes)
          parts.forEach(({ section, payload }, i) => tx.set(part(i), {
            revision, section, payload: Bytes.fromUint8Array(payload),
          }))
          for (let i = parts.length; i < (h?.parts.length ?? 0); i++) tx.delete(part(i))
        }
      })
      traffic.writes += 1 + (delta ? 1 : parts.length)
      traffic.upload += delta ? delta.bytes.length : parts.reduce((sum, p) => sum + p.payload.length, 0)
      if (!delta) traffic.deletes += Number(!!h?.logHash) + Math.max(0, (h?.parts.length ?? 0) - parts.length)
      cached = { head: metadata, log: delta?.entries ?? [] }
      checkOwner()
    },
  }
}
