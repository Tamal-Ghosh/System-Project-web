import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { onAuthStateChanged, type User } from 'firebase/auth'
import { auth, isFirebaseConfigured } from '../../services/firebase'
import { fetchDoctorProfile, logoutDoctor } from './doctorProfileService'
import type { DoctorProfile } from './types'

const AUTH_CACHE_KEY = 'dermascope_auth_cache_v1'

interface CachedAuth {
  uid: string
  email: string
  displayName: string
  profile: DoctorProfile | null
}

function readCachedAuth(): CachedAuth | null {
  try {
    const raw = localStorage.getItem(AUTH_CACHE_KEY)
    return raw ? (JSON.parse(raw) as CachedAuth) : null
  } catch {
    return null
  }
}

function writeCachedAuth(next: CachedAuth | null) {
  try {
    if (next) localStorage.setItem(AUTH_CACHE_KEY, JSON.stringify(next))
    else localStorage.removeItem(AUTH_CACHE_KEY)
  } catch { /* Ignore */ }
}

interface AuthContextValue {
  user: User | null
  hasCachedSession: boolean
  profile: DoctorProfile | null
  loading: boolean
  isConfigured: boolean
  refreshProfile: () => Promise<void>
  setProfileState: (next: DoctorProfile | null) => void
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const initialCache = readCachedAuth()
  const [user, setUser] = useState<User | null>(() => auth?.currentUser ?? null)
  const [hasCachedSession, setHasCachedSession] = useState<boolean>(() => Boolean(auth?.currentUser || initialCache))
  const [profile, setProfile] = useState<DoctorProfile | null>(() => initialCache?.profile ?? null)
  const [loading, setLoading] = useState<boolean>(() => Boolean(isFirebaseConfigured && auth && !auth.currentUser && !initialCache))

  const loadProfile = useCallback(async (firebaseUser: User | null) => {
    if (!firebaseUser) {
      setProfile(null)
      return
    }
    try {
      const doctorProfile = await fetchDoctorProfile(firebaseUser)
      setProfile(doctorProfile)
      writeCachedAuth({
        uid: firebaseUser.uid,
        email: firebaseUser.email ?? '',
        displayName: firebaseUser.displayName ?? '',
        profile: doctorProfile,
      })
    } catch {
      const fallback: DoctorProfile = {
        uid: firebaseUser.uid,
        doctorName: firebaseUser.displayName ?? '',
        registrationNo: '',
        phone: firebaseUser.phoneNumber ?? '',
        email: firebaseUser.email ?? '',
        photoURL: firebaseUser.photoURL ?? '',
        specialization: '',
        qualifications: '',
        hospitalName: '',
        chamberAddress: '',
        consultationHours: '',
        experienceYears: '',
        consultationFee: '',
        bio: '',
      }
      setProfile(fallback)
      writeCachedAuth({
        uid: firebaseUser.uid,
        email: firebaseUser.email ?? '',
        displayName: firebaseUser.displayName ?? '',
        profile: fallback,
      })
    }
  }, [])

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setLoading(false)
      return
    }

    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser)
      setHasCachedSession(Boolean(nextUser))
      setLoading(false)
      if (!nextUser) {
        writeCachedAuth(null)
        setProfile(null)
      } else {
        writeCachedAuth({
          uid: nextUser.uid,
          email: nextUser.email ?? '',
          displayName: nextUser.displayName ?? '',
          profile: readCachedAuth()?.profile ?? null,
        })
        void loadProfile(nextUser)
      }
    })

    return () => unsubscribe()
  }, [loadProfile])

  const refreshProfile = useCallback(async () => {
    if (auth?.currentUser) {
      await loadProfile(auth.currentUser)
    }
  }, [loadProfile])

  const logout = useCallback(async () => {
    writeCachedAuth(null)
    setHasCachedSession(false)
    await logoutDoctor()
    setUser(null)
    setProfile(null)
  }, [])

  return (
    <AuthContext.Provider
      value={{
        user,
        hasCachedSession,
        profile,
        loading,
        isConfigured: isFirebaseConfigured,
        refreshProfile,
        setProfileState: setProfile,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) {
    throw new Error('useAuth must be used inside <AuthProvider>')
  }
  return ctx
}
