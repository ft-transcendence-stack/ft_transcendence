import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { AppShell, type UserSession } from '@/components/layout/AppShell'
import { AuthProvider } from '@/context/AuthContext'
import { useAuth } from '@/context/useAuth'
import { LoginPage } from '@/pages/auth/LoginPage'
import { RegisterPage } from '@/pages/auth/RegisterPage'
import { AdminUsersPage } from '@/pages/AdminUsersPage'
import { ApiKeysPage } from '@/pages/ApiKeysPage'
import { ArticleEditorPage } from '@/pages/ArticleEditorPage'
import { ArticleReaderPage } from '@/pages/ArticleReaderPage'
import { DirectChatPage } from '@/pages/DirectChatPage'
import { FriendsPage } from '@/pages/FriendsPage'
import { ImportExportPage } from '@/pages/ImportExportPage'
import { KnowledgeBasePage } from '@/pages/KnowledgeBasePage'
import { ProfilePage } from '@/pages/ProfilePage'
import { SystemHealthPage } from '@/pages/SystemHealthPage'
import { PrivacyPolicyPage } from '@/pages/legal/PrivacyPolicyPage'
import { TermsOfServicePage } from '@/pages/legal/TermsOfServicePage'

function SessionLoadingScreen() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-white text-zinc-500 dark:bg-zinc-950 dark:text-zinc-400">
      <div className="flex items-center gap-2 font-mono text-xs">
        <Loader2 className="size-4 animate-spin" />
        <span>VERIFYING SESSION...</span>
      </div>
    </div>
  )
}

function PublicOnlyRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth()
  const location = useLocation()

  if (isLoading) {
    return <SessionLoadingScreen />
  }

  if (isAuthenticated) {
    const from = (location.state as { from?: { pathname?: string; search?: string } } | null)?.from
    const target = from?.pathname ? `${from.pathname}${from.search ?? ''}` : '/articles'
    return <Navigate to={target} replace />
  }

  return <>{children}</>
}

function AdminOnlyRoute({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth()

  if (isLoading) {
    return <SessionLoadingScreen />
  }

  if (user?.role !== 'Admin') {
    return <Navigate to="/articles" replace />
  }

  return <>{children}</>
}

function ProtectedAppShell() {
  const { user, isAuthenticated, isLoading, logout } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()

  if (isLoading) {
    return <SessionLoadingScreen />
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" state={{ from: location }} replace />
  }

  const sessionUser: UserSession = {
    id: String(user.id),
    displayName: user.username,
    email: user.email,
    role: user.role,
    avatarUrl: user.avatarUrl,
    connectionStatus: 'connected',
  }

  const handleLogout = () => {
    logout()
    navigate('/login', { replace: true })
  }

  return <AppShell user={sessionUser} onLogout={handleLogout} />
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          {/* Public Auth & Legal Routes */}
          <Route
            path="/login"
            element={
              <PublicOnlyRoute>
                <LoginPage />
              </PublicOnlyRoute>
            }
          />
          <Route
            path="/register"
            element={
              <PublicOnlyRoute>
                <RegisterPage />
              </PublicOnlyRoute>
            }
          />
          <Route path="/privacy" element={<PrivacyPolicyPage />} />
          <Route path="/terms" element={<TermsOfServicePage />} />

          {/* Protected Workspace Routes inside AppShell */}
          <Route element={<ProtectedAppShell />}>
            <Route path="/articles" element={<KnowledgeBasePage />} />
            <Route path="/articles/new" element={<ArticleEditorPage />} />
            <Route path="/articles/:id" element={<ArticleReaderPage />} />
            <Route path="/articles/:id/edit" element={<ArticleEditorPage />} />
            <Route path="/chat" element={<DirectChatPage />} />
            <Route path="/friends" element={<FriendsPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/import-export" element={<ImportExportPage />} />
            <Route
              path="/admin/users"
              element={
                <AdminOnlyRoute>
                  <AdminUsersPage />
                </AdminOnlyRoute>
              }
            />
            <Route path="/api-keys" element={<ApiKeysPage />} />
            <Route path="/health" element={<SystemHealthPage />} />
          </Route>

          {/* Default & fallback redirects */}
          <Route path="/" element={<Navigate to="/articles" replace />} />
          <Route path="*" element={<Navigate to="/articles" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}

export default App
