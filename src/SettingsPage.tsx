import { useState } from 'react'
import AccountSettings, { type SyncControls, type SyncPanel } from './AccountSettings'
import DataBackup from './DataBackup'
import TimetableSettings from './TimetableSettings'
import { type TimetableSettings as Settings } from './TimetableStorage'
import { storageFailureMessage } from './StorageSafety'

type Props = {
  timetableSettings: Settings
  onSaveTimetableSettings: (settings: Settings) => void
  loadError?: string
  syncPanel?: SyncPanel
  settingsVersion: number
} & SyncControls

function SettingsPage({ timetableSettings, onSaveTimetableSettings, loadError = '', syncPanel, settingsVersion, ...controls }: Props) {
  const [weeklyStartError, setWeeklyStartError] = useState('')

  function changeWeeklyStartHour(hour: number) {
    if (loadError) { setWeeklyStartError(loadError); return }
    try {
      onSaveTimetableSettings({ ...timetableSettings, weeklyStartHour: hour })
      setWeeklyStartError('')
    } catch (error) {
      setWeeklyStartError(storageFailureMessage(error))
    }
  }

  return (
    <div className="settings-page">
      <div className="settings-page-heading">
        <h1 className="card-title">設定</h1>
      </div>

      {syncPanel && <AccountSettings panel={syncPanel} controls={controls} />}
      <TimetableSettings key={settingsVersion}
        settings={timetableSettings} onSave={onSaveTimetableSettings} loadError={loadError} />

      <section className="card weekly-start-settings">
        <h2 className="card-title">週間予定</h2>
        <p className="supporting-text">選んだ時刻から24時間分を表示します。</p>
        <div className="form-field weekly-start-field">
          <label className="input-label" htmlFor="weekly-start-hour">週間予定の開始時刻</label>
          <select id="weekly-start-hour" className="entry-input"
            disabled={!!loadError}
            value={timetableSettings.weeklyStartHour ?? 0}
            onChange={(event) => changeWeeklyStartHour(Number(event.target.value))}>
            {Array.from({ length: 24 }, (_, hour) => (
              <option key={hour} value={hour}>{hour}:00</option>
            ))}
          </select>
        </div>
        {(loadError || weeklyStartError) && <p className="weekly-editor-error" role="alert">{loadError || weeklyStartError}</p>}
      </section>

      {!syncPanel && <AccountSettings />}
      <DataBackup syncAvailable={!!syncPanel} />

      <section className="card settings-about">
        <p className="section-label">アプリについて</p>
        <h2 className="card-title">Margin</h2>
        <p className="supporting-text">
          個人用の課題・週間管理PWAです。ホーム画面から起動でき、オフラインでも利用できます。
          {syncPanel ? '記録はこの端末に保存されます。同期を設定すると同じ本人アカウントの端末で共有できます。' : '記録は端末ごとに保存され、別の端末へ自動同期されません。'}
        </p>
      </section>
    </div>
  )
}

export default SettingsPage
