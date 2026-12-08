import { useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate, Link } from 'react-router-dom'
import { Activity, ChevronLeft, LogOut, Menu, X } from 'lucide-react'
import { navigation } from './navigation'
import { ProfileLink } from '../components/ui/ProfileLink'
import { FloatingAssistant } from '../features/assistant/FloatingAssistant'
import { useAuth } from '../features/auth/AuthContext'
import { preloadAssessments } from '../services/assessments'

export function AppShell() {
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [confirmSignOut, setConfirmSignOut] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const location = useLocation()
  const navigate = useNavigate()
  const { logout } = useAuth()
  const mobileToggle = useRef<HTMLButtonElement>(null)
  const drawer = useRef<HTMLElement>(null)
  const current = navigation.find(item => location.pathname.startsWith(item.to))?.label ?? (location.pathname.startsWith('/cases/') ? 'Analysis' : 'Workspace')

  async function handleSignOut() {
    if (signingOut) return
    setSigningOut(true)
    try {
      try { sessionStorage.removeItem('dermascope_active_session_v1') } catch { /* Ignore */ }
      await logout()
      setConfirmSignOut(false)
      navigate('/login', { replace: true })
    } finally {
      setSigningOut(false)
    }
  }

  useEffect(() => {
    void preloadAssessments()
  }, [])

  useEffect(() => {
    setMobileOpen(false)
    document.title = `${current} · DermaScope`
  }, [location.pathname, current])
  useEffect(() => {
    const media = window.matchMedia('(min-width: 701px)')
    const closeOnDesktop = () => { if (media.matches) setMobileOpen(false) }
    media.addEventListener('change', closeOnDesktop)
    return () => media.removeEventListener('change', closeOnDesktop)
  }, [])
  useEffect(() => {
    if (!mobileOpen) return
    const oldOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    drawer.current?.querySelector<HTMLButtonElement>('button')?.focus()
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setMobileOpen(false)
      if (event.key === 'Tab') {
        const nodes = Array.from(drawer.current?.querySelectorAll<HTMLElement>('a, button') ?? []).filter(node => node.getClientRects().length > 0)
        if (!nodes?.length) return
        const first = nodes[0], last = nodes[nodes.length - 1]
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = oldOverflow
      document.removeEventListener('keydown', onKey)
      mobileToggle.current?.focus()
    }
  }, [mobileOpen])

  return <div className={`app-shell ${collapsed ? 'is-collapsed' : ''} ${mobileOpen ? 'is-mobile-open' : ''}`}>
    <a href="#main-content" className="skip-link">Skip to content</a>
    {mobileOpen && <div className="sidebar-backdrop" onClick={() => setMobileOpen(false)} />}
    <aside ref={drawer} className="sidebar" aria-label="Primary navigation" role={mobileOpen ? 'dialog' : undefined} aria-modal={mobileOpen || undefined}>
      <Link to="/dashboard" className="brand" aria-label="DermaScope dashboard"><span className="brand-mark"><Activity size={23} strokeWidth={1.8} /></span><span className="sidebar-label">DermaScope<span className="brand-subtitle">CLINICIAN WORKSPACE</span></span></Link>
      <button className="mobile-close icon-button" onClick={() => setMobileOpen(false)} aria-label="Close navigation"><X size={20} /></button>
      <nav className="navigation">
        {['Workspace', 'Project'].map(section => <div className="nav-group" key={section}>
          <div className="nav-caption sidebar-label">{section}</div>
          {navigation.filter(item => item.section === section).map(({ to, label, icon: Icon }) => <NavLink key={to} to={to} className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`} title={label}><Icon size={19} strokeWidth={1.7} aria-hidden="true" /><span className="sidebar-label">{label}</span></NavLink>)}
          {section === 'Project' && <button type="button" className="nav-link" onClick={() => setConfirmSignOut(true)} title="Sign Out"><LogOut size={19} strokeWidth={1.7} aria-hidden="true" /><span className="sidebar-label">Sign Out</span></button>}
        </div>)}
      </nav>
      <div className="sidebar-bottom"><button className="collapse-button" onClick={() => setCollapsed(value => !value)} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed}><ChevronLeft size={18} className={collapsed ? 'rotate-icon' : ''} /><span className="sidebar-label">Collapse sidebar</span></button></div>
    </aside>
    <div className="app-main" inert={mobileOpen}>
      <header className="topbar"><div className="topbar-context"><button ref={mobileToggle} className="icon-button mobile-toggle" onClick={() => setMobileOpen(true)} aria-label="Open navigation" aria-expanded={mobileOpen}><Menu size={21} /></button><h1 className="dashboard-title">{current === 'Analysis' ? 'Advanced analysis' : current}</h1></div><ProfileLink /></header>
      <main id="main-content" tabIndex={-1}><Outlet /></main>
      <FloatingAssistant />
    </div>
    {confirmSignOut && (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="signout-dialog-title"
        onClick={() => { if (!signingOut) setConfirmSignOut(false) }}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 1000,
          background: 'rgba(15, 23, 42, 0.45)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '16px',
        }}
      >
        <div
          onClick={e => e.stopPropagation()}
          style={{
            width: 'min(400px, 100%)',
            background: '#ffffff',
            borderRadius: '12px',
            border: '1px solid #e2e8f0',
            boxShadow: '0 20px 45px rgba(15, 23, 42, 0.18)',
            padding: '22px 24px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '10px' }}>
            <span style={{ width: 38, height: 38, borderRadius: '10px', background: '#fff1f2', color: '#c92a2a', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
              <LogOut size={19} />
            </span>
            <h2 id="signout-dialog-title" style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: '#0f172a' }}>
              Sign out of DermaScope?
            </h2>
          </div>
          <p style={{ margin: '0 0 18px', fontSize: '13.5px', color: '#475569', lineHeight: 1.55 }}>
            You will need to sign in again to access your clinical workspace.
          </p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
            <button
              type="button"
              className="button button--secondary"
              disabled={signingOut}
              onClick={() => setConfirmSignOut(false)}
              style={{ padding: '8px 16px' }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="button button--primary"
              disabled={signingOut}
              onClick={handleSignOut}
              style={{ padding: '8px 16px', background: '#c92a2a', borderColor: '#c92a2a' }}
            >
              {signingOut ? 'Signing out…' : 'Sign Out'}
            </button>
          </div>
        </div>
      </div>
    )}
  </div>
}
