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

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  children: ReactNode
  tone?: 'primary' | 'secondary' | 'ghost' | 'destructive'
}

export function MarginButton({ children, disabled, tone = 'secondary', ...props }: Props) {
  return <Button {...props} label={typeof children === 'string' ? children : '操作'}
    variant={tone} isDisabled={disabled} size="lg">{children}</Button>
}

export { TextInput as MarginTextInput } from '@astryxdesign/core/TextInput'
