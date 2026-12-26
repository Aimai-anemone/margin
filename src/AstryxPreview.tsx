import { useState } from 'react'
import { Button } from '@astryxdesign/core/Button'
import { TextInput } from '@astryxdesign/core/TextInput'
import { Selector } from '@astryxdesign/core/Selector'
import { VStack } from '@astryxdesign/core/VStack'
import { Theme } from '@astryxdesign/core/theme'
import { neutralTheme } from '@astryxdesign/theme-neutral/built'
import '@astryxdesign/core/reset.css'
import '@astryxdesign/core/astryx.css'
import '@astryxdesign/theme-neutral/theme.css'

export default function AstryxPreview() {
  const [title, setTitle] = useState('')
  const [timing, setTiming] = useState('今日')
  const [message, setMessage] = useState('')

  return (
    <Theme theme={neutralTheme} mode="light">
      <VStack as="main" gap={5} padding={5} maxWidth="var(--content-max-width, 32rem)"
        style={{ marginInline: 'auto', fontFamily: 'system-ui, sans-serif' }}>
        <h1>Margin / UI確認</h1>
        <p>Astryxの部品を試せます。入力は保存されません。</p>
        <TextInput label="課題名" value={title} onChange={setTitle}
          placeholder="レポートの構成を考える" size="lg" />
        <Selector label="取り組む日" value={timing} onChange={setTiming}
          options={['今日', '明日', '今週']} size="lg" presentation="adaptive" />
        <Button label="入力内容を確認" variant="primary" size="lg"
          onClick={() => setMessage(`${title.trim() || '未入力'} / ${timing}`)} />
        <p role="status">{message}</p>
        <a href={import.meta.env.BASE_URL}>Marginに戻る</a>
      </VStack>
    </Theme>
  )
}
