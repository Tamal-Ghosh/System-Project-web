import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateEmail,
  updateProfile,
  verifyBeforeUpdateEmail,
  type User,
} from 'firebase/auth'
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore'
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage'
import { auth, db, isFirebaseConfigured, storage } from '../../services/firebase'
import type { DoctorProfile, RegisterDoctorInput, UpdateDoctorProfileInput } from './types'

const DOCTORS_COLLECTION = 'doctors'

function assertFirebaseReady() {
  if (!isFirebaseConfigured || !auth || !db) {
    throw new Error(
      'Firebase is not configured yet. Please add your VITE_FIREBASE_* keys to frontend/.env.',
    )
  }
  return { auth, db }
}

export function mapAuthError(error: unknown): string {
  const code = (error as { code?: string })?.code ?? ''
  switch (code) {
    case 'auth/email-already-in-use':
      return 'This email is already registered. Please sign in instead.'
    case 'auth/invalid-email':
      return 'Please enter a valid email address.'
    case 'auth/weak-password':
      return 'Password should be at least 6 characters long.'
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Invalid email or password. Please check your credentials and try again.'
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a moment and try again.'
    case 'auth/network-request-failed':
      return 'Network error. Please check your internet connection.'
    case 'auth/requires-recent-login':
      return 'For security, please sign out and sign in again before changing your email address.'
    default:
      return error instanceof Error ? error.message : 'Authentication failed. Please try again.'
  }
}

export async function registerDoctor(input: RegisterDoctorInput): Promise<DoctorProfile> {
  const { auth: firebaseAuth, db: firestore } = assertFirebaseReady()

  const doctorName = input.doctorName.trim()
  const registrationNo = input.registrationNo.trim().toUpperCase()
  const phone = input.phone.trim()
  const email = input.email.trim().toLowerCase()

  if (!doctorName) throw new Error('Doctor name is required.')
  if (!registrationNo) throw new Error('Registration number is required.')
  if (!phone) throw new Error('Phone number is required.')

  const credential = await createUserWithEmailAndPassword(firebaseAuth, email, input.password)
  const user = credential.user

  await updateProfile(user, { displayName: doctorName })

  const nowIso = new Date().toISOString()
  const profile: DoctorProfile = {
    uid: user.uid,
    doctorName,
    registrationNo,
    phone,
    email,
    photoURL: user.photoURL ?? '',
    specialization: '',
    qualifications: '',
    hospitalName: '',
    chamberAddress: '',
    consultationHours: '',
    experienceYears: '',
    consultationFee: '',
    bio: '',
    createdAt: nowIso,
    updatedAt: nowIso,
  }

  await setDoc(doc(firestore, DOCTORS_COLLECTION, user.uid), {
    ...profile,
    createdAtServer: serverTimestamp(),
    updatedAtServer: serverTimestamp(),
  })

  return profile
}

export async function loginDoctor(email: string, password: string): Promise<User> {
  const { auth: firebaseAuth } = assertFirebaseReady()
  const credential = await signInWithEmailAndPassword(firebaseAuth, email.trim().toLowerCase(), password)
  return credential.user
}

export async function logoutDoctor(): Promise<void> {
  if (!auth) return
  await signOut(auth)
}

export async function resetDoctorPassword(email: string): Promise<void> {
  const { auth: firebaseAuth } = assertFirebaseReady()
  await sendPasswordResetEmail(firebaseAuth, email.trim().toLowerCase())
}

