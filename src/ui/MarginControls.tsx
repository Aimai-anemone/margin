import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Button } from '@astryxdesign/core/Button'
import { Theme } from '@astryxdesign/core/theme'
import { marginTheme } from './margin.js'
import '@astryxdesign/core/astryx.css'
import './margin.css'

// Existing screens keep their normalization CSS; no global Astryx reset.
export function MarginTheme({ children }: { children: ReactNode }) {
  return <Theme theme={marginTheme} mode="light">{children}</Theme>
}

type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  children: string
  tone?: 'primary' | 'secondary' | 'ghost' | 'destructive'
}

export function MarginButton({ children, disabled, tone = 'secondary', type = 'button', ...props }: ButtonProps) {
  return <Button {...props} type={type} label={children}
    variant={tone} isDisabled={disabled} size="lg">{children}</Button>
}

type EditorActionsProps = {
  saveLabel?: string
  saveDisabled?: boolean
  onCancel: () => void
} & (
  | { submit: true; onSave?: never }
  | { submit?: false; onSave: () => void }
)

export function EditorActions({
  saveLabel = '保存する', saveDisabled, submit, onSave, onCancel,
}: EditorActionsProps) {
  return (
    <footer className="editor-actions">
      <MarginButton tone="primary" type={submit ? 'submit' : 'button'} onClick={onSave} disabled={saveDisabled}>
        {saveLabel}
      </MarginButton>
      <MarginButton tone="ghost" onClick={onCancel}>やめる</MarginButton>
    </footer>
  )
}

export function DetailCloseButton({ onClose }: { onClose: () => void }) {
  return <button className="detail-close-button" type="button" onClick={onClose}>閉じる</button>
}

type DeleteButtonProps = {
  children: string
  onClick: () => void
  className?: string
}

export function DeleteButton({ children, onClick, className }: DeleteButtonProps) {
  return (
    <button className={className ? `delete-task-button ${className}` : 'delete-task-button'} type="button" onClick={onClick}>
      {children}
    </button>
  )
}

export function StorageError({ message }: { message?: string }) {
  return message ? <p className="storage-message" role="alert">{message}</p> : null
}

export { TextInput as MarginTextInput } from '@astryxdesign/core/TextInput'
