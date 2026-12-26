import { MarginButton } from './ui/MarginControls'
import { useLayoutEffect, useRef, useState } from 'react'
import LoosePlanPanel from './LoosePlans'
import { type LoosePlan } from './LoosePlanStorage'
import { loadWeeklyScheduleState, writeWeeklySchedules, weekdays, scheduleColors, type Weekday, type TimedSchedule } from './WeeklyScheduleStorage'
import { requireStoredData, storageFailureMessage } from './StorageSafety'
import { createId } from './IdGeneration'

const HOUR_HEIGHT = 72
const hours = Array.from({ length: 25 }, (_, hour) => hour)

type ScheduleDraft = Omit<TimedSchedule, 'id'>

type WeeklyScheduleProps = {
  startHour: number
  loosePlans: LoosePlan[]
  loosePlansLoadError?: string
  todayDate: string
  tomorrowDate: string
  onSaveLoosePlan: (plan: LoosePlan) => void
  onDeleteLoosePlan: (planId: string) => void
  onToggleLoosePlanComplete: (planId: string) => void
}

function getWeekdayForDate(dateText: string): Weekday {
  const [yearText, monthText, dayText] = dateText.split('-')
  const date = new Date(
    Number(yearText),
    Number(monthText) - 1,
    Number(dayText),
  )

  return weekdays[date.getDay()]
}

const emptySchedule: ScheduleDraft = {
  title: '',
  weekday: '月曜日',
  startTime: '09:00',
  endTime: '10:00',
  memo: '',
  color: 'green',
}

function sortSchedules(schedules: TimedSchedule[]) {
  return [...schedules].sort((firstSchedule, secondSchedule) =>
    firstSchedule.startTime.localeCompare(
      secondSchedule.startTime,
    ),
  )
}

function timeToMinutes(time: string) {
  const [hourText, minuteText] = time.split(':')

  return Number(hourText) * 60 + Number(minuteText)
}

function displaySegments(schedule: TimedSchedule, startHour: number) {
  const axisStart = startHour * 60
  const start = timeToMinutes(schedule.startTime)
  const end = timeToMinutes(schedule.endTime)

  if (start < axisStart && end > axisStart) {
    return [
      { startMinutes: 0, endMinutes: end - axisStart },
      { startMinutes: start + 1440 - axisStart, endMinutes: 1440 },
    ]
  }

  const offset = start >= axisStart ? -axisStart : 1440 - axisStart
  return [{ startMinutes: start + offset, endMinutes: end + offset }]
}

type SchedulePosition = {
  schedule: TimedSchedule
  column: number
  columnCount: number
}

function positionOverlappingSchedules(
  schedules: TimedSchedule[],
): SchedulePosition[] {
  const positionedSchedules: SchedulePosition[] = []
  let overlapGroup: TimedSchedule[] = []
  let overlapGroupEnd = 0

  function addOverlapGroup() {
    const columnEndTimes: number[] = []
    const groupPositions = overlapGroup.map((schedule) => {
      const startTime = timeToMinutes(schedule.startTime)
      const endTime = timeToMinutes(schedule.endTime)
      const availableColumn = columnEndTimes.findIndex(
        (columnEndTime) => columnEndTime <= startTime,
      )
      const column =
        availableColumn === -1
          ? columnEndTimes.length
          : availableColumn

      columnEndTimes[column] = endTime

      return {
        schedule,
        column,
        columnCount: 0,
      }
    })

    positionedSchedules.push(
      ...groupPositions.map((position) => ({
        ...position,
        columnCount: columnEndTimes.length,
      })),
    )
  }

  schedules.forEach((schedule) => {
    const startTime = timeToMinutes(schedule.startTime)
    const endTime = timeToMinutes(schedule.endTime)

    if (
      overlapGroup.length > 0 &&
      startTime >= overlapGroupEnd
    ) {
      addOverlapGroup()
      overlapGroup = []
    }

    overlapGroup.push(schedule)
    overlapGroupEnd = Math.max(overlapGroupEnd, endTime)
  })

  if (overlapGroup.length > 0) {
    addOverlapGroup()
  }

  return positionedSchedules
}

