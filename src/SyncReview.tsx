import { useEffect, useRef, useState, type ComponentProps } from 'react'
import type { SyncPanel } from './AccountSettings'
import { stale, type createMarginSync } from './MarginSync'
import { MAX_COMMIT_DATA_BYTES, syncSizeError } from './MarginCloudData'
import type { AutoSync } from './AutoSync'
import type { openSyncDevice } from './SyncDevice'
import { deltaError } from './MarginDelta'
import { emptyData, same, type MarginData } from './MarginSyncPlan'
import { MarginButton } from './ui/MarginControls'
import './SyncReview.css'

type Sync = ReturnType<typeof createMarginSync>
type Preview = Awaited<ReturnType<Sync['preview']>>
type Side = 'local' | 'cloud'
type Review =
  | { kind: 'sync'; preview: Preview }
  | { kind: 'local'; previous: MarginData; current: MarginData | null }
  | { kind: 'cloud'; undo: Awaited<ReturnType<Sync['previewCloudRestore']>> }

const labels = {
  entry: '今日の入口', tasks: '課題', courses: '授業', timetableSettings: '時間割設定',
  loosePlans: 'ゆるい予定', weeklySchedules: '週間予定', dailyRecords: '日次記録',
  fiveMinuteStarts: '5分の着手', habits: '習慣', habitRecords: '習慣実績',
} satisfies Record<keyof MarginData, string>
const fields = Object.keys(labels) as (keyof MarginData)[]

function summary(value: MarginData[keyof MarginData]) {
  if (typeof value === 'string') return value || 'なし'
  if (Array.isArray(value)) return value.length + '件'
  return value.periodCount + '限'
}

function Comparison({ left, right, titles, result }: {
  left: MarginData; right: MarginData; titles: [string, string]; result?: MarginData | null
}) {
  const changed = fields.filter(field => !same(left[field], right[field]))
  if (!changed.length) return <p>10項目の内容が一致しています。</p>
  return <table className="sync-compare">
    <caption>違いがある項目のみ表示</caption>
    <thead><tr><th>項目</th><th>{titles[0]}</th><th>{titles[1]}</th>{result && <th>同期後</th>}</tr></thead>
    <tbody>{changed.map(field => <tr key={field}>
      <th scope="row">{labels[field]}</th>
      <td>{summary(left[field])}</td><td>{summary(right[field])}</td>
      {result && <td>{summary(result[field])}</td>}
    </tr>)}</tbody>
  </table>
}

const terms: Record<string, string> = {
  title: 'タイトル', name: '名前', completed: '完了', deadline: '締切', format: '形式', firstStep: '最初の入口',
  academicYear: '年度', term: '学期', weekday: '曜日', period: '時限', classroom: '教室', teacher: '教員',
  defaultFormat: '課題形式', defaultFirstStep: '最初の入口', dayMode: '表示曜日', periodCount: '時限数',
  periods: '時間割', weeklyStartHour: '週間開始時', startTime: '開始', endTime: '終了', memo: 'メモ',
  date: '日付', dayPeriod: '時間帯', color: '色', insight: '気づき', screenTimeMinutes: 'スクリーンタイム（分）',
  unintendedMinutes: '意図しない時間（分）', count: '回数', loosePlans: '予定', habit: '習慣', records: '実績',
  habitName: '習慣名', selectedContent: '内容', result: '結果', trigger: 'きっかけ', status: '状態',
  steps: '段階', frequency: '頻度', weekdays: '曜日', updatedAt: '更新日時',
  legacyAcademicYear: '旧年度', legacyPlacement: '以前の配置',
}

function describe(value: unknown): string {
  if (value === undefined) return '削除'
  if (value === null || value === '') return 'なし'
  if (typeof value === 'boolean') return value ? 'はい' : 'いいえ'
  if (typeof value !== 'object') return String(value)
  if (Array.isArray(value)) return value.map(describe).join('／') || 'なし'
  if ('habit' in value && !value.habit) return '習慣と全実績を削除'
  return Object.entries(value).filter(([key]) => !['id', 'habitId', 'createdAt'].includes(key))
    .map(([key, item]) => {
      if (key === 'result') return ['','ちいさく','いつもの','しっかり'][Number(item)] ?? '休み'
      if (key === 'records' && Array.isArray(item)) return '実績：' + item.length + '件'
      if (key === 'dayPeriod') return item === 'morning' ? '朝' : item === 'afternoon' ? '昼' : '夜'
      if (key === 'dayMode') return item === 'weekdays' ? '平日のみ' : item === 'saturday' ? '平日＋土曜日' : '平日＋土日'
      if (key === 'status') return item === 'active' ? '使用中' : item === 'paused' ? '休止中' : '非表示'
      if (key === 'frequency') return item === 'daily' ? '毎日' : '曜日指定'
      if (key === 'weekdays' && Array.isArray(item)) return item.map(i => '日月火水木金土'[i]).join('・')
      return (terms[key] ?? key) + '：' + describe(item)
    }).join('　')
}

