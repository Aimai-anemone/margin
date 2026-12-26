import { MarginButton } from './ui/MarginControls'
import { Icon } from '@astryxdesign/core/Icon'
import { useCallback, useState } from 'react'
import EndOfDay from './EndOfDay'
import RecordCalendar from './RecordCalendar'
import { useLocalToday } from './useLocalToday'
import './RecordCalendar.css'
import { type HabitsController } from './useHabits'
import RecordSummary from './RecordSummary'
import { formatRecordMinutes as formatMinutes, type RecordPeriod } from './DailyRecordSummary'
import { dayPeriods, getLocalDate, type LoosePlan } from './LoosePlanStorage'
import {
  DailyRecordExistsError,
  canCreateDailyRecord,
  type DailyRecord,
  type DailyRecordInput,
} from './DailyRecordStorage'

type Props = {
  initialDate?: string | null
  habits?: HabitsController
  records: DailyRecord[]
  loadError: string
  loosePlans: LoosePlan[]
  loosePlansLoadError?: string
  onReloadRecords: () => { records: DailyRecord[]; error: string }
  onSaveRecord: (record: DailyRecordInput, operation: 'create' | 'update') => void
  onDeleteRecord: (date: string) => void
  onSaveLoosePlan: (plan: LoosePlan) => void
  onDeleteLoosePlan: (planId: string) => void
  onToggleLoosePlanComplete: (planId: string) => void
}

type RecordsView =
  | { kind: 'list' }
  | { kind: 'detail'; date: string }
  | { kind: 'edit'; date: string }
  | { kind: 'create'; date: string; isToday: boolean }

function formatDate(date: string) {
  return new Intl.DateTimeFormat('ja-JP', {
    year: 'numeric', month: 'long', day: 'numeric', weekday: 'short',
  }).format(new Date(`${date}T12:00:00`))
}

function planSummary(record: DailyRecord) {
  return record.loosePlans.length === 0 ? 'ゆるい予定 0件' :
    `ゆるい予定 ${record.loosePlans.filter((plan) => plan.completed).length} / ${record.loosePlans.length}`
}

