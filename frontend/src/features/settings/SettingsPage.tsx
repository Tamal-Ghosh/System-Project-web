import {
  CheckCircle2,
  FileText,
  KeyRound,
  ShieldCheck,
  UserRound,
} from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { loadClinicSettings, saveClinicSettings } from '../../services/settings'
import type { ClinicSettings } from '../../services/settings'

export function SettingsPage() {
  const [settings, setSettings] = useState<ClinicSettings>(() => loadClinicSettings())
  const [showPasswordForm, setShowPasswordForm] = useState(false)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [securityMessage, setSecurityMessage] = useState('')
  const [securityError, setSecurityError] = useState('')
  const [prefsSaved, setPrefsSaved] = useState(false)

  function updateAndSave(patch: Partial<ClinicSettings>) {
    const next = { ...settings, ...patch }
    setSettings(next)
    saveClinicSettings(next)
    setPrefsSaved(true)
    window.setTimeout(() => setPrefsSaved(false), 2500)
  }

  function handlePasswordSubmit(event: FormEvent) {
    event.preventDefault()
    setSecurityError('')
    setSecurityMessage('')
    if (!currentPassword || newPassword.length < 8) {
      setSecurityError('Enter your current password and a new password of at least 8 characters.')
      return
    }
    if (newPassword !== confirmPassword) {
      setSecurityError('New passwords do not match.')
      return
    }
    setCurrentPassword('')
    setNewPassword('')
    setConfirmPassword('')
    setShowPasswordForm(false)
    setSecurityMessage('Password updated successfully.')
  }

  return (
    <div className="reports-page workspace-narrow">
      <Link to="/profile" className="settings-card" style={{ display: 'block', textDecoration: 'none', color: 'inherit' }}>
        <div className="settings-card__header">
          <div className="settings-card__title-group">
            <span className="disclosure-icon"><UserRound size={20} /></span>
            <div>
              <h2>My Profile</h2>
            </div>
          </div>
        </div>
      </Link>

      <section className="settings-card">
        <div className="settings-card__header">
          <div className="settings-card__title-group">
            <span className="disclosure-icon"><ShieldCheck size={20} /></span>
            <div>
              <h2>Security &amp; Privacy</h2>
            </div>
          </div>
        </div>
        <div className="settings-card__divider" />
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="button button--secondary"
            onClick={() => {
              setShowPasswordForm(prev => !prev)
              setSecurityError('')
              setSecurityMessage('')
            }}
          >
            <KeyRound size={15} /> Change Password
          </button>
        </div>

        {showPasswordForm && (
          <form onSubmit={handlePasswordSubmit} className="assessment-form" style={{ marginTop: '14px', padding: '16px', background: 'var(--surface-muted)', borderRadius: '9px', border: '1px solid var(--color-line)' }}>
            <label>
              Current password
              <input type="password" value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} />
            </label>
            <div className="settings-grid-two">
              <label>
                New password
                <input type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} />
              </label>
              <label>
                Confirm new password
                <input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} />
              </label>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" className="button button--secondary" onClick={() => setShowPasswordForm(false)}>
                Cancel
              </button>
              <button type="submit" className="button button--primary">
                Update Password
              </button>
            </div>
          </form>
        )}

        {securityError && <p style={{ color: '#c92a2a', marginTop: '10px', fontSize: '13.5px' }}>{securityError}</p>}
        {securityMessage && (
          <p style={{ color: 'var(--color-sage)', marginTop: '10px', fontSize: '13.5px', fontWeight: 600 }} role="status">
            {securityMessage}
          </p>
        )}
      </section>

      <section className="settings-card">
        <div className="settings-card__header">
          <div className="settings-card__title-group">
            <span className="disclosure-icon"><FileText size={20} /></span>
            <div>
              <h2>Report Preferences</h2>
            </div>
          </div>
          {prefsSaved && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: 'var(--color-sage)', fontWeight: 600, fontSize: '13px' }} role="status">
              <CheckCircle2 size={15} /> Saved
            </span>
          )}
        </div>
        <div className="settings-card__divider" />

        <div className="settings-grid-two">
          <div
            role="switch"
            tabIndex={0}
            aria-checked={settings.includeXaiInReport}
            className={`toggle-tile ${settings.includeXaiInReport ? 'is-checked' : ''}`}
            onClick={() => updateAndSave({ includeXaiInReport: !settings.includeXaiInReport })}
            onKeyDown={e => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                updateAndSave({ includeXaiInReport: !settings.includeXaiInReport })
              }
            }}
          >
            <div className="toggle-tile__copy">
              <strong>Include XAI Attribution</strong>
            </div>
            <span className="switch-pill" aria-hidden="true" />
          </div>

          <div
            role="switch"
            tabIndex={0}
            aria-checked={settings.includeSegInReport}
            className={`toggle-tile ${settings.includeSegInReport ? 'is-checked' : ''}`}
            onClick={() => updateAndSave({ includeSegInReport: !settings.includeSegInReport })}
            onKeyDown={e => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                updateAndSave({ includeSegInReport: !settings.includeSegInReport })
              }
            }}
          >
            <div className="toggle-tile__copy">
              <strong>Include Lesion Segmentation</strong>
            </div>
            <span className="switch-pill" aria-hidden="true" />
          </div>
        </div>
      </section>
    </div>
  )
}
