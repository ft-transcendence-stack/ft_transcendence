const configuredBase = import.meta.env.VITE_API_BASE_URL?.trim().replace(/\/+$/, '') ?? ''

// All client paths already include /api or /hub.
export const API_BASE_URL = configuredBase.replace(/\/api$/i, '')
export const USE_MOCK_API = import.meta.env.DEV && import.meta.env.VITE_BYPASS_AUTH === 'true'

export function apiFileUrl(path: string): string {
  return path.startsWith('/api/') ? `${API_BASE_URL}${path}` : path
}
