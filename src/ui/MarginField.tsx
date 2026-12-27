import type { ChangeEvent, ComponentPropsWithRef } from 'react'

type NativeProps<Tag extends 'input' | 'select' | 'textarea'> =
  Omit<ComponentPropsWithRef<Tag>, 'id' | 'value' | 'defaultValue' | 'onChange'>

type FieldProps = {
  id: string
  label: string
  value: string | number
  onValueChange: (value: string) => void
  hint?: string
} & (
  | ({ as?: 'input'; type?: 'text' | 'time' | 'datetime-local' } & NativeProps<'input'>)
  | ({ as: 'select' } & NativeProps<'select'>)
  | ({ as: 'textarea' } & NativeProps<'textarea'>)
)

// Keep the native picker, focus target and label association together.
export function MarginField({ id, label, value, onValueChange, hint, className, ...control }: FieldProps) {
  const common = {
    id,
    value,
    className: className ? `entry-input ${className}` : 'entry-input',
    'aria-describedby': [control['aria-describedby'], hint && `${id}-hint`].filter(Boolean).join(' ') || undefined,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      onValueChange(event.currentTarget.value),
  }

  function renderControl() {
    if (control.as === 'select') {
      const { as: Select, ...props } = control
      return <Select {...props} {...common} />
    }
    if (control.as === 'textarea') {
      const { as: Textarea, ...props } = control
      return <Textarea {...props} {...common} />
    }
    const { as: Input = 'input', ...props } = control
    return <Input {...props} {...common} />
  }

  return (
    <>
      <label className="input-label" htmlFor={id}>{label}</label>
      {renderControl()}
      {hint && <p className="supporting-text" id={`${id}-hint`}>{hint}</p>}
    </>
  )
}
