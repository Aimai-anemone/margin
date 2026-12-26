import { defineTheme } from '@astryxdesign/core/theme'
import { neutralTheme } from '@astryxdesign/theme-neutral/built'

// A quiet paper surface, blue-grey actions, and the existing scenery's warmth.
export const marginTheme = defineTheme({
  name: 'margin',
  extends: neutralTheme,
  color: { accent: '#355a66', neutralStyle: 'warm' },
  typography: {
    body: { family: 'system-ui', fallbacks: '-apple-system, "Yu Gothic", sans-serif' },
    heading: { family: 'system-ui', fallbacks: '-apple-system, "Yu Gothic", sans-serif' },
  },
  radius: { base: 4, multiplier: 1 },
  motion: { fast: 140, medium: 200, character: 'crisp' },
  tokens: {
    '--color-background-body': '#f7f7f2',
    '--color-background-surface': '#fffefa',
    '--color-text-primary': '#26343a',
    '--color-text-secondary': '#5f6d70',
    '--color-on-accent': '#ffffff',
  },
  localTokens: {
    '--color-page': '#f7f7f2', '--color-outer': '#eceee9',
    '--color-surface': '#fffefa', '--color-surface-subtle': '#eff1eb',
    '--color-control': '#fffefa', '--color-text': '#26343a',
    '--color-text-muted': '#5f6d70', '--color-text-control': '#26343a',
    '--color-text-cancel': '#5f6d70', '--color-border-control': '#c7cfcb',
    '--color-border-input': '#a4b3b2', '--color-accent-soft': '#e7eef0',
    '--color-accent-text': '#355a66', '--color-selected-surface': '#e7eef0',
    '--color-selected-border': '#355a66', '--color-segment-surface': '#eff1eb',
    '--color-segment-border': '#a4b3b2', '--color-input-focus': '#355a66',
    '--color-disabled-surface': '#eff1eb', '--color-disabled-text': '#6c787a',
    '--space-card': '16px', '--radius-card': '12px', '--radius-control': '10px',
    '--radius-segment': '8px', '--focus-ring-color': '#355a66',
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
