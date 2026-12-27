import { defineTheme } from '@astryxdesign/core/theme'
import { neutralTheme } from '@astryxdesign/theme-neutral/built'

// Shared by the library controls and Margin's own CSS.
const palette = {
  paper: '#f7f7f2',
  surface: '#fffefa',
  subtle: '#eff1eb',
  ink: '#26343a',
  muted: '#5f6d70',
  accent: '#355a66',
  selection: '#e7eef0',
  inputBorder: '#a4b3b2',
}

export const marginTheme = defineTheme({
  name: 'margin',
  extends: neutralTheme,
  color: { accent: palette.accent, neutralStyle: 'warm' },
  typography: {
    body: { family: 'system-ui', fallbacks: '-apple-system, "Yu Gothic", sans-serif' },
    heading: { family: 'system-ui', fallbacks: '-apple-system, "Yu Gothic", sans-serif' },
  },
  radius: { base: 4, multiplier: 1 },
  motion: { fast: 140, medium: 200, character: 'crisp' },
  tokens: {
    '--color-background-body': palette.paper,
    '--color-background-surface': palette.surface,
    '--color-text-primary': palette.ink,
    '--color-text-secondary': palette.muted,
    '--color-on-accent': '#ffffff',
  },
  localTokens: {
    '--color-page': palette.paper, '--color-outer': '#eceee9',
    '--color-surface': palette.surface, '--color-surface-subtle': palette.subtle,
    '--color-control': palette.surface, '--color-text': palette.ink,
    '--color-text-muted': palette.muted, '--color-text-control': palette.ink,
    '--color-text-cancel': palette.muted, '--color-border-control': '#c7cfcb',
    '--color-border-input': palette.inputBorder, '--color-accent-soft': palette.selection,
    '--color-accent-text': palette.accent, '--color-selected-surface': palette.selection,
    '--color-selected-border': palette.accent, '--color-segment-surface': palette.subtle,
    '--color-segment-border': palette.inputBorder, '--color-input-focus': palette.accent,
    '--color-disabled-surface': palette.subtle, '--color-disabled-text': '#6c787a',
    '--focus-ring-color': palette.accent,
    '--space-card': 'var(--space-4)', '--radius-card': 'var(--radius-medium)',
    '--radius-control': '10px', '--radius-segment': 'var(--radius-small)',
    '--margin-content-width': '760px', '--margin-reading-width': '600px',
    '--margin-scenery-width': '390px',
    '--margin-page-padding': '20px', '--margin-title-size': '26px',
    '--margin-date-size': '30px', '--margin-action-size': '15px',
    '--margin-nav-space': '104px',
  },
  components: {
    button: { base: { minHeight: 'var(--control-height-compact)', fontSize: 'var(--margin-action-size)' } },
    'text-input': { base: { minHeight: 'var(--control-height-input)', fontSize: 'var(--font-size-input)' } },
  },
})