function WeeklySchedule({
  startHour,
  loosePlans,
  loosePlansLoadError,
  todayDate,
  tomorrowDate,
  onSaveLoosePlan,
  onDeleteLoosePlan,
  onToggleLoosePlanComplete,
}: WeeklyScheduleProps) {
  const [scheduleState, setScheduleState] = useState(loadWeeklyScheduleState)
  const schedules = scheduleState.data
  const [selectedWeekday, setSelectedWeekday] =
    useState<Weekday>(() => getWeekdayForDate(todayDate))
  const [scheduleDraft, setScheduleDraft] =
    useState<ScheduleDraft>(emptySchedule)
  const [isShowingEditor, setIsShowingEditor] =
    useState(false)
  const [editingScheduleId, setEditingScheduleId] =
    useState<string | null>(null)
  const [scheduleError, setScheduleError] = useState('')

  const selectedSchedules = sortSchedules(
    schedules.filter(
      (schedule) => schedule.weekday === selectedWeekday,
    ),
  )
  const positionedSchedules = positionOverlappingSchedules(
    selectedSchedules,
  )
  const calendarRef = useRef<HTMLDivElement>(null)
  const firstMinutes = Math.min(...selectedSchedules.map(schedule =>
    displaySegments(schedule, startHour)[0].startMinutes,
  ))

  // Only the two-column calendar scrolls independently. Keep the full day reachable.
  useLayoutEffect(() => {
    const calendar = calendarRef.current
    if (!calendar || calendar.scrollHeight <= calendar.clientHeight) return
    const firstTop = firstMinutes / 60 * HOUR_HEIGHT
    calendar.scrollTop = Number.isFinite(firstTop) && firstTop > calendar.clientHeight / 2
      ? Math.max(0, firstTop - 1.25 * HOUR_HEIGHT)
      : 0
  }, [selectedWeekday, firstMinutes, startHour])
  const todayWeekday = getWeekdayForDate(todayDate)
  const tomorrowWeekday = getWeekdayForDate(tomorrowDate)
  const loosePlanPanel =
    selectedWeekday === todayWeekday
      ? { date: todayDate, heading: '今日の予定' }
      : selectedWeekday === tomorrowWeekday
        ? { date: tomorrowDate, heading: '明日の予定' }
        : null

  function saveSchedules(nextSchedules: TimedSchedule[]) {
    const sortedSchedules = sortSchedules(nextSchedules)

    try {
      requireStoredData(scheduleState)
      writeWeeklySchedules(sortedSchedules)
      setScheduleState({ status: 'ready', data: sortedSchedules, error: '' })
      setScheduleError('')
      return true
    } catch (error) {
      setScheduleError(storageFailureMessage(error))
      return false
    }
  }

  function updateScheduleDraft(
    field: keyof ScheduleDraft,
    value: string,
  ) {
    setScheduleDraft((currentSchedule) => ({
      ...currentSchedule,
      [field]: value,
    }))
  }

  function startAddingSchedule() {
    if (scheduleState.status === 'error') return
    setScheduleDraft({
      ...emptySchedule,
      weekday: selectedWeekday,
    })
    setEditingScheduleId(null)
    setScheduleError('')
    setIsShowingEditor(true)
  }

  function startEditingSchedule(schedule: TimedSchedule) {
    setScheduleDraft({
      title: schedule.title,
      weekday: schedule.weekday,
      startTime: schedule.startTime,
      endTime: schedule.endTime,
      memo: schedule.memo,
      color: schedule.color,
    })
    setEditingScheduleId(schedule.id)
    setScheduleError('')
    setIsShowingEditor(true)
  }

  function cancelEditingSchedule() {
    setScheduleDraft(emptySchedule)
    setEditingScheduleId(null)
    setScheduleError('')
    setIsShowingEditor(false)
  }

  function saveSchedule() {
    const cleanedTitle = scheduleDraft.title.trim()

    if (cleanedTitle === '') {
      setScheduleError('予定名を入力してください。')
      return
    }

    if (
      timeToMinutes(scheduleDraft.startTime) >=
      timeToMinutes(scheduleDraft.endTime)
    ) {
      setScheduleError('終了時刻は開始時刻より後にしてください。')
      return
    }

    let id: string
    try {
      id = editingScheduleId ?? createId()
    } catch (error) {
      setScheduleError(storageFailureMessage(error))
      return
    }

    const nextSchedule: TimedSchedule = {
      id,
      title: cleanedTitle,
      weekday: scheduleDraft.weekday,
      startTime: scheduleDraft.startTime,
      endTime: scheduleDraft.endTime,
      memo: scheduleDraft.memo,
      color: scheduleDraft.color,
    }

    const nextSchedules =
      editingScheduleId === null
        ? [...schedules, nextSchedule]
        : schedules.map((schedule) =>
            schedule.id === editingScheduleId
              ? nextSchedule
              : schedule,
          )

    if (!saveSchedules(nextSchedules)) return
    cancelEditingSchedule()
  }

  function deleteSchedule() {
    if (editingScheduleId === null) {
      return
    }

    const shouldDelete = window.confirm(
      'この週間予定を削除しますか？',
    )

    if (!shouldDelete) {
      return
    }

    if (!saveSchedules(
      schedules.filter(
        (schedule) => schedule.id !== editingScheduleId,
      ),
    )) return
    cancelEditingSchedule()
  }

  return (
    <section className="card weekly-schedule">
      <section className="weekly-controls" aria-label="曜日と予定の管理">
      <div className="weekly-schedule-intro">
        <div className="card-heading">
          <div>
            <p className="section-label">毎週の予定</p>
            <h2 className="card-title">週間</h2>
          </div>

          <span className="badge">{scheduleState.status === 'error' ? '確認' : `${selectedSchedules.length}件`}</span>
        </div>

        <p className="supporting-text">
          曜日ごとの予定を、時間の流れに沿って見渡せます。
        </p>
      </div>

      <div
        className="weekday-picker"
        role="group"
        aria-label="表示する曜日を選ぶ"
      >
        {weekdays.map((weekday) => (
          <button
            key={weekday}
            className={`weekday-button ${
              selectedWeekday === weekday ? 'active' : ''
            }`}
            type="button"
            aria-pressed={selectedWeekday === weekday}
            onClick={() => setSelectedWeekday(weekday)}
          >
            {weekday.slice(0, 1)}
          </button>
        ))}
      </div>

      {loosePlanPanel && (
        <LoosePlanPanel
          key={loosePlanPanel.date}
          plans={loosePlans}
          loadError={loosePlansLoadError}
          date={loosePlanPanel.date}
          heading={loosePlanPanel.heading}
          collapsible
          stickyHeading
          onSave={onSaveLoosePlan}
          onDelete={onDeleteLoosePlan}
          onToggleComplete={onToggleLoosePlanComplete}
        />
      )}

      <button
        className="secondary-button weekly-add-button"
        type="button"
        onClick={startAddingSchedule}
        disabled={scheduleState.status === 'error'}
      >
        ＋ 予定を追加
      </button>

      {(scheduleState.error || scheduleError) && <p className="storage-message" role="alert">{scheduleState.error || scheduleError}</p>}
      {isShowingEditor && (
        <div className="weekly-editor">
          <p className="section-label">
            {editingScheduleId === null
              ? '予定を追加'
              : '予定を編集'}
          </p>

          <div className="form-field">
            <label className="input-label" htmlFor="schedule-title">
              予定名
            </label>
            <input
              id="schedule-title"
              className="entry-input"
              type="text"
              value={scheduleDraft.title}
              onChange={(event) =>
                updateScheduleDraft('title', event.target.value)
              }
              placeholder="例：英語の授業"
              autoFocus
            />
          </div>

          <div className="form-field">
            <label className="input-label" htmlFor="schedule-weekday">
              曜日
            </label>
            <select
              id="schedule-weekday"
              className="entry-input"
              value={scheduleDraft.weekday}
              onChange={(event) =>
                updateScheduleDraft('weekday', event.target.value)
              }
            >
              {weekdays.map((weekday) => (
                <option key={weekday} value={weekday}>
                  {weekday}
                </option>
              ))}
            </select>
          </div>

          <div className="schedule-time-fields">
            <div className="form-field">
              <label className="input-label" htmlFor="schedule-start">
                開始時刻
              </label>
              <input
                id="schedule-start"
                className="entry-input"
                type="time"
                step="900"
                value={scheduleDraft.startTime}
                onChange={(event) =>
                  updateScheduleDraft(
                    'startTime',
                    event.target.value,
                  )
                }
              />
            </div>

            <div className="form-field">
              <label className="input-label" htmlFor="schedule-end">
                終了時刻
              </label>
              <input
                id="schedule-end"
                className="entry-input"
                type="time"
                step="900"
                value={scheduleDraft.endTime}
                onChange={(event) =>
                  updateScheduleDraft('endTime', event.target.value)
                }
              />
            </div>
          </div>

          <div
            className="schedule-color-field"
            role="group"
            aria-labelledby="schedule-color-label"
          >
            <span
              id="schedule-color-label"
              className="input-label schedule-color-label"
            >
              色
            </span>
            <div
              className="schedule-color-options"
            >
              {scheduleColors.map((color) => {
                const isSelected = scheduleDraft.color === color.value

                return (
                  <button
                    key={color.value}
                    className={`schedule-color-swatch schedule-color-swatch-${color.value} ${
                      isSelected ? 'selected' : ''
                    }`}
                    type="button"
                    aria-pressed={isSelected}
                    aria-label={`予定の色：${color.label}${
                      isSelected ? '（選択中）' : ''
                    }`}
                    onClick={() =>
                      updateScheduleDraft('color', color.value)
                    }
                  >
                    <span aria-hidden="true">
                      {isSelected ? '✓' : ''}
                    </span>
                  </button>
                )
              })}
            </div>
            <p className="schedule-color-selected">
              選択中：
              {
                scheduleColors.find(
                  (color) => color.value === scheduleDraft.color,
                )?.label
              }
            </p>
          </div>

          <div className="form-field">
            <label className="input-label" htmlFor="schedule-memo">
              メモ（任意）
            </label>
            <textarea
              id="schedule-memo"
              className="entry-input schedule-memo-input"
              value={scheduleDraft.memo}
              onChange={(event) =>
                updateScheduleDraft('memo', event.target.value)
              }
              placeholder="例：教室と持ち物を確認する"
              rows={4}
            />
          </div>

          <div className="editor-actions">
            <MarginButton
              tone="primary"
              type="button"
              onClick={saveSchedule}
            >
              保存する
            </MarginButton>
            <MarginButton
              tone="ghost"
              type="button"
              onClick={cancelEditingSchedule}
            >
              やめる
            </MarginButton>
          </div>

          {editingScheduleId !== null && (
            <button
              className="delete-task-button weekly-delete-button"
              type="button"
              onClick={deleteSchedule}
            >
              予定を削除する
            </button>
          )}
        </div>
      )}

      {!isShowingEditor && scheduleState.status !== 'error' && (
        <section className="weekly-agenda">
          <h3 className="closing-title">{selectedWeekday}の予定</h3>
          {selectedSchedules.length === 0 && <p className="supporting-text">毎週の予定はありません。</p>}
          {selectedSchedules.map(schedule => (
            <button key={schedule.id} type="button" onClick={() => startEditingSchedule(schedule)}>
              <small>{schedule.startTime}〜{schedule.endTime}</small>
              <strong>{schedule.title}</strong>
            </button>
          ))}
        </section>
      )}
      </section>

      <div className="weekly-calendar" ref={calendarRef} role="region" aria-label={`${selectedWeekday}の予定`}>
        <div className="weekly-time-labels" aria-hidden="true">
          {hours.map((hour) => (
            <span
              key={hour}
              className="weekly-time-label"
              style={{ top: `${hour * HOUR_HEIGHT}px` }}
            >
              {`${hour === 24 && startHour === 0 ? 24 : (startHour + hour) % 24}`.padStart(2, '0')}:00
            </span>
          ))}
        </div>

        <div className="weekly-time-grid">
          {hours.map((hour) => (
            <div
              key={hour}
              className="weekly-time-line"
              style={{ top: `${hour * HOUR_HEIGHT}px` }}
            />
          ))}

          {positionedSchedules.flatMap((position) => {
            const { schedule } = position
            return displaySegments(schedule, startHour).map((segment, index) => (
              <button
                key={`${schedule.id}-${index}`}
                className={`weekly-schedule-block weekly-schedule-block-${schedule.color}`}
                type="button"
                style={{
                  top: `${(segment.startMinutes / 60) * HOUR_HEIGHT}px`,
                  height: `${Math.max(
                    ((segment.endMinutes - segment.startMinutes) / 60) * HOUR_HEIGHT,
                    44,
                  )}px`,
                  left: `calc(${(position.column / position.columnCount) * 100}% + 4px)`,
                  width: `calc(${100 / position.columnCount}% - 8px)`,
                }}
                aria-label={`${schedule.title}、${schedule.startTime}から${schedule.endTime}。編集する`}
                onClick={() => startEditingSchedule(schedule)}
              >
                <strong>{schedule.title}</strong>
                <span>
                  {schedule.startTime}〜{schedule.endTime}
                </span>
              </button>
            ))
          })}
        </div>
      </div>
    </section>
  )
}

export default WeeklySchedule
