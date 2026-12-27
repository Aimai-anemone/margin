// Margin's development-only component library.
import { useEffect, useState } from 'react'
import {
  DeleteButton, DetailCloseButton, EditorActions, MarginButton, MarginTextInput,
  MarginTheme, StorageError,
} from '../src/ui/MarginControls'
import { MarginField } from '../src/ui/MarginField'
import { TaskFormatField } from '../src/TaskFormatField'
import '../src/App.css'
import '../src/ui/MarginPolish.css'
import '../src/ui/Responsive.css'
import './design-system.css'

const sections = {
  colors: '配色',
  type: '文字',
  scale: '寸法と動き',
  buttons: 'ボタン',
  fields: '入力フォーム',
  messages: 'メッセージ',
}
const palette = [
  ['page', '画面背景'], ['surface', 'カード'], ['surface-subtle', '補助背景'],
  ['accent-soft', '選択中'], ['border-input', '入力欄の枠'], ['text-muted', '補足の文字'],
  ['text', '本文'], ['accent-text', '操作の文字'], ['accent', '主な操作'],
  ['error-text', 'エラーの文字'], ['error-surface', 'エラー背景'], ['notice-surface', '注意の背景'],
]
const typography = [
  ['日付', 'margin-date-size', '12月26日 土曜日', 'semibold'],
  ['ページ見出し', 'margin-title-size', '一日の終わり', 'bold'],
  ['カード見出し', 'font-size-title', '次の課題', 'semibold'],
  ['入力', 'font-size-input', '心理学のレポート', ''],
  ['操作', 'margin-action-size', '変更を保存する', 'action'],
  ['ラベル', 'font-size-label', '最初の入口', 'semibold'],
  ['本文', 'font-size-body', '資料を開いて、見出しをひとつ書く。', ''],
  ['補助文', 'font-size-support', '予定の色を選んでください。', ''],
  ['注釈', 'font-size-caption', '締切は未設定です', 'medium'],
]
const sizes = [
  ['余白', 'space', ['1', '2', '3', '4', '5', '6', '7']],
  ['角丸', 'radius', ['small', 'control', 'medium', 'large']],
  ['操作の高さ', 'control-height', ['compact', '', 'input']],
] as const
const durations = [['feedback', '行の反応'], ['navigation', 'ナビゲーション'], ['medium', '標準']]

function Measurement({ name }: { name?: string }) {
  const [value, setValue] = useState('')
  return <code ref={node => {
    if (!node) return
    if (name) {
      setValue(getComputedStyle(node).getPropertyValue('--' + name).trim())
    } else if (node.previousElementSibling) {
      const style = getComputedStyle(node.previousElementSibling)
      setValue(style.fontSize + ' / ' + style.fontWeight)
    }
  }}>{value}</code>
}

// Resolve light-dark() and color-mix() in the active Margin theme before showing a colour.
function readColor(node: HTMLElement) {
  const ctx = document.createElement('canvas').getContext('2d')
  const color = getComputedStyle(node).backgroundColor
  if (!ctx) return color
  ctx.fillStyle = color
  ctx.fillRect(0, 0, 1, 1)
  const rgb = ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)
  return '#' + Array.from(rgb, n => n.toString(16).padStart(2, '0')).join('').toUpperCase()
}

function Swatch({ name, label }: { name: string; label: string }) {
  const [hex, setHex] = useState('')
  const [expanded, setExpanded] = useState(false)
  return (
    <li>
      <button type="button" aria-pressed={expanded} onClick={() => setExpanded(!expanded)}>
        <i aria-hidden="true" style={{ backgroundColor: `var(--color-${name})` }}
          ref={node => { if (node) setHex(readColor(node)) }} />
        <strong>{label}</strong>
        <code>{expanded ? '--color-' + name : hex}</code>
      </button>
    </li>
  )
}

function Colors() {
  return (
    <section aria-labelledby="colors-heading">
      <h2 id="colors-heading">配色</h2>
      <p>色見本を押すと、色の値とCSS変数名を切り替えられます。</p>
      <ul className="ds-swatches">
        {palette.map(([name, label]) => <Swatch key={name} name={name} label={label} />)}
      </ul>
    </section>
  )
}

