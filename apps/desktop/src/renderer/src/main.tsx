import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { LivePreviewWindow } from './pages/Execution/LivePreview'
import './styles/index.css'

const [route, query] = window.location.hash.slice(1).split('?')
const executionId = new URLSearchParams(query).get('execution') ?? undefined

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {route === 'live-preview' ? <LivePreviewWindow executionId={executionId} /> : <App />}
  </React.StrictMode>
)
