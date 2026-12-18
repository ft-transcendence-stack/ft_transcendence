import { createContext, useContext } from 'react'
import type { LoginRequestDto, RegisterRequestDto } from '@/api/authApi'

export interface AuthUser {
  id: number
  username: string
  email: string
  role: 'Member' | 'Moderator' | 'Admin'
  avatarUrl: string | null
  isOnline: boolean
}

export interface AuthContextValue {
  user: AuthUser | null
  token: string | null
  isAuthenticated: boolean
  isLoading: boolean
  login: (dto: LoginRequestDto) => Promise<AuthUser>
  register: (dto: RegisterRequestDto) => Promise<AuthUser>
  logout: () => void
  updateUser: (patch: Partial<AuthUser>) => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