function Typography() {
  return (
    <section aria-labelledby="type-heading">
      <h2 id="type-heading">文字</h2>
      <p>用途ごとの表示例と、ブラウザーが適用した文字サイズ・太さです。</p>
      <ul className="ds-list">
        {typography.map(([label, key, sample, weight]) => (
          <li key={label}>
            <strong>{label}</strong>
            <p style={{ fontSize: `var(--${key})`, fontWeight: weight ? `var(--font-weight-${weight})` : 'normal' }}>{sample}</p>
            <Measurement />
          </li>
        ))}
      </ul>
    </section>
  )
}

function Scale() {
  const [active, setActive] = useState(false)
  return (
    <section aria-labelledby="scale-heading">
      <h2 id="scale-heading">寸法と動き</h2>
      <p>長さや角丸は実際の寸法です。動きは端末の「視差効果を減らす」設定に従います。</p>
      <section className="ds-scale">
        {sizes.map(([title, base, keys]) => (
          <section key={base} className={`ds-${base}`}>
            <h3>{title}</h3>
            <ul>
              {keys.map(key => {
                const name = key ? base + '-' + key : base
                const size = `var(--${name})`
                return (
                  <li key={name} title={'--' + name}>
                    <i aria-hidden="true" style={base === 'space' ? { width: size }
                      : base === 'radius' ? { borderRadius: size } : { height: size }} />
                    <code>{key || '標準'}</code>
                    <Measurement name={name} />
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
        <section>
          <h3>動き</h3>
          <ul>
            {durations.map(([key, label]) => (
              <li key={key}>
                <i className="ds-motion" style={{ transitionDuration: `var(--duration-${key})`,
                  backgroundColor: active ? 'var(--color-accent)' : 'var(--color-accent-soft)' }} />
                {label}<Measurement name={'duration-' + key} />
              </li>
            ))}
          </ul>
          <MarginButton onClick={() => setActive(!active)}>色の変化を試す</MarginButton>
        </section>
      </section>
    </section>
  )
}

const buttonExamples = [
  ['primary', '主な操作', '保存する'],
  ['secondary', '補助の操作', '編集する'],
  ['ghost', 'キャンセル', 'やめる'],
  ['destructive', '取り消せない操作', '削除する'],
] as const

function Buttons() {
  const [message, setMessage] = useState('')
  const [disabled, setDisabled] = useState(false)
  return (
    <section aria-labelledby="buttons-heading">
      <h2 id="buttons-heading">ボタン</h2>
      <p>クリックやタップ、Tabキーでの移動を試せます。削除を押してもデータは消えません。</p>
      <label className="ds-switch">
        <input type="checkbox" checked={disabled} onChange={e => setDisabled(e.target.checked)} />
        基本ボタンを無効にする
      </label>
      <ul className="ds-buttons">
        {buttonExamples.map(([tone, label, text]) => (
          <li key={tone}>
            <strong>{label}<code>{tone}</code></strong>
            <MarginButton tone={tone} disabled={disabled} onClick={() => setMessage(label + 'を押しました。')}>
              {text}
            </MarginButton>
          </li>
        ))}
        <li className="tasks-list-section">
          <strong>詳細を閉じる<code>DetailCloseButton</code></strong>
          <DetailCloseButton onClose={() => setMessage('「閉じる」を押しました。')} />
        </li>
        <li className="tasks-list-section">
          <strong>課題の削除<code>DeleteButton</code></strong>
          <DeleteButton onClick={() => setMessage('削除操作を確認しました。実際のデータは変わりません。')}>削除する</DeleteButton>
        </li>
      </ul>
      <p role="status" className="ds-result">{message || '押したボタンの動作をここに表示します。'}</p>
    </section>
  )
}

const initialDraft = { title: '心理学のレポート', format: 'レポート', deadline: '', time: '09:00', memo: '', entry: '資料を開く' }

function Fields() {
  const [draft, setDraft] = useState(initialDraft)
  const [saved, setSaved] = useState(initialDraft)
  const [message, setMessage] = useState('')
  const change = (field: keyof typeof draft) => (value: string) => {
    setDraft(current => ({ ...current, [field]: value }))
    setMessage('')
  }
  return (
    <section aria-labelledby="fields-heading">
      <h2 id="fields-heading">入力フォーム</h2>
      <p>「保存する」はこのページ内だけで有効です。「やめる」で最後に保存した内容に戻ります。</p>
      <form className="ds-form" autoComplete="off" onSubmit={event => {
        event.preventDefault()
        if (!draft.title.trim()) return
        setSaved(draft)
        setMessage('「' + draft.title.trim() + '」を一時保存しました。')
      }}>
        <section className="form-field">
          <MarginField id="demo-title" type="text" label="課題名" value={draft.title}
            hint="空欄にすると保存ボタンが無効になります。" onValueChange={change('title')} />
        </section>
        <section className="form-field">
          <TaskFormatField id="demo-format" label="課題の形式" value={draft.format} onValueChange={change('format')} />
        </section>
        <section className="form-field">
          <MarginField id="demo-date" label="締切" type="datetime-local" value={draft.deadline} onValueChange={change('deadline')} />
        </section>
        <section className="form-field">
          <MarginField id="demo-time" label="開始時刻" type="time" step="900" value={draft.time} onValueChange={change('time')} />
        </section>
        <MarginTextInput label="今日の入口" id="demo-entry" size="lg" value={draft.entry} onChange={change('entry')} />
        <section className="form-field">
          <MarginField as="textarea" id="demo-memo" label="メモ（任意）" rows={3}
            placeholder="例：図書館で参考文献を探す" value={draft.memo} onValueChange={change('memo')} />
        </section>
        <EditorActions submit saveDisabled={!draft.title.trim()} onCancel={() => {
          setDraft(saved)
          setMessage('編集前の内容に戻しました。')
        }} />
        <output className="ds-result">{message}</output>
      </form>
    </section>
  )
}

function Messages() {
  const [failed, setFailed] = useState(false)
  return (
    <section aria-labelledby="messages-heading">
      <h2 id="messages-heading">メッセージ</h2>
      <p>通知と注意文、入力内容を残したまま表示するエラーの例です。</p>
      <section className="ds-messages">
        <h3>操作の完了</h3>
        <p className="five-minute-entry-message" role="status">今日の入口を変更しました。</p>
        <h3>注意</h3>
        <p className="card end-of-day-date-notice">日付が変わりました。内容を確認するため、一日の終わりを開き直してください。</p>
        <h3>保存エラー</h3>
        <MarginButton onClick={() => setFailed(!failed)}>{failed ? 'エラーを消す' : 'エラーを表示する'}</MarginButton>
        <StorageError message={failed ? '保存できませんでした。入力内容を残したまま、端末の空き容量をご確認ください。' : ''} />
      </section>
    </section>
  )
}

function currentSection() {
  const key = location.hash.slice(1)
  return Object.hasOwn(sections, key) ? key : 'colors'
}

export default function DesignSystem() {
  const [current, setCurrent] = useState(currentSection)
  useEffect(() => {
    const navigate = () => setCurrent(currentSection())
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])
  return (
    <MarginTheme>
      <article className="app ds">
        <header className="ds-header">
          <strong><img alt="" src="../apple-touch-icon-window.png" />Margin</strong>
          <small>開発用</small>
          <a href="./ui-review.html?case=full" target="_blank" rel="noopener">仮データ画面へ ↗</a>
        </header>
        <header className="ds-title">
          <h1>デザインシステム</h1>
          <p>入力内容は保存されず、再読み込みで元に戻ります。</p>
          <img src="../scenery/08-morning-desk.webp" alt="" />
        </header>
        <nav aria-label="確認項目">
          {Object.entries(sections).map(([key, title]) => (
            <a key={key} href={'#' + key} aria-current={current === key ? 'page' : undefined}>{title}</a>
          ))}
        </nav>
        <section className="ds-content">
          {current === 'colors' && <Colors />}
          {current === 'type' && <Typography />}
          {current === 'scale' && <Scale />}
          {current === 'buttons' && <Buttons />}
          <section hidden={current !== 'fields'}><Fields /></section>
          {current === 'messages' && <Messages />}
        </section>
      </article>
    </MarginTheme>
  )
}
