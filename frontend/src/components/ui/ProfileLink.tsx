import { UserRound } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../features/auth/AuthContext'

export function ProfileLink() {
  const { profile } = useAuth()

  const displayName = profile?.doctorName || 'Doctor Profile'
  const initials = displayName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('')

  return (
    <Link
      to="/profile"
      className="profile-link"
      aria-label="Open doctor profile"
      title="Open doctor profile"
    >
      <div className="profile-copy text-right hidden sm:block">
        <span>{displayName}</span>
      </div>
      {profile?.photoURL ? (
        <img
          src={profile.photoURL}
          alt={displayName}
          className="avatar object-cover"
        />
      ) : (
        <span className="avatar font-semibold" aria-hidden="true">
          {initials || <UserRound size={17} strokeWidth={1.7} />}
        </span>
      )}
    </Link>
  )
}
