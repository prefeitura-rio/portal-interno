import { jwtDecode } from 'jwt-decode'
import { readKeycloakTokenResponse } from './keycloak-token-response'

/**
 * Renova o access token quando falta este tanto, ou menos, para o `exp`.
 * Na v2 o access dura 5 minutos; 60 s cobre o relógio e a request que ainda
 * vai usar o token. Na v1 o access dura horas, então a folga não antecipa
 * a renovação.
 */
export const ACCESS_REFRESH_LEEWAY_SECONDS = 60

/** Sem `exp` legível no access nem no refresh, o cookie vive um dia. */
export const SESSION_COOKIE_MAX_AGE_FALLBACK = 24 * 60 * 60

const REFRESH_TIMEOUT_MS = 5_000

export type RefreshFailureKind = 'invalid' | 'transient'

export interface TokenRefreshResult {
  success: boolean
  accessToken?: string
  newRefreshToken?: string
  newIdToken?: string
  error?: string
  /** `invalid` encerra a sessão. `transient` (rede, 5xx, corpo ilegível) não. */
  failureKind?: RefreshFailureKind
}

interface JwtExp {
  exp?: number
}

const refreshFlights = new Map<string, Promise<TokenRefreshResult>>()

export function readJwtExp(token: string): number | null {
  try {
    const decoded = jwtDecode<JwtExp>(token)
    return typeof decoded.exp === 'number' ? decoded.exp : null
  } catch {
    return null
  }
}

/**
 * Access ausente, ilegível, vencido ou dentro da folga de 60 s.
 * Quem chama decide o que fazer quando não há refresh.
 */
export function accessNeedsRefresh(
  token: string | undefined,
  now = Math.floor(Date.now() / 1000)
): boolean {
  if (!token) return true
  const exp = readJwtExp(token)
  if (exp === null) return true
  return exp - now <= ACCESS_REFRESH_LEEWAY_SECONDS
}

/**
 * O refresh da v1 e da v2 é um JWT. Sem `exp` no futuro não dá para renovar.
 * Um access que ainda vale não consulta esta função: refresh opaco ou vencido
 * não encerra a sessão enquanto o access estiver fora da folga.
 */
export function refreshStillValid(
  token: string | undefined,
  now = Math.floor(Date.now() / 1000)
): boolean {
  if (!token) return false
  const exp = readJwtExp(token)
  if (exp === null) return false
  return exp > now
}

function secondsLeft(token: string | undefined, now: number): number | null {
  if (!token) return null
  const exp = readJwtExp(token)
  if (exp === null) return null
  return Math.max(exp - now, 0)
}

/**
 * `maxAge` dos cookies de sessão: o maior tempo que ainda resta entre o
 * access e o refresh que vamos gravar.
 *
 * Na v2 o refresh (1 dia) é maior: o access vencido continua no jar para o
 * middleware renovar. Na v1 o access (6 horas) é maior: o cookie não morre
 * com o refresh de 30 minutos.
 */
export function sessionCookieMaxAge(
  accessToken?: string,
  refreshToken?: string,
  now = Math.floor(Date.now() / 1000)
): number {
  const left = [accessToken, refreshToken]
    .map(token => secondsLeft(token, now))
    .filter((value): value is number => value !== null)
  if (left.length === 0) return SESSION_COOKIE_MAX_AGE_FALLBACK
  return Math.max(...left)
}

/** Access ainda aceito por uma API, fora a folga que dispara a renovação. */
export function accessStillUsable(
  token: string | undefined,
  now = Math.floor(Date.now() / 1000)
): boolean {
  if (!token) return false
  const exp = readJwtExp(token)
  if (exp === null) return false
  return exp > now
}

function failureKindForStatus(status: number): RefreshFailureKind {
  if (status === 400 || status === 401) return 'invalid'
  return 'transient'
}

async function refreshAccessTokenOnce(
  refreshToken: string
): Promise<TokenRefreshResult> {
  const baseUrl = process.env.NEXT_PUBLIC_IDENTIDADE_CARIOCA_BASE_URL
  const clientId = process.env.NEXT_PUBLIC_IDENTIDADE_CARIOCA_CLIENT_ID
  const clientSecret = process.env.IDENTIDADE_CARIOCA_CLIENT_SECRET

  if (!baseUrl || !clientId || !clientSecret) {
    return {
      success: false,
      error: 'Missing Keycloak client configuration',
      failureKind: 'transient',
    }
  }

  try {
    const response = await fetch(`${baseUrl}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      }),
      signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS),
      cache: 'no-store',
    })

    const result = await readKeycloakTokenResponse(response)
    if (!result.ok) {
      const { status, contentType, bodyPreview } = result.diagnostics
      console.error('[TOKEN_REFRESH] Refresh failed:', {
        reason: result.reason,
        status,
        contentType,
        bodyPreview,
      })
      return {
        success: false,
        error: `Failed to refresh token: ${status} - ${result.reason}`,
        failureKind:
          result.reason === 'http_error'
            ? failureKindForStatus(status)
            : 'transient',
      }
    }

    const { tokens } = result
    return {
      success: true,
      accessToken: tokens.accessToken,
      newRefreshToken: tokens.refreshToken,
      newIdToken: tokens.idToken,
    }
  } catch {
    return {
      success: false,
      error: 'Network error during token refresh',
      failureKind: 'transient',
    }
  }
}

/**
 * Uma renovação em voo por refresh token, neste processo. Dois callers com o
 * mesmo refresh (página e `/api`, ou o timer e uma navegação) não rotacionam
 * o token duas vezes.
 */
export function refreshAccessToken(
  refreshToken: string
): Promise<TokenRefreshResult> {
  const existing = refreshFlights.get(refreshToken)
  if (existing) return existing

  const flight = refreshAccessTokenOnce(refreshToken).finally(() => {
    refreshFlights.delete(refreshToken)
  })
  refreshFlights.set(refreshToken, flight)
  return flight
}
