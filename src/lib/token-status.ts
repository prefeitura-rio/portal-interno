import { jwtDecode } from 'jwt-decode'
import { isJwtExpired } from './jwt-utils'

/**
 * Corpo de GET /api/auth/token-status.
 *
 * Só metadados: os valores dos cookies HttpOnly `access_token` e
 * `refresh_token` nunca saem do servidor (achado de pentest vuln-0004).
 */
export interface TokenStatus {
  authenticated: boolean
  isExpired: boolean
  hasRefreshToken: boolean
  /** Expiração do access token em epoch ms, ou null quando não há token ou `exp` legível */
  expiresAt: number | null
  message: string
}

function getJwtExpiresAt(token: string): number | null {
  try {
    const { exp } = jwtDecode<{ exp?: unknown }>(token)
    return typeof exp === 'number' && Number.isFinite(exp) ? exp * 1000 : null
  } catch {
    return null
  }
}

export function buildTokenStatus(
  accessToken: string | undefined,
  refreshToken: string | undefined
): TokenStatus {
  const hasRefreshToken = Boolean(refreshToken)

  if (!accessToken) {
    return {
      authenticated: false,
      isExpired: true,
      hasRefreshToken,
      expiresAt: null,
      message: 'No access token found',
    }
  }

  const isExpired = isJwtExpired(accessToken)

  return {
    authenticated: !isExpired,
    isExpired,
    hasRefreshToken,
    expiresAt: getJwtExpiresAt(accessToken),
    message: isExpired ? 'Token expired' : 'Token valid',
  }
}

export function buildTokenStatusError(): TokenStatus {
  return {
    authenticated: false,
    isExpired: true,
    hasRefreshToken: false,
    expiresAt: null,
    message: 'Error checking token status',
  }
}

export type TokenRefreshAction = 'logout' | 'refresh' | 'none'

/** Folga do refresh proativo, alinhada a `ACCESS_REFRESH_LEEWAY_SECONDS`. */
export const TOKEN_REFRESH_LEEWAY_MS = 60_000

/**
 * Decide o refresh proativo a partir dos metadados do token-status.
 * Expirado sem refresh → logout. Expirado com refresh, ou a até
 * `refreshBeforeExpiryMs` da expiração → refresh. Senão nada.
 */
export function decideTokenRefreshAction(
  status: Pick<TokenStatus, 'isExpired' | 'hasRefreshToken' | 'expiresAt'>,
  now: number,
  refreshBeforeExpiryMs = TOKEN_REFRESH_LEEWAY_MS
): TokenRefreshAction {
  if (status.isExpired) {
    return status.hasRefreshToken ? 'refresh' : 'logout'
  }

  if (status.expiresAt === null) {
    return 'none'
  }

  const msUntilExpiry = status.expiresAt - now
  if (msUntilExpiry <= refreshBeforeExpiryMs && msUntilExpiry > 0) {
    return 'refresh'
  }

  return 'none'
}
