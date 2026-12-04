import React from 'react'
import ReactDOM from 'react-dom/client'
import { RouterProvider } from 'react-router-dom'
import { router } from './app/router'
import { ErrorBoundary } from './app/ErrorBoundary'
import { AnalysisSessionProvider } from './features/analysis/AnalysisSession'
import { AuthProvider } from './features/auth/AuthContext'
import { applyTheme, loadClinicSettings } from './services/settings'
import './styles/index.css'
import './styles/clinical.css'
import './features/assistant/assistant.css'

applyTheme(loadClinicSettings().theme)

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <AuthProvider>
        <AnalysisSessionProvider>
          <RouterProvider router={router} />
        </AnalysisSessionProvider>
      </AuthProvider>
    </ErrorBoundary>
  </React.StrictMode>,
)