function RecordsPage({
  initialDate,
  records, loadError, loosePlans, loosePlansLoadError, onReloadRecords, onSaveRecord, onDeleteRecord, habits,
  onSaveLoosePlan, onDeleteLoosePlan, onToggleLoosePlanComplete,
}: Props) {
  const [view, setView] = useState<RecordsView>(() => initialDate
    ? { kind: 'detail', date: initialDate } : { kind: 'list' })
  const [summaryPeriod, setSummaryPeriod] = useState<RecordPeriod>('week')
  const today = useLocalToday()
  const [calendarMonth, setCalendarMonth] = useState<string | null>(null)
  const [calendarDate, setCalendarDate] = useState<string | null>(null)
  const focusDetailHeading = useCallback((heading: HTMLHeadingElement | null) => {
    heading?.focus({ preventScroll: true })
  }, [])
  const [message, setMessage] = useState('')
  const [actionError, setActionError] = useState('')
  const selectedRecord = view.kind === 'detail' || view.kind === 'edit'
    ? records.find((record) => record.date === view.date) : undefined
  const recentDates = [0, -1, -2].map((offset) => getLocalDate(offset))
    .filter((date) => !records.some((record) => record.date === date))
  const sortedRecords = records.filter((record) => record.date <= today)
    .sort((first, second) => second.date.localeCompare(first.date))
  const fromCalendar = view.kind !== 'list' && view.date === calendarDate

  function showList() {
    onReloadRecords()
    setView({ kind: 'list' })
    setMessage('')
    setActionError('')
    window.scrollTo({ top: 0 })
  }

  function showDetail(date: string, source: 'calendar' | 'list' = 'list') {
    habits?.refresh()
    setCalendarDate(source === 'calendar' ? date : null)
    setView({ kind: 'detail', date })
    setMessage('')
    setActionError('')
    window.scrollTo({ top: 0 })
  }

  function selectCalendarDate(date: string) {
    if (!canCreateDailyRecord(date)) return
    onReloadRecords()
    showDetail(date, 'calendar')
  }

  function startCreating(date: string) {
    habits?.refresh()
    const latest = onReloadRecords()
    setActionError('')
    if (latest.error) return
    if (latest.records.some((record) => record.date === date)) {
      showDetail(date, fromCalendar ? 'calendar' : 'list')
      setMessage('この日の記録は、すでに保存されています。')
      return
    }
    if (!canCreateDailyRecord(date)) {
      setMessage('今日以前の日付を選んでください。')
      return
    }
    setView({ kind: 'create', date, isToday: !fromCalendar && date === getLocalDate() })
    setMessage('')
    window.scrollTo({ top: 0 })
  }

  function saveRecord(input: DailyRecordInput) {
    if (view.kind !== 'create' && view.kind !== 'edit') return
    if (input.date !== view.date) throw new Error('選択した日付を確認してください。')
    try {
      onSaveRecord(input, view.kind === 'create' ? 'create' : 'update')
    } catch (error) {
      if (error instanceof DailyRecordExistsError) {
        onReloadRecords()
        showDetail(input.date, fromCalendar ? 'calendar' : 'list')
        setMessage(error.message)
        return
      }
      throw error
    }
    if (view.kind === 'create' && !fromCalendar) {
      setView({ kind: 'list' })
      setMessage('記録を保存しました。')
    } else {
      setView({ kind: 'detail', date: input.date })
      setMessage(view.kind === 'create' ? '記録を保存しました。' : '記録を更新しました。')
    }
    window.scrollTo({ top: 0 })
  }

  function deleteRecord(record: DailyRecord) {
    if (!window.confirm(`${formatDate(record.date)}の記録を削除しますか？\n削除した記録は元に戻せません。元のゆるい予定は残ります。`)) return
    try {
      onDeleteRecord(record.date)
      setView({ kind: 'list' })
      setMessage('記録を削除しました。')
      setActionError('')
      window.scrollTo({ top: 0 })
    } catch {
      setActionError('記録を削除できませんでした。保存内容やブラウザーの保存設定を確認してください。')
    }
  }

  if (view.kind === 'create' || (view.kind === 'edit' && selectedRecord)) {
    return (
      <EndOfDay
        habits={habits}
        key={`${view.kind}-${view.date}`}
        date={view.date}
        mode={view.kind === 'edit' ? 'edit' : view.isToday ? 'today' : 'create'}
        recordOnly={fromCalendar}
        backLabel={view.kind === 'edit' || fromCalendar ? '詳細へ戻る' : '記録へ戻る'}
        record={selectedRecord}
        loadError={loadError}
        loosePlans={loosePlans}
        loosePlansLoadError={loosePlansLoadError}
        onBack={view.kind === 'edit' || fromCalendar
          ? () => showDetail(view.date, fromCalendar ? 'calendar' : 'list') : showList}
        onSave={saveRecord}
        onSaveLoosePlan={onSaveLoosePlan}
        onDeleteLoosePlan={onDeleteLoosePlan}
        onToggleLoosePlanComplete={onToggleLoosePlanComplete}
      />
    )
  }

  return (
    <div className="records-page">
      <header className={`records-heading${view.kind === 'list' ? ' records-heading-list record-calendar-heading' : ''}`}>
        {view.kind !== 'list' && <MarginButton tone="ghost" type="button" onClick={showList}>{fromCalendar ? 'カレンダーへ戻る' : '記録へ戻る'}</MarginButton>}
        <h1 className="card-title" tabIndex={view.kind === 'detail' ? -1 : undefined}
          ref={view.kind === 'detail' ? focusDetailHeading : undefined}>
          {view.kind === 'list' ? '記録' : '記録の詳細'}
        </h1>
        {view.kind === 'list' && <button className="record-calendar-icon record-calendar-toggle"
          type="button" aria-label="記録カレンダー" aria-haspopup="dialog"
          aria-controls="record-calendar" onClick={() => {
            setCalendarMonth(getLocalDate().slice(0, 7))
            setCalendarDate(null)
          }}>
          <Icon icon="calendar" />
        </button>}
        {view.kind === 'list' ? (
          <p className="supporting-text">一日の振り返りを見返し、自分の傾向を少しずつ確かめます。</p>
        ) : <p className="record-date">{formatDate(view.date)}</p>}
      </header>

      {message && <p className="supporting-text" role="status">{message}</p>}
      {loadError && <p className="card end-of-day-error" role="alert">{loadError}</p>}
      {actionError && <p className="end-of-day-error" role="alert">{actionError}</p>}

      {view.kind === 'list' ? (
        <>
          <RecordCalendar month={calendarMonth} today={today} selectedDate={calendarDate}
            recordedDates={new Set(sortedRecords.map((record) => record.date))}
            onMonthChange={setCalendarMonth} onSelect={selectCalendarDate} onClose={() => setCalendarMonth(null)} />
          {!loadError && <RecordSummary records={records} period={summaryPeriod} onPeriodChange={setSummaryPeriod} />}
          {!loadError && recentDates.length > 0 && (
            <section className="card records-section">
              <h2 className="closing-title">最近の未記録</h2>
              <p className="supporting-text">さらに前の日はカレンダーから選べます。</p>
              <div className="record-missing-days">
                {recentDates.map((date) => (
                  <button className="record-missing-day" type="button" key={date} onClick={() => startCreating(date)}>
                    <span>{date === getLocalDate() ? '今日' : date === getLocalDate(-1) ? '昨日' : '一昨日'}</span>
                    <span>{formatDate(date)}</span>
                    <span aria-hidden="true">›</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {sortedRecords.length > 0 && <section className="record-list" aria-labelledby="record-list-heading">
            <h2 className="closing-title" id="record-list-heading">過去の記録</h2>
            {sortedRecords.map((record) => (
              <button className="card record-list-item" type="button" key={record.date}
                aria-label={`${formatDate(record.date)}の記録を見る`} onClick={() => showDetail(record.date)}>
                <span className="record-list-date">{formatDate(record.date)}</span>
                <span className="record-plan-summary">{planSummary(record)}</span>
                <span className="record-time-row"><span>スクリーンタイム</span><span>{formatMinutes(record.screenTimeMinutes)}</span></span>
                <span className="record-time-row"><span>意図せず使った時間</span><span>{formatMinutes(record.unintendedMinutes)}</span></span>
                {record.insight && <span className="record-list-preview">{record.insight}</span>}
              </button>
            ))}
          </section>}
        </>
      ) : selectedRecord ? (
        <>
          <section className="card records-section">
            <h2 className="closing-title">保存されたゆるい予定</h2>
            <p className="supporting-text">{selectedRecord.loosePlans.length === 0
              ? 'この日に保存されたゆるい予定はありません。' : planSummary(selectedRecord)}</p>
            {dayPeriods.map((period) => selectedRecord.loosePlans
              .filter((plan) => plan.dayPeriod === period.value)
              .map((plan, index) => (
                <div className="record-saved-plan" key={`${plan.id}-${period.value}-${index}`}>
                  <span className="record-saved-period">{period.label}</span>
                  <div>
                    <p className={`record-saved-title${plan.completed ? ' completed' : ''}`}>{plan.title}</p>
                    <p className="record-saved-status">{plan.completed ? '✓ 完了' : '○ 未完了'}</p>
                    {plan.memo && <p className="record-saved-memo">{plan.memo}</p>}
                  </div>
                </div>
              )))}
          </section>

          <section className="card records-section">
            <dl className="record-time-values">
              <dt>スクリーンタイム</dt><dd>{formatMinutes(selectedRecord.screenTimeMinutes)}</dd>
              <dt>意図せず使った時間</dt><dd>{formatMinutes(selectedRecord.unintendedMinutes)}</dd>
            </dl>
            <h2 className="closing-title">この日の気づき</h2>
            <p className="record-insight">{selectedRecord.insight || '気づきの記録なし'}</p>
          </section>

          {view.date <= today && <div className="record-detail-actions">
            <MarginButton tone="secondary" type="button" onClick={() => {
              setView({ kind: 'edit', date: selectedRecord.date })
              setMessage('')
              setActionError('')
              window.scrollTo({ top: 0 })
            }}>記録を編集</MarginButton>
            <button className="record-delete-button" type="button" onClick={() => deleteRecord(selectedRecord)}>削除する</button>
          </div>}
        </>
      ) : !loadError && (
        <section className="records-section">
          <p className="supporting-text">この日の記録はありません</p>
          {fromCalendar && view.date <= today && (
            <MarginButton tone="primary" type="button" onClick={() => startCreating(view.date)}>記録を追加</MarginButton>
          )}
        </section>
      )}
    </div>
  )
}

export default RecordsPage
