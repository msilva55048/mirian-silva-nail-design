import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import {installPullToRefresh} from './shared/pullToRefresh'

installPullToRefresh()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

if (window.location.pathname.replace(/\/+$/, '') === '/admin') {
  const mount = document.createElement('div')
  mount.id = 'mirian-ai-admin-mount'
  document.body.appendChild(mount)
  void import('./features/shared/MirianAIAssistantEntry').then(({ default: Entry }) => {
    createRoot(mount).render(
      <StrictMode>
        <Entry />
      </StrictMode>,
    )
  })
}
