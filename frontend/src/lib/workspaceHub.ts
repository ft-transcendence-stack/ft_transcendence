import {
  DefaultHttpClient,
  HttpError,
  HubConnectionBuilder,
  LogLevel,
  TimeoutError,
  type HttpRequest,
  type ILogger,
} from '@microsoft/signalr'
import { getStoredToken } from '@/api/authApi'
import { API_BASE_URL } from '@/api/config'

const initialRetryDelays = [500, 1500, 3000]
const temporaryStatuses = new Set([408, 500, 502, 503, 504])

function waitForRetry(delay: number, signal: AbortSignal) {
  return new Promise<void>(resolve => {
    function finish() {
      clearTimeout(timer)
      signal.removeEventListener('abort', finish)
      resolve()
    }
    const timer = setTimeout(finish, delay)
    signal.addEventListener('abort', finish, { once: true })
  })
}

export function createWorkspaceHub(path: string, signal: AbortSignal) {
  const logger: ILogger = {
    log(level, message) {
      if (signal.aborted) return
      if (level === LogLevel.Warning) console.warn(`SignalR ${path}: ${message}`)
      if (level === LogLevel.Error || level === LogLevel.Critical) {
        console.error(`SignalR ${path}: ${message}`)
      }
    },
  }
  let retryable = false
  const httpClient = new class extends DefaultHttpClient {
    override async send(request: HttpRequest) {
      if (request.method !== 'POST' || !request.url || !new URL(request.url).pathname.endsWith('/negotiate')) {
        return super.send(request)
      }
      // SignalR wraps negotiation failures without preserving the original HTTP status.
      try {
        const response = await super.send(request)
        retryable = temporaryStatuses.has(response.statusCode)
        return response
      } catch (error) {
        retryable = error instanceof HttpError
          ? temporaryStatuses.has(error.statusCode)
          : error instanceof TimeoutError || error instanceof TypeError
        throw error
      }
    }
  }(logger)

  const connection = new HubConnectionBuilder()
    .withUrl(`${API_BASE_URL}${path}`, {
      accessTokenFactory: () => getStoredToken() ?? '',
      httpClient,
    })
    .withAutomaticReconnect()
    .configureLogging(logger)
    .build()

  async function start() {
    // Let React finish any immediate cleanup before opening a connection.
    await Promise.resolve()
    for (let attempt = 0; !signal.aborted; attempt++) {
      retryable = false
      try {
        await connection.start()
        return
      } catch (error) {
        if (signal.aborted) return
        const delay = initialRetryDelays[attempt]
        if (!retryable || delay === undefined) throw error
        await waitForRetry(delay, signal)
      }
    }
  }

  return { connection, start }
}
