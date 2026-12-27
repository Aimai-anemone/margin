import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../src/index.css'
import DesignSystem from './DesignSystemPage'

if (!import.meta.env.DEV) throw new Error('Development only')

createRoot(document.getElementById('root')!).render(<StrictMode><DesignSystem /></StrictMode>)
