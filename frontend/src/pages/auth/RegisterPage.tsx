import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AlertCircle, Eye, EyeOff, Loader2 } from 'lucide-react'
import { ApiError } from '@/api/authApi'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAuth } from '@/context/useAuth'

interface RegisterFieldErrors {
  username?: string
  email?: string
  password?: string
  confirmPassword?: string
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function validateRegister(
  username: string,
  email: string,
  password: string,
  confirmPassword: string,
): RegisterFieldErrors {
  const errors: RegisterFieldErrors = {}
  const trimmedUsername = username.trim()
  const trimmedEmail = email.trim()

  if (!trimmedUsername) {
    errors.username = 'Username is required.'
  } else if (trimmedUsername.length < 3) {
    errors.username = 'Username must be at least 3 characters long.'
  } else if (trimmedUsername.length > 50) {
    errors.username = 'Username must be 50 characters or fewer.'
  }

  if (!trimmedEmail) {
    errors.email = 'Email address is required.'
  } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
    errors.email = 'Enter a valid email address.'
  } else if (trimmedEmail.length > 256) {
    errors.email = 'Email address is too long.'
  }

  if (!password || !password.trim()) {
    errors.password = 'Password is required.'
  } else if (password.length < 12) {
    errors.password = 'Password must be at least 12 characters long.'
  } else if (password.length > 100) {
    errors.password = 'Password must be 100 characters or fewer.'
  }

  if (!confirmPassword) {
    errors.confirmPassword = 'Please confirm your password.'
  } else if (confirmPassword !== password) {
    errors.confirmPassword = 'Passwords do not match.'
  }

  return errors
}

export function RegisterPage() {
  const { register } = useAuth()
  const navigate = useNavigate()

  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<RegisterFieldErrors>({})
  const [apiError, setApiError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setApiError(null)

    const errors = validateRegister(username, email, password, confirmPassword)
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) {
      return
    }

    setIsSubmitting(true)
    try {
      await register({
        username: username.trim(),
        email: email.trim(),
        password,
      })
      navigate('/articles', { replace: true })
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.fieldErrors) {
          const nextFieldErrors: RegisterFieldErrors = {}
          const usernameErr = error.fieldErrors.Username?.[0] ?? error.fieldErrors.username?.[0]
          const emailErr = error.fieldErrors.Email?.[0] ?? error.fieldErrors.email?.[0]
          const passwordErr = error.fieldErrors.Password?.[0] ?? error.fieldErrors.password?.[0]
          if (usernameErr) nextFieldErrors.username = usernameErr
          if (emailErr) nextFieldErrors.email = emailErr
          if (passwordErr) nextFieldErrors.password = passwordErr
          if (Object.keys(nextFieldErrors).length > 0) {
            setFieldErrors((prev) => ({ ...prev, ...nextFieldErrors }))
          }
        }
        setApiError(error.message)
      } else {
        setApiError('Unable to create account. Please try again.')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <AuthLayout>
      <Card>
        <CardHeader>
          <CardTitle>Create an account</CardTitle>
          <CardDescription>
            Register to read documentation, comment, and collaborate with your team.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-3.5">
            {apiError && (
              <Alert variant="destructive">
                <AlertCircle />
                <div>
                  <AlertTitle>Registration failed</AlertTitle>
                  <AlertDescription>{apiError}</AlertDescription>
                </div>
              </Alert>
            )}

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="register-username">Username</Label>
              <Input
                id="register-username"
                name="username"
                type="text"
                autoComplete="username"
                placeholder="alex.morgan"
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value)
                  if (fieldErrors.username) {
                    setFieldErrors((prev) => ({ ...prev, username: undefined }))
                  }
                }}
                disabled={isSubmitting}
                aria-invalid={Boolean(fieldErrors.username)}
                aria-describedby={
                  fieldErrors.username ? 'register-username-error' : 'register-username-hint'
                }
              />
              {fieldErrors.username ? (
                <p id="register-username-error" className="text-xs text-destructive">
                  {fieldErrors.username}
                </p>
              ) : (
                <p id="register-username-hint" className="font-mono text-[11px] text-zinc-400">
                  3–50 characters
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="register-email">Email</Label>
              <Input
                id="register-email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@company.dev"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value)
                  if (fieldErrors.email) {
                    setFieldErrors((prev) => ({ ...prev, email: undefined }))
                  }
                }}
                disabled={isSubmitting}
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={fieldErrors.email ? 'register-email-error' : undefined}
              />
              {fieldErrors.email && (
                <p id="register-email-error" className="text-xs text-destructive">
                  {fieldErrors.email}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="register-password">Password</Label>
              <div className="relative">
                <Input
                  id="register-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={100}
                  placeholder="At least 12 characters"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value)
                    if (fieldErrors.password) {
                      setFieldErrors((prev) => ({ ...prev, password: undefined }))
                    }
                  }}
                  disabled={isSubmitting}
                  className="pr-9"
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={
                    fieldErrors.password ? 'register-password-error' : 'register-password-hint'
                  }
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => setShowPassword((prev) => !prev)}
                  disabled={isSubmitting}
                  className="absolute top-1 right-1 text-zinc-500"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                </Button>
              </div>
              {fieldErrors.password ? (
                <p id="register-password-error" className="text-xs text-destructive">
                  {fieldErrors.password}
                </p>
              ) : (
                <p id="register-password-hint" className="font-mono text-[11px] text-zinc-400">
                  Minimum 12 characters (max 100)
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="register-confirm-password">Confirm password</Label>
              <Input
                id="register-confirm-password"
                name="confirmPassword"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="Repeat your password"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value)
                  if (fieldErrors.confirmPassword) {
                    setFieldErrors((prev) => ({ ...prev, confirmPassword: undefined }))
                  }
                }}
                disabled={isSubmitting}
                aria-invalid={Boolean(fieldErrors.confirmPassword)}
                aria-describedby={
                  fieldErrors.confirmPassword ? 'register-confirm-error' : undefined
                }
              />
              {fieldErrors.confirmPassword && (
                <p id="register-confirm-error" className="text-xs text-destructive">
                  {fieldErrors.confirmPassword}
                </p>
              )}
            </div>

            <Button type="submit" disabled={isSubmitting} className="mt-1 w-full">
              {isSubmitting ? (
                <>
                  <Loader2 className="animate-spin" />
                  Creating account...
                </>
              ) : (
                'Create account'
              )}
            </Button>

            <p className="text-center text-xs leading-5 text-zinc-500 dark:text-zinc-400">
              By creating an account, you agree to the{' '}
              <Link
                to="/terms"
                className="underline underline-offset-4 hover:text-zinc-900 dark:hover:text-zinc-100"
              >
                Terms of Service
              </Link>{' '}
              and{' '}
              <Link
                to="/privacy"
                className="underline underline-offset-4 hover:text-zinc-900 dark:hover:text-zinc-100"
              >
                Privacy Policy
              </Link>
              .
            </p>
          </form>
        </CardContent>

        <CardFooter className="justify-between">
          <span>Already have an account?</span>
          <Link
            to="/login"
            className="font-medium text-zinc-900 underline-offset-4 hover:underline dark:text-zinc-100"
          >
            Sign in
          </Link>
        </CardFooter>
      </Card>
    </AuthLayout>
  )
}