export async function fetchDoctorProfile(user: User): Promise<DoctorProfile> {
  const { db: firestore } = assertFirebaseReady()
  const snap = await getDoc(doc(firestore, DOCTORS_COLLECTION, user.uid))

  if (snap.exists()) {
    const data = snap.data() as Partial<DoctorProfile>
    return {
      uid: user.uid,
      doctorName: data.doctorName ?? user.displayName ?? '',
      registrationNo: data.registrationNo ?? '',
      phone: data.phone ?? '',
      email: data.email ?? user.email ?? '',
      photoURL: data.photoURL ?? user.photoURL ?? '',
      specialization: data.specialization ?? '',
      qualifications: data.qualifications ?? '',
      hospitalName: data.hospitalName ?? '',
      chamberAddress: data.chamberAddress ?? '',
      consultationHours: data.consultationHours ?? '',
      experienceYears: data.experienceYears ?? '',
      consultationFee: data.consultationFee ?? '',
      bio: data.bio ?? '',
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    }
  }

  return {
    uid: user.uid,
    doctorName: user.displayName ?? '',
    registrationNo: '',
    phone: user.phoneNumber ?? '',
    email: user.email ?? '',
    photoURL: user.photoURL ?? '',
    specialization: '',
    qualifications: '',
    hospitalName: '',
    chamberAddress: '',
    consultationHours: '',
    experienceYears: '',
    consultationFee: '',
    bio: '',
  }
}

export async function updateDoctorProfile(
  uid: string,
  updates: UpdateDoctorProfileInput,
): Promise<{ emailVerificationSent?: boolean }> {
  const { auth: firebaseAuth, db: firestore } = assertFirebaseReady()

  // Explicitly strip immutable fields so registrationNo can never be modified after registration.
  const safeUpdates: Record<string, unknown> = { ...updates }
  delete safeUpdates.uid
  delete safeUpdates.registrationNo
  delete safeUpdates.createdAt

  let emailVerificationSent = false
  const currentUser = firebaseAuth.currentUser
  const nextEmail = typeof updates.email === 'string' ? updates.email.trim().toLowerCase() : ''

  if (currentUser && nextEmail && nextEmail !== (currentUser.email ?? '').toLowerCase()) {
    try {
      await updateEmail(currentUser, nextEmail)
      safeUpdates.email = nextEmail
    } catch (err) {
      const code = (err as { code?: string })?.code ?? ''
      if (code === 'auth/operation-not-allowed') {
        await verifyBeforeUpdateEmail(currentUser, nextEmail)
        delete safeUpdates.email
        emailVerificationSent = true
      } else {
        throw new Error(mapAuthError(err))
      }
    }
  } else if (!nextEmail) {
    delete safeUpdates.email
  }

  safeUpdates.updatedAt = new Date().toISOString()
  safeUpdates.updatedAtServer = serverTimestamp()

  await setDoc(doc(firestore, DOCTORS_COLLECTION, uid), safeUpdates, { merge: true })

  if (currentUser && typeof updates.doctorName === 'string') {
    await updateProfile(currentUser, {
      displayName: updates.doctorName.trim(),
    })
  }

  return { emailVerificationSent }
}

async function compressImageToDataUrl(file: File, maxDim = 320): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Failed to read image file.'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('Invalid image file.'))
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(img.width * scale))
        canvas.height = Math.max(1, Math.round(img.height * scale))
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          reject(new Error('Canvas is unavailable.'))
          return
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL('image/jpeg', 0.82))
      }
      img.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  })
}

export async function uploadDoctorAvatar(uid: string, file: File): Promise<string> {
  assertFirebaseReady()

  if (!file.type.startsWith('image/')) {
    throw new Error('Please select a valid image file (PNG, JPG, or WebP).')
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Image size must be 5 MB or smaller.')
  }

  let photoURL = ''
  if (storage && import.meta.env.VITE_FIREBASE_STORAGE_BUCKET?.trim()) {
    try {
      const ext = file.name.split('.').pop() || 'jpg'
      const avatarRef = ref(storage, `doctor-avatars/${uid}/avatar-${Date.now()}.${ext}`)
      const storageUpload = async () => {
        await uploadBytes(avatarRef, file)
        return getDownloadURL(avatarRef)
      }
      const timeout = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Storage upload timed out')), 3500),
      )
      photoURL = await Promise.race([storageUpload(), timeout])
    } catch {
      // Fall back to compressed Data URL in Firestore if Firebase Storage isn't enabled or times out.
      photoURL = await compressImageToDataUrl(file)
    }
  } else {
    photoURL = await compressImageToDataUrl(file)
  }

  await updateDoctorProfile(uid, { photoURL })
  return photoURL
}
