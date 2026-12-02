export interface DoctorProfile {
  uid: string
  doctorName: string
  registrationNo: string
  phone: string
  email: string
  photoURL: string
  specialization: string
  qualifications: string
  hospitalName: string
  chamberAddress: string
  consultationHours: string
  experienceYears: string
  consultationFee: string
  bio: string
  createdAt?: string
  updatedAt?: string
}

export interface RegisterDoctorInput {
  doctorName: string
  registrationNo: string
  phone: string
  email: string
  password: string
}

export type UpdateDoctorProfileInput = Partial<
  Omit<DoctorProfile, 'uid' | 'registrationNo' | 'createdAt'>
>
