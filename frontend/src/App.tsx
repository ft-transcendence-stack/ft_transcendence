import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { AppShell, type UserSession } from '@/components/layout/AppShell'
import { AuthProvider } from '@/context/AuthContext'
import { useAuth } from '@/context/useAuth'
import { LoginPage } from '@/pages/auth/LoginPage'
import { RegisterPage } from '@/pages/auth/RegisterPage'
import { PrivacyPolicyPage } from '@/pages/legal/PrivacyPolicyPage'
import { TermsOfServicePage } from '@/pages/legal/TermsOfServicePage'
import { PlaceholderPage } from '@/pages/PlaceholderPage'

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

  if (isLoading) {
    return <SessionLoadingScreen />
  }

  if (isAuthenticated) {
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
    presence: user.isOnline ? 'online' : 'away',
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
            <Route
              path="/articles"
              element={
                <PlaceholderPage
                  title="Knowledge Base"
                  description="Browse, search, filter, and sort internal engineering articles."
                  slice="Slice 2"
                  ticketIds={['FE-004', 'FE-007']}
                />
              }
            />
            <Route
              path="/articles/new"
              element={
                <PlaceholderPage
                  title="New Article"
                  description="Create and publish a new documentation article with categories, tags, and file attachments."
                  slice="Slice 4"
                  ticketIds={['FE-006', 'FE-008']}
                />
              }
            />
            <Route
              path="/articles/:id"
              element={
                <PlaceholderPage
                  title="Article Reader"
                  description="Read markdown documentation, inspect attachments, and collaborate in live comments."
                  slice="Slice 3"
                  ticketIds={['FE-005', 'FE-008', 'FE-011']}
                />
              }
            />
            <Route
              path="/chat"
              element={
                <PlaceholderPage
                  title="Direct Chat"
                  description="Real-time one-to-one messaging with SignalR delivery and presence updates."
                  slice="Slice 5"
                  ticketIds={['FE-010']}
                />
              }
            />
            <Route
              path="/friends"
              element={
                <PlaceholderPage
                  title="Friends"
                  description="Discover teammates, manage friend requests, and view live online status."
                  slice="Slice 5"
                  ticketIds={['FE-009']}
                />
              }
            />
            <Route
              path="/profile"
              element={
                <PlaceholderPage
                  title="Profile Settings"
                  description="Manage account details, avatar upload, and session preferences."
                  slice="Slice 5"
                  ticketIds={['FE-003']}
                />
              }
            />
            <Route
              path="/import-export"
              element={
                <PlaceholderPage
                  title="Import / Export"
                  description="Export knowledge base records to JSON or CSV and validate bulk imports."
                  slice="Slice 6"
                  ticketIds={['FE-013']}
                />
              }
            />
            <Route
              path="/api-keys"
              element={
                <PlaceholderPage
                  title="Public API Keys"
                  description="Issue, inspect, and revoke scoped API keys for programmatic integrations."
                  slice="Slice 6"
                  ticketIds={['API-KEYS']}
                />
              }
            />
            <Route
              path="/health"
              element={
                <PlaceholderPage
                  title="System Health"
                  description="Monitor backend API, PostgreSQL database, and SignalR hub availability."
                  slice="Slice 6"
                  ticketIds={['HEALTH']}
                />
              }
            />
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
