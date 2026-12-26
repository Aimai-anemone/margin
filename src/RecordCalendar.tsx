import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { Icon } from '@astryxdesign/core/Icon'

type Props = {
  month: string | null
  today: string
  selectedDate: string | null
  recordedDates: ReadonlySet<string>
  onMonthChange: (month: string) => void
  onSelect: (date: string) => void
  onClose: () => void
}

const weekdays = ['日', '月', '火', '水', '木', '金', '土']
const dateLabel = new Intl.DateTimeFormat('ja-JP', { dateStyle: 'full' })

function shiftMonth(month: string, offset: number) {
  const [year, monthNumber] = month.split('-').map(Number)
  const index = year * 12 + monthNumber - 1 + offset
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String(index % 12 + 1).padStart(2, '0')}`
}

export default function RecordCalendar({ month, onClose, ...props }: Props) {
  return (
    <Dialog id="record-calendar" className="record-calendar-dialog"
      isOpen={month !== null} onOpenChange={(open) => { if (!open) onClose() }}
      variant="fullscreen" padding={0}>
      <section className="record-calendar-overlay">
        <DialogHeader title="記録カレンダー" endContent={
          <button className="record-calendar-close" type="button" onClick={onClose}>閉じる</button>
        } />
        {month && <CalendarMonth month={month} {...props} />}
      </section>
    </Dialog>
  )
}

function CalendarMonth({ month, today, selectedDate, recordedDates, onMonthChange, onSelect }:
  Omit<Props, 'month' | 'onClose'> & { month: string }) {
  const first = new Date(`${month}-01T12:00:00`)
  const last = new Date(first)
  last.setMonth(last.getMonth() + 1, 0)
  const dates = Array.from({ length: last.getDate() }, (_, index) =>
    `${month}-${String(index + 1).padStart(2, '0')}`)

  return (
    <section className="record-calendar" aria-label="月別の日付">
      <header className="record-calendar-nav">
        <button className="record-calendar-icon" type="button" aria-label="前月"
          disabled={month === '0001-01'} onClick={() => onMonthChange(shiftMonth(month, -1))}>
          <Icon icon="chevronLeft" />
        </button>
        <h2 className="closing-title" aria-live="polite">{first.getFullYear()}年{first.getMonth() + 1}月</h2>
        <button className="record-calendar-icon" type="button" aria-label="翌月"
          disabled={month >= today.slice(0, 7)} onClick={() => onMonthChange(shiftMonth(month, 1))}>
          <Icon icon="chevronRight" />
        </button>
      </header>
      <ul className="record-calendar-weekdays" aria-hidden="true">
        {weekdays.map((day) => <li key={day}>{day}</li>)}
      </ul>
      <ol className="record-calendar-days" aria-label="日付">
        {dates.map((date, index) => (
          <li key={date} style={index === 0 ? { gridColumnStart: first.getDay() + 1 } : undefined}>
            <button type="button" className="record-calendar-day"
              disabled={date > today} aria-current={date === today ? 'date' : undefined}
              aria-pressed={date === selectedDate} data-recorded={recordedDates.has(date) || undefined}
              aria-label={`${dateLabel.format(new Date(`${date}T12:00:00`))}、${date > today ? '未来の日付' : recordedDates.has(date) ? '記録あり' : '記録なし'}`}
              onClick={() => onSelect(date)}>
              {index + 1}
            </button>
          </li>
        ))}
      </ol>
      <p className="record-calendar-legend">● 記録あり</p>
    </section>
  )
}
