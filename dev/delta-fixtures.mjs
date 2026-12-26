import { checkedData, emptyData } from './sync-fixtures.mjs'

// Synthetic, fixed-length Japanese data. Same standard workload as 3-A/3-B.
const rows = (count, create) => Array.from({ length: count }, (_, i) => create(i))
const id = i => String(i).padStart(36, '0')
const day = i => new Date(Date.UTC(2021, 0, i + 1)).toISOString().slice(0, 10)
const time = i => day(i) + 'T10:00:00.000Z'
const stamps = i => ({ createdAt: time(i), updatedAt: time(i) })
const text = n => '風'.repeat(n)
const weekday = i => '月火水木金'[i % 5] + '曜日'

export function sample(years) {
  const days = years * 365
  const data = emptyData()
  data.entry = text(20)
  data.habits = rows(3, i => ({
    id: id(i), name: text(5), steps: { 1: text(5), 2: text(10), 3: text(15) },
    frequency: 'daily', weekdays: [], trigger: text(12), status: 'active', ...stamps(0),
  }))
  data.habitRecords = rows(3 * days, i => ({
    id: id(i + 100), habitId: id(i % 3), date: day(Math.floor(i / 3)), result: 2,
    habitName: text(5), selectedContent: text(10), ...stamps(Math.floor(i / 3)),
  }))
  data.tasks = rows(250 * years, i => ({
    id: id(i), title: text(15), deadline: day(i) + 'T12:30', format: text(4), firstStep: text(20), completed: true,
  }))
  data.courses = rows(20 * years, i => ({
    id: id(i), name: text(8), weekday: weekday(i), period: (Math.floor(i / 5) % 2 + 1) + '限',
    defaultFormat: text(4), defaultFirstStep: text(12), classroom: text(4), teacher: text(4),
    academicYear: 2021 + Math.floor(i / 20), term: 1 + Math.floor(i / 10) % 2,
  }))
  data.weeklySchedules = rows(20, i => ({
    id: id(i), title: text(10), weekday: weekday(i), startTime: '12:00', endTime: '13:00', memo: text(10), color: 'blue',
  }))
  data.fiveMinuteStarts = rows(days, i => ({ date: day(i), count: 2 }))
  data.loosePlans = rows(days, i => ({
    id: id(3 * i), title: text(10), date: day(i), dayPeriod: 'morning', memo: text(5), completed: true,
  }))
  data.dailyRecords = data.loosePlans.flatMap((plan, i) =>
    Math.floor((i + 1) * 300 / 365) > Math.floor(i * 300 / 365) ? [{
      date: day(i), screenTimeMinutes: 150, unintendedMinutes: 30,
      insight: text(100), loosePlans: [plan], ...stamps(i),
    }] : [])
  return checkedData(data)
}

export const edits = [
  'habitRecords', 'tasks', 'loosePlans', 'fiveMinuteStarts', 'entry', 'habitRecords',
  'dailyRecords', 'courses', 'weeklySchedules', 'habits', 'timetableSettings',
  'habitRecords', 'loosePlans', 'tasks', 'fiveMinuteStarts', 'habitRecords',
]

export function edit(data, i) {
  const field = edits[i]
  const copy = structuredClone(data)
  const row = copy[field].at?.(-1)
  const title = text(6) + (i + 1)
  switch (field) {
    case 'entry': copy.entry = title; break
    case 'tasks': case 'loosePlans': row.completed = !row.completed; break
    case 'fiveMinuteStarts': row.count++; break
    case 'courses': row.classroom = title; break
    case 'weeklySchedules': row.title = title; break
    case 'timetableSettings': copy.timetableSettings.weeklyStartHour = 8; break
    case 'dailyRecords': row.insight = text(94) + title; row.updatedAt = time(2401 + i); break
    case 'habits': row.trigger = title; break
    case 'habitRecords':
      row.result = row.result === 2 ? 3 : 2
      row.updatedAt = time(2401 + i)
      row.selectedContent = title
      break
  }
  return checkedData(copy)
}
