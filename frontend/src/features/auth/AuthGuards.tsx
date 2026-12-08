import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { useAuth } from './AuthContext'

function AuthLoadingScreen() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-[#f5f8fb] text-[#14243b]">
      <Loader2 className="animate-spin text-[#008579]" size={28} />
      <p className="text-sm text-[#5a6d86]">Verifying clinician session…</p>
    </div>
  )
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, hasCachedSession, loading } = useAuth()
  const location = useLocation()

  if (loading) return <AuthLoadingScreen />
  if (!user && !hasCachedSession) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />
  }
  return <>{children}</>
}

export function PublicOnlyRoute({ children }: { children: ReactNode }) {
  const { user, hasCachedSession, loading } = useAuth()

  if (loading) return <AuthLoadingScreen />
  if (user || hasCachedSession) {
    return <Navigate to="/dashboard" replace />
  }
  return <>{children}</>
}
