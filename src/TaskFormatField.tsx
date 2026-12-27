import { MarginField } from './ui/MarginField'

const formats = ['Word', 'PDFを読む', '学校のWebシステム', '紙', 'その他']

type TaskFormatFieldProps = {
  id: string
  label: string
  value: string
  onValueChange: (value: string) => void
}

export function TaskFormatField(props: TaskFormatFieldProps) {
  return (
    <MarginField as="select" {...props}>
      {!formats.includes(props.value) && (
        <option value={props.value}>{props.value || '未設定'}</option>
      )}
      {formats.map(format => <option key={format} value={format}>{format}</option>)}
    </MarginField>
  )
}
