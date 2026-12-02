import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import {
  AlertCircle,
  BadgeCheck,
  Building2,
  Camera,
  CheckCircle2,
  Clock,
  GraduationCap,
  Lock,
  Mail,
  MapPin,
  Phone,
  Save,
  Stethoscope,
  UserRound,
} from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { Panel } from '../../components/ui/Panel'
import { useAuth } from '../auth/AuthContext'
import { updateDoctorProfile, uploadDoctorAvatar } from '../auth/doctorProfileService'

export function ProfilePage() {
  const { user, profile, refreshProfile, setProfileState } = useAuth()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [doctorName, setDoctorName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [specialization, setSpecialization] = useState('')
  const [qualifications, setQualifications] = useState('')
  const [hospitalName, setHospitalName] = useState('')
  const [chamberAddress, setChamberAddress] = useState('')
  const [consultationHours, setConsultationHours] = useState('')
  const [experienceYears, setExperienceYears] = useState('')
  const [consultationFee, setConsultationFee] = useState('')
  const [bio, setBio] = useState('')

  const [saving, setSaving] = useState(false)
  const [uploadingPhoto, setUploadingPhoto] = useState(false)
  const [error, setError] = useState('')
  const [savedNotice, setSavedNotice] = useState('')

  useEffect(() => {
    if (!profile) return
    setDoctorName(profile.doctorName || '')
    setPhone(profile.phone || '')
    setEmail(profile.email || user?.email || '')
    setSpecialization(profile.specialization || '')
    setQualifications(profile.qualifications || '')
    setHospitalName(profile.hospitalName || '')
    setChamberAddress(profile.chamberAddress || '')
    setConsultationHours(profile.consultationHours || '')
    setExperienceYears(profile.experienceYears || '')
    setConsultationFee(profile.consultationFee || '')
    setBio(profile.bio || '')
  }, [profile])

  async function handlePhotoChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file || !user) return
    setError('')
    setSavedNotice('')
    setUploadingPhoto(true)
    try {
      const nextPhotoURL = await uploadDoctorAvatar(user.uid, file)
      if (profile) {
        setProfileState({ ...profile, photoURL: nextPhotoURL })
      }
      await refreshProfile()
      setSavedNotice('Profile picture updated.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload profile picture.')
    } finally {
      setUploadingPhoto(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault()
    if (!user) return
    setError('')
    setSavedNotice('')

    if (!doctorName.trim()) {
      setError('Doctor name cannot be empty.')
      return
    }
    if (!email.trim()) {
      setError('Email address cannot be empty.')
      return
    }

    setSaving(true)
    try {
      const result = await updateDoctorProfile(user.uid, {
        doctorName: doctorName.trim(),
        phone: phone.trim(),
        email: email.trim().toLowerCase(),
        specialization: specialization.trim(),
        qualifications: qualifications.trim(),
        hospitalName: hospitalName.trim(),
        chamberAddress: chamberAddress.trim(),
        consultationHours: consultationHours.trim(),
        experienceYears: experienceYears.trim(),
        consultationFee: consultationFee.trim(),
        bio: bio.trim(),
      })
      await refreshProfile()
      setSavedNotice(
        result.emailVerificationSent
          ? 'Profile saved. A verification link was sent to your new email address—please verify it to complete the email change.'
          : 'Doctor profile saved successfully.',
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save profile changes.')
    } finally {
      setSaving(false)
    }
  }

  const initials = (doctorName || profile?.email || 'DR')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('')

  return (
    <div className="space-y-6">
      <header className="mb-2">
        <h1 className="!text-[34px] !font-bold tracking-tight text-[#14243b]">
          Doctor Profile
        </h1>
      </header>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-[#f1c7cc] bg-[#fdf2f3] p-4 text-sm text-[#a32f3d] flex items-start gap-2.5"
        >
          <AlertCircle size={18} className="shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {savedNotice && (
        <div
          role="status"
          className="rounded-lg border border-[#c7dfce] bg-[#ecf6ef] p-4 text-sm text-[#316047] flex items-start gap-2.5"
        >
          <CheckCircle2 size={18} className="shrink-0 mt-0.5" />
          <span>{savedNotice}</span>
        </div>
      )}

      {/* Profile Header & Photo Card */}
      <Panel className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
        <div className="flex items-center gap-5">
          <div className="relative">
            {profile?.photoURL ? (
              <img
                src={profile.photoURL}
                alt={doctorName || 'Doctor avatar'}
                className="w-20 h-20 rounded-full object-cover border-2 border-[#c7e9e3]"
              />
            ) : (
              <div className="w-20 h-20 rounded-full bg-[#e6f6f3] text-[#006e64] border-2 border-[#c7e9e3] grid place-items-center text-xl font-semibold">
                {initials || <UserRound size={28} />}
              </div>
            )}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploadingPhoto}
              aria-label="Upload profile picture"
              title="Change profile picture"
              className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-[#008579] text-white border-2 border-white grid place-items-center hover:bg-[#006e64]"
            >
              <Camera size={14} />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handlePhotoChange}
              className="hidden"
            />
          </div>

          <div>
            <h2 className="text-xl font-semibold text-[#14243b]">
              {doctorName || 'Doctor Name'}
            </h2>
          </div>
        </div>

        <Button
          variant="secondary"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploadingPhoto}
        >
          <Camera size={16} />
          {uploadingPhoto ? 'Uploading…' : 'Change Photo'}
        </Button>
      </Panel>

      {/* Editable Profile Form */}
      <form onSubmit={handleSave} className="space-y-6">
        <Panel className="space-y-5">
          <div>
            <h2 className="text-lg font-semibold text-[#14243b]">Identity &amp; Contact</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label htmlFor="prof-name" className="block text-sm font-medium text-[#14243b] mb-1.5">
                Doctor Name
              </label>
              <div className="search-field">
                <UserRound size={16} />
                <input
                  id="prof-name"
                  type="text"
                  required
                  value={doctorName}
                  onChange={(e) => setDoctorName(e.target.value)}
                  placeholder="Dr. Ayesha Rahman"
                />
              </div>
            </div>

            <div>
              <label htmlFor="prof-reg" className="block text-sm font-medium text-[#14243b] mb-1.5">
                Registration Number (Immutable)
              </label>
              <div className="search-field bg-[#f5f8fb] opacity-90">
                <BadgeCheck size={16} className="text-[#008579]" />
                <input
                  id="prof-reg"
                  type="text"
                  value={profile?.registrationNo || ''}
                  disabled
                  readOnly
                  aria-readonly="true"
                  className="cursor-not-allowed text-[#5a6d86]"
                />
                <Lock size={15} className="text-[#5a6d86]" />
              </div>
              <p className="text-xs text-[#5a6d86] mt-1">
                Locked after registration. Contact system administration if a correction is required.
              </p>
            </div>

            <div>
              <label htmlFor="prof-phone" className="block text-sm font-medium text-[#14243b] mb-1.5">
                Phone Number
              </label>
              <div className="search-field">
                <Phone size={16} />
                <input
                  id="prof-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+880 1711-000000"
                />
              </div>
            </div>

            <div>
              <label htmlFor="prof-email" className="block text-sm font-medium text-[#14243b] mb-1.5">
                Email Address
              </label>
              <div className="search-field">
                <Mail size={16} />
                <input
                  id="prof-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="doctor@hospital.org"
                />
              </div>
            </div>
          </div>
        </Panel>

        <Panel className="space-y-5">
          <div>
            <h2 className="text-lg font-semibold text-[#14243b]">
              Medical Credentials &amp; Practice Information
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label htmlFor="prof-qual" className="block text-sm font-medium text-[#14243b] mb-1.5">
                Qualifications / Degrees
              </label>
              <div className="search-field">
                <GraduationCap size={16} />
                <input
                  id="prof-qual"
                  type="text"
                  value={qualifications}
                  onChange={(e) => setQualifications(e.target.value)}
                  placeholder="MBBS, MD (Dermatology), FCPS"
                />
              </div>
            </div>

            <div>
              <label htmlFor="prof-spec" className="block text-sm font-medium text-[#14243b] mb-1.5">
                Specialization / Department
              </label>
              <div className="search-field">
                <Stethoscope size={16} />
                <input
                  id="prof-spec"
                  type="text"
                  value={specialization}
                  onChange={(e) => setSpecialization(e.target.value)}
                  placeholder="Dermatology & Dermoscopy"
                />
              </div>
            </div>

            <div>
              <label htmlFor="prof-hospital" className="block text-sm font-medium text-[#14243b] mb-1.5">
                Hospital / Clinic / Chamber Name
              </label>
              <div className="search-field">
                <Building2 size={16} />
                <input
                  id="prof-hospital"
                  type="text"
                  value={hospitalName}
                  onChange={(e) => setHospitalName(e.target.value)}
                  placeholder="Dhaka Medical Skin Center"
                />
              </div>
            </div>

            <div>
              <label htmlFor="prof-address" className="block text-sm font-medium text-[#14243b] mb-1.5">
                Chamber Address
              </label>
              <div className="search-field">
                <MapPin size={16} />
                <input
                  id="prof-address"
                  type="text"
                  value={chamberAddress}
                  onChange={(e) => setChamberAddress(e.target.value)}
                  placeholder="Room 402, Dhanmondi, Dhaka"
                />
              </div>
            </div>

            <div>
              <label htmlFor="prof-hours" className="block text-sm font-medium text-[#14243b] mb-1.5">
                Consultation Hours
              </label>
              <div className="search-field">
                <Clock size={16} />
                <input
                  id="prof-hours"
                  type="text"
                  value={consultationHours}
                  onChange={(e) => setConsultationHours(e.target.value)}
                  placeholder="Sun–Thu, 4:00 PM – 9:00 PM"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label htmlFor="prof-exp" className="block text-sm font-medium text-[#14243b] mb-1.5">
                  Experience (Years)
                </label>
                <div className="search-field">
                  <input
                    id="prof-exp"
                    type="text"
                    value={experienceYears}
                    onChange={(e) => setExperienceYears(e.target.value)}
                    placeholder="e.g. 8 years"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="prof-fee" className="block text-sm font-medium text-[#14243b] mb-1.5">
                  Consultation Fee
                </label>
                <div className="search-field">
                  <input
                    id="prof-fee"
                    type="text"
                    value={consultationFee}
                    onChange={(e) => setConsultationFee(e.target.value)}
                    placeholder="e.g. 1000 BDT"
                  />
                </div>
              </div>
            </div>
          </div>

          <div>
            <label htmlFor="prof-bio" className="block text-sm font-medium text-[#14243b] mb-1.5">
              Clinical Bio / Notes
            </label>
            <textarea
              id="prof-bio"
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Brief summary of clinical focus, fellowships, or patient consultation notes..."
              className="w-full rounded-md border border-[#a3b4c7] bg-white p-3 text-sm text-[#14243b] focus:outline-2 focus:outline-[#008579] focus:outline-offset-2"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <Button type="submit" variant="primary" disabled={saving}>
              <Save size={16} />
              {saving ? 'Saving Profile…' : 'Save Profile'}
            </Button>
          </div>
        </Panel>
      </form>
    </div>
  )
}
