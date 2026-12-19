import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import {
  authApi,
  clearStoredToken,
  formatUserRole,
  getStoredToken,
  setStoredToken,
  type AuthResponseDto,
  type CurrentUserDto,
  type LoginRequestDto,
  type RegisterRequestDto,
} from '@/api/authApi'
import { apiFileUrl, USE_MOCK_API } from '@/api/config'
import { AuthContext, type AuthContextValue, type AuthUser } from '@/context/useAuth'

function mapAuthResponse(dto: AuthResponseDto): AuthUser {
  return {
    id: dto.id,
    username: dto.username,
    email: dto.email,
    role: formatUserRole(dto.role),
    avatarUrl: dto.avatarUrl ? apiFileUrl(dto.avatarUrl) : null,
    isOnline: true,
  }
}

function mapCurrentUser(dto: CurrentUserDto): AuthUser {
  return {
    id: dto.id,
    username: dto.username,
    email: dto.email,
    role: formatUserRole(dto.role),
    avatarUrl: dto.avatarUrl ? apiFileUrl(dto.avatarUrl) : null,
    isOnline: dto.isOnline,
  }
}

const IS_DEV_AUTH_BYPASS = USE_MOCK_API

const DEV_BYPASS_USER: AuthUser = {
  id: 1,
  username: 'Yaman Alrifai',
  email: 'yaman@onboardme.dev',
  role: 'Admin',
  avatarUrl: null,
  isOnline: true,
}

const DEV_BYPASS_TOKEN = 'dev-bypass-token'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() =>
    IS_DEV_AUTH_BYPASS ? DEV_BYPASS_TOKEN : getStoredToken(),
  )
  const [user, setUser] = useState<AuthUser | null>(() =>
    IS_DEV_AUTH_BYPASS ? DEV_BYPASS_USER : null,
  )
  const [isLoading, setIsLoading] = useState<boolean>(() =>
    IS_DEV_AUTH_BYPASS ? false : Boolean(getStoredToken()),
  )

  useEffect(() => {
    if (IS_DEV_AUTH_BYPASS) {
      return
    }

    const storedToken = getStoredToken()
    if (!storedToken) {
      return
    }

    let cancelled = false
    authApi
      .getCurrentUser(storedToken)
      .then((currentUser) => {
        if (!cancelled) {
          setUser(mapCurrentUser(currentUser))
          setToken(storedToken)
        }
      })
      .catch(() => {
        if (!cancelled) {
          clearStoredToken()
          setToken(null)
          setUser(null)
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [])

  const login = useCallback(async (dto: LoginRequestDto) => {
    const response = await authApi.login(dto)
    const mappedUser = mapAuthResponse(response)
    setStoredToken(response.token)
    setToken(response.token)
    setUser(mappedUser)
    return mappedUser
  }, [])

  const register = useCallback(async (dto: RegisterRequestDto) => {
    const response = await authApi.register(dto)
    const mappedUser = mapAuthResponse(response)
    setStoredToken(response.token)
    setToken(response.token)
    setUser(mappedUser)
    return mappedUser
  }, [])

  const logout = useCallback(() => {
    clearStoredToken()
    setToken(null)
    setUser(null)
  }, [])

  const updateUser = useCallback((patch: Partial<AuthUser>) => {
    setUser((current) => {
      if (!current) return current
      return {
        ...current,
        ...patch,
        role: patch.role !== undefined ? formatUserRole(patch.role) : current.role,
      }
    })
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      token,
      isAuthenticated: Boolean(token && user),
      isLoading,
      login,
      register,
      logout,
      updateUser,
    }),
    [user, token, isLoading, login, register, logout, updateUser],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
