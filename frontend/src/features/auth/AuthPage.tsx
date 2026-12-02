import { useState, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  Activity,
  AlertCircle,
  BadgeCheck,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Phone,
  UserRound,
} from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { useAuth } from './AuthContext'
import {
  loginDoctor,
  mapAuthError,
  registerDoctor,
  resetDoctorPassword,
} from './doctorProfileService'

type AuthMode = 'signin' | 'register'

export function AuthPage({ initialMode = 'signin' }: { initialMode?: AuthMode }) {
  const navigate = useNavigate()
  const location = useLocation()
  const { isConfigured, setProfileState } = useAuth()

  const [mode, setMode] = useState<AuthMode>(initialMode)
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  // Sign In state
  const [loginEmail, setLoginEmail] = useState('')
  const [loginPassword, setLoginPassword] = useState('')

  // Register state
  const [doctorName, setDoctorName] = useState('')
  const [registrationNo, setRegistrationNo] = useState('')
  const [phone, setPhone] = useState('')
  const [registerEmail, setRegisterEmail] = useState('')
  const [registerPassword, setRegisterPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')

  const redirectTo = (location.state as { from?: string } | null)?.from || '/dashboard'

  function switchMode(nextMode: AuthMode) {
    setMode(nextMode)
    setError('')
    setNotice('')
  }

  async function handleSignIn(event: FormEvent) {
    event.preventDefault()
    setError('')
    setNotice('')
    setSubmitting(true)
    try {
      await loginDoctor(loginEmail, loginPassword)
      navigate(redirectTo, { replace: true })
    } catch (err) {
      setError(mapAuthError(err))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleRegister(event: FormEvent) {
    event.preventDefault()
    setError('')
    setNotice('')

    if (registerPassword !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }
    if (registerPassword.length < 6) {
      setError('Password must be at least 6 characters.')
      return
    }

    setSubmitting(true)
    try {
      const createdProfile = await registerDoctor({
        doctorName,
        registrationNo,
        phone,
        email: registerEmail,
        password: registerPassword,
      })
      setProfileState(createdProfile)
      navigate('/profile', { replace: true })
    } catch (err) {
      setError(mapAuthError(err))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleForgotPassword() {
    setError('')
    setNotice('')
    if (!loginEmail.trim()) {
      setError('Enter your email address above first so we can send a password reset link.')
      return
    }
    setSubmitting(true)
    try {
      await resetDoctorPassword(loginEmail)
      setNotice('Password reset email sent. Please check your inbox.')
    } catch (err) {
      setError(mapAuthError(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="min-h-screen bg-[#f5f8fb] flex flex-col justify-center py-10 px-4 sm:px-6">
      <div className="max-w-xl w-full mx-auto space-y-4">
        {/* Top Brand Banner */}
        <section className="rounded-2xl bg-[#008579] text-white px-6 py-5 shadow-sm flex items-center gap-3.5">
          <span className="w-10 h-10 rounded-xl bg-white/15 border border-white/25 grid place-items-center shrink-0">
            <Activity size={22} strokeWidth={1.9} />
          </span>
          <div>
            <div className="text-xl font-semibold tracking-tight leading-tight">DermaScope</div>
            <div className="text-[11px] uppercase tracking-[0.16em] text-white/80">
              Clinician Workspace
            </div>
          </div>
        </section>

        {/* Auth Card */}
        <section className="rounded-2xl bg-white border border-[#e0e8f0] p-6 sm:p-8 shadow-sm">
          {/* Mode Tabs */}
          <div
            className="inline-flex p-1 rounded-lg bg-[#f5f8fb] border border-[#e0e8f0] mb-6 w-full sm:w-auto"
            role="tablist"
            aria-label="Authentication mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signin'}
              onClick={() => switchMode('signin')}
              className={`flex-1 sm:flex-none px-5 py-2 rounded-md text-sm font-medium transition ${
                mode === 'signin'
                  ? 'bg-white text-[#006e64] shadow-xs border border-[#e0e8f0]'
                  : 'text-[#5a6d86] hover:text-[#14243b]'
              }`}
            >
              Sign In / Login
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              onClick={() => switchMode('register')}
              className={`flex-1 sm:flex-none px-5 py-2 rounded-md text-sm font-medium transition ${
                mode === 'register'
                  ? 'bg-white text-[#006e64] shadow-xs border border-[#e0e8f0]'
                  : 'text-[#5a6d86] hover:text-[#14243b]'
              }`}
            >
              Register Doctor
            </button>
          </div>

          {!isConfigured && (
            <div className="mb-5 rounded-lg border border-[#ead5a7] bg-[#fff7e7] p-3.5 text-xs text-[#825b16] flex items-start gap-2.5">
              <AlertCircle size={16} className="shrink-0 mt-0.5" />
              <div>
                <strong>Firebase config missing:</strong> Add your <code>VITE_FIREBASE_*</code>{' '}
                values in <code>frontend/.env</code> (see <code>frontend/.env.example</code>) and
                restart Vite to enable live login &amp; registration.
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mb-5 rounded-lg border border-[#f1c7cc] bg-[#fdf2f3] p-3.5 text-sm text-[#a32f3d] flex items-start gap-2.5"
            >
              <AlertCircle size={17} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="mb-5 rounded-lg border border-[#c7dfce] bg-[#ecf6ef] p-3.5 text-sm text-[#316047] flex items-start gap-2.5"
            >
              <CheckCircle2 size={17} className="shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
          )}

          {mode === 'signin' ? (
            <form onSubmit={handleSignIn} className="space-y-5">
              <div>
                <h2 className="text-2xl font-semibold text-[#14243b]">Welcome back, Doctor</h2>
              </div>

              <div>
                <label htmlFor="login-email" className="block text-sm font-medium text-[#14243b] mb-1.5">
                  Email Address
                </label>
                <div className="search-field">
                  <Mail size={16} />
                  <input
                    id="login-email"
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="doctor@hospital.org"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="login-password" className="block text-sm font-medium text-[#14243b]">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={handleForgotPassword}
                    className="text-xs text-[#008579] hover:underline bg-transparent border-0 p-0"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="search-field">
                  <Lock size={16} />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="text-[#5a6d86] hover:text-[#14243b] bg-transparent border-0 p-1"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <Button
                type="submit"
                variant="primary"
                disabled={submitting || !isConfigured}
                className="w-full"
              >
                {submitting ? 'Signing in…' : 'Sign In'}
              </Button>

              <p className="text-center text-sm text-[#5a6d86]">
                New clinician?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="text-[#008579] font-medium hover:underline bg-transparent border-0 p-0"
                >
                  Create a doctor account
                </button>
              </p>
            </form>
          ) : (
            <form onSubmit={handleRegister} className="space-y-4">
              <div>
                <h2 className="text-2xl font-semibold text-[#14243b]">Doctor Registration</h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="reg-doctor-name"
                    className="block text-sm font-medium text-[#14243b] mb-1.5"
                  >
                    Doctor Name
                  </label>
                  <div className="search-field">
                    <UserRound size={16} />
                    <input
                      id="reg-doctor-name"
                      type="text"
                      required
                      placeholder="Dr. Ayesha Rahman"
                      value={doctorName}
                      onChange={(e) => setDoctorName(e.target.value)}
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="reg-number"
                    className="block text-sm font-medium text-[#14243b] mb-1.5"
                  >
                    Registration No
                  </label>
                  <div className="search-field">
                    <BadgeCheck size={16} />
                    <input
                      id="reg-number"
                      type="text"
                      required
                      placeholder="e.g. BMDC-A-48291"
                      value={registrationNo}
                      onChange={(e) => setRegistrationNo(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="reg-phone" className="block text-sm font-medium text-[#14243b] mb-1.5">
                    Phone Number
                  </label>
                  <div className="search-field">
                    <Phone size={16} />
                    <input
                      id="reg-phone"
                      type="tel"
                      required
                      autoComplete="tel"
                      placeholder="+880 1711-000000"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="reg-email" className="block text-sm font-medium text-[#14243b] mb-1.5">
                    Email Address
                  </label>
                  <div className="search-field">
                    <Mail size={16} />
                    <input
                      id="reg-email"
                      type="email"
                      required
                      autoComplete="email"
                      placeholder="doctor@hospital.org"
                      value={registerEmail}
                      onChange={(e) => setRegisterEmail(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="reg-password"
                    className="block text-sm font-medium text-[#14243b] mb-1.5"
                  >
                    Password
                  </label>
                  <div className="search-field">
                    <Lock size={16} />
                    <input
                      id="reg-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete="new-password"
                      placeholder="Min 6 characters"
                      value={registerPassword}
                      onChange={(e) => setRegisterPassword(e.target.value)}
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="reg-confirm-password"
                    className="block text-sm font-medium text-[#14243b] mb-1.5"
                  >
                    Confirm Password
                  </label>
                  <div className="search-field">
                    <Lock size={16} />
                    <input
                      id="reg-confirm-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete="new-password"
                      placeholder="Re-enter password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="text-[#5a6d86] hover:text-[#14243b] bg-transparent border-0 p-1"
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>
              </div>

              <Button
                type="submit"
                variant="primary"
                disabled={submitting || !isConfigured}
                className="w-full mt-2"
              >
                {submitting ? 'Creating Doctor Account…' : 'Register & Continue'}
              </Button>

              <p className="text-center text-sm text-[#5a6d86]">
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className="text-[#008579] font-medium hover:underline bg-transparent border-0 p-0"
                >
                  Sign in here
                </button>
              </p>
            </form>
          )}
        </section>
      </div>
    </div>
  )
}
