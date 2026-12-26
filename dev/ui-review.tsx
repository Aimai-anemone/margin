// Vite dev entry only. Capture only the emulator origin's test storage.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { getLocalDate } from '../src/LoosePlanStorage'
import { createDefaultTimetableSettings } from '../src/TimetableStorage'
import '../src/index.css'

if (!import.meta.env.DEV) throw new Error('Development only')

class MemoryStorage implements Storage {
  private values = new Map<string, string>()
  get length() { return this.values.size }
  clear() { this.values.clear() }
  getItem(key: string) { return this.values.get(key) ?? null }
  key(index: number) { return [...this.values.keys()][index] ?? null }
  removeItem(key: string) { this.values.delete(key) }
  setItem(key: string, value: string) { this.values.set(key, String(value)) }
}
const syncTest = import.meta.env.MODE === 'auth-emulator' && location.origin === 'http://127.0.0.1:5183'
const root = createRoot(document.getElementById('root')!)
const memory = new MemoryStorage()
let browserStorage: Storage | undefined
if (syncTest) {
  try { browserStorage = window.localStorage } catch { /* Show the storage error below. */ }
}
Object.defineProperty(window, 'localStorage', { value: memory, configurable: true })
const params = new URLSearchParams(location.search)
const fixture = params.get('case') ?? 'empty'
document.documentElement.dataset.reviewCase = fixture
// The embedded automation browser cannot handle native confirm reliably.
// Only accept the reversible completion action on this disposable fixture.
// Production and the existing Astryx preview keep their original dialogs.
window.confirm = (message: string) => {
  document.documentElement.dataset.reviewConfirmation = message
  return message === 'この課題を完了にしますか？'
}
const put = (key: string, value: unknown) => memory.setItem(key, JSON.stringify(value))
if (fixture === 'full') {
  const now = new Date().toISOString()
  const old = new Date(`${getLocalDate(-90)}T12:00:00`).toISOString()
  memory.setItem('margin-entry', 'レポートの資料を開いて、最初の見出しをひとつ書く')
  put('margin-tasks', Array.from({ length: 12 }, (_, i) => ({ id: `ui-task-${i}`, title: i === 0
    ? '日本語の長い課題名：参考文献を読み比べ、今週のレポートの論点と構成を整理する'
    : ['レポートの構成を考える', '英語の予習をする', '提出資料を確認する'][i % 3],
    deadline: `${getLocalDate(i)}T18:00`, format: 'レポート', firstStep: '資料を開く', completed: i > 9 })))
  put('margin-loose-plans', [
    { id: 'ui-plan-1', title: '朝の散歩', dayPeriod: 'morning', completed: true },
    { id: 'ui-plan-2', title: '図書館で課題の参考文献を探して、気になる箇所をノートに残す', dayPeriod: 'afternoon', completed: false },
    { id: 'ui-plan-3', title: '明日の準備', dayPeriod: 'evening', completed: false },
  ].map(p => ({ ...p, date: getLocalDate(), memo: 'UI確認用の仮データです。' })))
  put('margin-habits', ['読書', 'ストレッチ', '長い日本語の習慣名を折り返さず表示できるか確認する', '英語', '散歩', '片付け'].map((name, i) => ({
    id: `ui-habit-${i}`, name, steps: { 1: '本を開く', 2: '5分取り組む', 3: '15分取り組む' },
    frequency: 'daily', weekdays: [], trigger: '夕食が終わったら、机で始める', status: 'active', createdAt: old, updatedAt: now,
  })))
  put('margin-habit-records', [])
  put('margin-daily-records', [7, 10, 20, 30].map((offset, i) => ({ date: getLocalDate(-offset),
    screenTimeMinutes: 180 + i * 30, unintendedMinutes: 35, insight: '仮の振り返り：朝の静かな時間に、本を少し読めた。予定どおりに進まなくても、次の小さな行動を決めると落ち着いて取り組めた。',
    loosePlans: [], createdAt: old, updatedAt: now })))
  put('margin-weekly-schedules', [
    { id: 'ui-week-1', title: '図書館でレポート', startTime: '09:00', endTime: '11:30', color: 'blue' },
    { id: 'ui-week-2', title: '参考文献を確認する', startTime: '10:00', endTime: '12:00', color: 'purple' },
  ].map(p => ({ ...p, weekday: ['日曜日', '月曜日', '火曜日', '水曜日', '木曜日', '金曜日', '土曜日'][new Date().getDay()], memo: '' })))
  const settings = createDefaultTimetableSettings()
  put('margin-timetable-settings', settings)
  put('margin-courses', ['情報デザイン', '英語コミュニケーション', '社会と文化'].map((name, i) => ({
    id: `ui-course-${i}`, name, weekday: ['月曜日', '火曜日', '水曜日'][i], period: `${i + 1}限`,
    defaultFormat: 'レポート', defaultFirstStep: '資料を開く', classroom: 'A201', teacher: '担当教員', academicYear: settings.academicYear, term: settings.term,
  })))
}
async function startSyncReview() {
  const tab = new AbortController()
  window.addEventListener('pagehide', () => tab.abort(), { once: true })
  window.addEventListener('pageshow', event => {
    if (event.persisted) location.reload()
  })
  try {
    const storage = browserStorage
    if (!storage) throw new Error()
    const { openReviewDevice, withReviewTab } = await import('../src/ReviewDevice')
    const { default: SyncReviewApp } = await import('../src/SyncReviewApp')
    const { getApp } = await import('firebase/app')
    const { connectTestStorage } = await import('../src/SyncEmulator')
    const locks = navigator.locks
    if (fixture !== 'full' && fixture !== 'empty') throw new Error()
    const deviceName = params.get('sync') === 'delta' ? 'delta-' + fixture : fixture
    const opened = locks && await withReviewTab(locks, deviceName, tab.signal, async () => {
      const device = openReviewDevice(storage, deviceName, memory, tab.signal)
      const interrupted = device.interrupted()
      Object.defineProperty(window, 'localStorage', { value: device.local, configurable: true })
      const connect = () => connectTestStorage(getApp('margin-auth-test'), device.delta ? 'delta' : 'full').remote
      root.render(<StrictMode><SyncReviewApp device={device} interrupted={interrupted} connect={connect} /></StrictMode>)
    })
    if (!opened && !tab.signal.aborted) root.render(
      <main className="app">
        <h1 className="card-title">テスト端末を開けません</h1>
        <p role="alert">{locks
          ? '同じテスト端末を別のタブで使用中です。先に開いたタブを閉じてから、読み直してください。'
          : 'このブラウザーではタブの同時操作を防げません。対応するブラウザーで開いてください。'}</p>
        {locks && <button className="primary-button" onClick={() => location.reload()}>読み直す</button>}
      </main>
    )
  } catch {
    root.render(<p role="alert">テスト端末の保存状態を確認できません。初期化せず停止しました。ブラウザーの保存設定と空き容量を確認してください。</p>)
  }
}
if (syncTest) {
  void startSyncReview()
} else {
  const { default: App } = await import('../src/App')
  root.render(<StrictMode><App /></StrictMode>)
}
