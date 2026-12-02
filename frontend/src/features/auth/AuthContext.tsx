import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { onAuthStateChanged, type User } from 'firebase/auth'
import { auth, isFirebaseConfigured } from '../../services/firebase'
import { fetchDoctorProfile, logoutDoctor } from './doctorProfileService'
import type { DoctorProfile } from './types'

interface AuthContextValue {
  user: User | null
  profile: DoctorProfile | null
  loading: boolean
  isConfigured: boolean
  refreshProfile: () => Promise<void>
  setProfileState: (next: DoctorProfile | null) => void
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [profile, setProfile] = useState<DoctorProfile | null>(null)
  const [loading, setLoading] = useState<boolean>(Boolean(isFirebaseConfigured && auth))

  const loadProfile = useCallback(async (firebaseUser: User | null) => {
    if (!firebaseUser) {
      setProfile(null)
      return
    }
    try {
      const doctorProfile = await fetchDoctorProfile(firebaseUser)
      setProfile(doctorProfile)
    } catch {
      setProfile({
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
      })
    }
  }, [])

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setLoading(false)
      return
    }

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser)
      await loadProfile(nextUser)
      setLoading(false)
    })

    return () => unsubscribe()
  }, [loadProfile])

  const refreshProfile = useCallback(async () => {
    if (auth?.currentUser) {
      await loadProfile(auth.currentUser)
    }
  }, [loadProfile])

  const logout = useCallback(async () => {
    await logoutDoctor()
    setUser(null)
    setProfile(null)
  }, [])

  return (
    <AuthContext.Provider
      value={{
        user,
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