const phases = {
  off: '自動同期はオフです。', initial: '最初に内容を比較して同期してください。',
  waiting: '変更を確認します…', syncing: '自動同期中…', current: '同期済み',
  offline: 'オフラインです。接続が戻るまで変更を端末に保管します。',
  hidden: '画面に戻ると再確認します。', editing: '入力を終えると受け取った変更を再確認します。',
  review: '確認中は自動同期を休止します。', conflict: '同じ項目に変更があります。比較して残す内容を選んでください。',
  confirm: '自動同期を停止しました。内容を比較してください。', recovery: '端末の復旧が必要です。',
  capacity: '端末の空き容量が不足している可能性があります。空きを確認して再度比較してください。',
  limit: syncSizeError, failed: '自動同期が止まりました。接続と保存内容を確認して再度比較してください。',
}

function readStatus(sync: Sync) {
  let bytes = 0
  try { return { status: sync.status(n => { bytes = n }), bytes, problem: '' } } catch (error) {
    return { status: null, bytes, problem: error instanceof Error && error.message === syncSizeError
      ? syncSizeError : '保存データを確認できません' }
  }
}

export default function SyncReview({ sync, refresh, busy, setBusy, onInterrupted, delta, auto, live }: ComponentProps<SyncPanel> & {
  live?: ReturnType<typeof openSyncDevice>
  sync: Sync; onInterrupted: () => void; delta: boolean; auto?: AutoSync
}) {
  const [review, setReview] = useState<Review>()
  const [choices, setChoices] = useState(new Map<string, Side>())
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [online, setOnline] = useState(navigator.onLine)
  const [{ status, problem, bytes }, setStatus] = useState(() => readStatus(sync))
  const [automatic, setAutomatic] = useState(() => auto?.snapshot())
  const [restored, setRestored] = useState(() => {
    try { return live?.restored() ?? false } catch { return true }
  })
  const occupied = busy || automatic?.phase === 'syncing'
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (!auto) return
    const stop = auto.subscribe(() => {
      const next = auto.snapshot()
      setAutomatic(next)
      if (next.phase === 'syncing') setNotice('')
      if (!['waiting', 'review', 'syncing'].includes(next.phase)) setStatus(readStatus(sync))
    })
    return () => { stop(); auto.endManual() }
  }, [auto, sync])
  useEffect(() => {
    function network() {
      setOnline(navigator.onLine)
      setReview(undefined)
      if (!busy) auto?.endManual()
      setNotice('')
    }
    window.addEventListener('online', network)
    window.addEventListener('offline', network)
    return () => {
      window.removeEventListener('online', network)
      window.removeEventListener('offline', network)
    }
  }, [auto, busy])

  async function run(action: () => Promise<void>, keepReview = true) {
    if (occupied) return
    if (auto && !auto.beginManual()) {
      setError('同期中の場合はお待ちください。時間割の編集中は、先に入力内容を保存してください。')
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await action()
    } catch (cause) {
      keepReview = false
      setReview(undefined)
      setError(cause instanceof Error && cause.message === syncSizeError ? syncSizeError
        : cause instanceof Error && cause.message === deltaError ? deltaError
        : cause instanceof Error && cause.message === stale ? stale
        : cause instanceof Error && cause.message === '前回の同期と保存先の更新番号が一致しません。'
        ? '前回の同期と保存先の履歴が一致しません。端末のデータを残して停止しました。保存先を確認してください。'
        : cause instanceof DOMException && ['QuotaExceededError', 'NS_ERROR_DOM_QUOTA_REACHED'].includes(cause.name)
        ? '保存容量が不足している可能性があります。空き容量と同期状態を確認してください。'
        : '処理を完了できませんでした。接続とログインを確認し、もう一度比較してください。')
    } finally {
      setBusy(false)
      const latest = readStatus(sync)
      setStatus(latest)
      if (latest.status?.interrupted && !status?.interrupted) onInterrupted()
      if (!keepReview) auto?.endManual()
      heading.current?.focus()
    }
  }

  function compare() {
    void run(async () => {
      if (status?.checkingRestore) {
        setNotice(await sync.checkCloudRestore()
          ? '保存先は復旧済みです。端末の内容は変えていません。'
          : '保存先には復旧が反映されていません。必要なら改めて復旧を確認してください。')
        return
      }
      const preview = await sync.preview(undefined, restored)
      setChoices(new Map())
      setReview({ kind: 'sync', preview })
    }, !status?.checkingRestore)
  }

  function confirm() {
    if (!review) return
    void run(async () => {
      if (review.kind === 'sync') await review.preview.apply({ confirmed: true, choices, restoredBackup: restored })
      else if (review.kind === 'local') sync.restoreLocal()
      else await review.undo.apply(true)
      if (review.kind !== 'cloud') refresh()
      if (review.kind === 'sync' && restored) {
        live?.reviewed()
        setRestored(false)
      }
      setReview(undefined)
      setNotice(review.kind === 'sync' ? '同期しました。' : review.kind === 'local'
        ? 'この端末だけを同期前に戻しました。' : '保存先だけを送信前に戻しました。')
    }, false)
  }

  const preview = review?.kind === 'sync' ? review.preview : null
  const ready = !preview || preview.conflicts.every(c => choices.has(c.key))
  let next = preview?.proposed
  let invalid = false
  if (ready && preview?.conflicts.length) {
    try { next = preview.resolve(choices) } catch { invalid = true }
  }
  const unchanged = preview && !preview.needsConfirmation && !preview.initial &&
    status?.revision === preview.cloud?.revision && same(preview.cloud?.data, preview.local)
  const nothingToApply = (!restored && unchanged) || (preview && !next && ready && !invalid && !preview.uncertain)
  const state = !status ? problem : status.interrupted ? '端末の復旧が必要です'
    : !online ? 'オフライン' : status.uncertain ? '前回の通信結果を確認してください'
      : status.pending ? 'この端末に未同期の変更あり' : status.revision ? '前回の同期 · 第' + status.revision + '版' : '初回同期前'

  return <section className="sync-review" aria-busy={occupied} aria-labelledby="sync-heading">
    <h3 id="sync-heading" ref={heading} tabIndex={-1}>{live ? '端末間同期' : delta ? '端末間同期（差分）' : '手動同期（全件）'}</h3>
    <p role="status">{busy ? '処理中…' : notice || state}</p>
    {auto && automatic && !review && <>
      <p role="status">{phases[automatic.phase]}</p>
      {restored && <p>バックアップ復元後の確認が必要です。内容を比較して同期するまで自動同期はオフです。</p>}
      {!restored && (automatic.enabled || (status?.revision && !status.interrupted && !status.uncertain)) && <label>
        <input type="checkbox" checked={automatic.enabled} disabled={occupied}
          onChange={event => auto.enable(event.target.checked)} />
        {live ? 'この端末の自動同期' : 'この仮端末の自動同期'}
        <small>画面を開いている間に10種類を共有します。進行中のタイマーはこの端末だけに残ります。</small>
      </label>}
      {bytes > 0 && <p className="supporting-text">同期対象 {Math.ceil(bytes / 1000).toLocaleString('ja-JP')} / {(MAX_COMMIT_DATA_BYTES / 1000).toLocaleString('ja-JP')} KB
        {bytes >= MAX_COMMIT_DATA_BYTES * 0.8 && '　上限に近づいています。バックアップを保存してください。'}</p>}
    </>}
    {status?.interrupted && <p role="alert">変更の反映が途中で止まりました。ほかの操作をする前に端末の復旧を確認してください。</p>}
    {status?.uncertain && <p>前回の処理が保存先に反映されたか不明です。自動で再送しません。</p>}
    {!online && !automatic?.enabled && <p>端末の変更はこのブラウザーに残ります。再接続後に比較してください。</p>}
    {error && <p className="storage-message" role="alert">{error}</p>}
    {!review && <>
      <p className="supporting-text">{live
        ? '保存先は本人専用のFirebaseです。初回は両端末でバックアップを書き出してください。比較だけでは記録を送信しません。'
        : '保存先はこのPC内のテスト環境です。比較だけではデータは変わりません。'}</p>
      <MarginButton tone="primary" disabled={occupied || !online || !status || status.interrupted} onClick={compare}>
        {status?.checkingRestore ? '保存先の復旧結果を確認' : '同期内容を確認'}
      </MarginButton>
      {status?.canRestoreLocal && <MarginButton disabled={occupied} onClick={() => void run(async () => {
        const copy = sync.previousCopies()
        if (copy) setReview({ kind: 'local', previous: copy.local, current: status.interrupted ? null : sync.currentData() })
      })}>端末の復旧を確認</MarginButton>}
      {status?.canRestoreCloud && <MarginButton disabled={occupied || !online} onClick={() => void run(async () => {
        setReview({ kind: 'cloud', undo: await sync.previewCloudRestore() })
      })}>保存先の復旧を確認</MarginButton>}
    </>}
    {preview && <>
      <h4>{restored ? '復元後の確認' : preview.initial ? '初回の確認' : '同期内容の確認'}</h4>
      {restored && <p>ファイルに含まれていない保存先の記録も残します。同期後も自動同期はオフです。</p>}
      {!preview.cloud && <p>保存先にはまだデータがありません。</p>}
      {!!preview.missing.length && <p>端末で見つからない項目（{preview.missing.map(key => labels[key]).join('・')}）があります。反映する内容を確認してください。</p>}
      <Comparison left={preview.local} right={preview.cloud?.data ?? emptyData()} result={next} titles={['この端末', '保存先']} />
      {!!preview.conflicts.length && <p>内容が異なるため、残す方を選んでください。残り{preview.conflicts.length - choices.size}件</p>}
      {preview.conflicts.map((conflict, index) => <fieldset key={conflict.key} disabled={busy}>
        <legend>{index + 1}. {labels[conflict.field]}</legend>
        {(['local', 'cloud'] as const).map(side => <label key={side}>
          <input type="radio" name={'sync-' + index} checked={choices.get(conflict.key) === side}
            onChange={() => setChoices(new Map(choices).set(conflict.key, side))} />
          <strong>{side === 'local' ? 'この端末' : '保存先'}</strong>
          <small>{describe(conflict[side])}</small>
        </label>)}
      </fieldset>)}
      {invalid && <p role="alert">この組み合わせでは保存できません。選び直してください。</p>}
      {next && !unchanged && <p>{same(next, preview.local) && same(next, preview.cloud?.data)
        ? '現在の内容で同期を開始します。' : same(next, preview.local)
          ? 'この端末の内容を保存先に送ります。' : same(next, preview.cloud?.data)
            ? '保存先の内容をこの端末に反映します。' : '選んだ内容と両方の変更をまとめ、端末と保存先に反映します。'}</p>}
      {next && !unchanged && !preview.cloud && <p>初めての送信です。送信後に保存先を空の状態へ戻すことはできません。</p>}
    </>}
    {review?.kind === 'local' && <>
      <h4>この端末だけを同期前に戻す</h4>
      <p>保存先は変更しません。退避した内容に戻します。</p>
      {!review.current ? <p>途中で止まった変更を取り消し、退避した状態に戻します。</p>
        : <Comparison left={review.current} right={review.previous} titles={['現在', '復旧後']} />}
    </>}
    {review?.kind === 'cloud' && <>
      <h4>保存先だけを送信前に戻す</h4>
      <p>この端末は変更しません。ほかの端末が次に受け取る内容が変わります。</p>
      <Comparison left={review.undo.current.data} right={review.undo.previous.data} titles={['現在', '復旧後']} />
    </>}
    {review && <>
      {!nothingToApply &&
        <MarginButton tone="primary" disabled={!ready || invalid || busy || (!online && review.kind !== 'local')} onClick={confirm}>
          {preview ? 'この内容で同期する' : review.kind === 'local' ? 'この端末を戻す' : '保存先を戻す'}
        </MarginButton>}
      <MarginButton disabled={busy} onClick={() => { setReview(undefined); auto?.endManual(); heading.current?.focus() }}>
        {nothingToApply ? '閉じる' : 'キャンセル'}
      </MarginButton>
    </>}
  </section>
}
