import { LogOut, UserRound } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../../features/auth/AuthContext'
import { Button } from './Button'

export function ProfileLink() {
  const { profile, logout } = useAuth()
  const navigate = useNavigate()

  const displayName = profile?.doctorName || 'Doctor Profile'
  const initials = displayName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('')

  async function handleSignOut() {
    await logout()
    navigate('/login', { replace: true })
  }

  return (
    <div className="flex items-center gap-3">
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
      <Button
        variant="secondary"
        onClick={handleSignOut}
        className="!min-h-8 !px-2.5 !py-1 !text-xs !gap-1.5"
      >
        <LogOut size={14} />
        Sign Out
      </Button>
    </div>
  )
}
