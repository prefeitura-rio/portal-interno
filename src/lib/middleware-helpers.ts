import type { HeimdallUser } from '@/types/heimdall-roles'
import { type NextRequest, NextResponse } from 'next/server'
import { REDIRECT_WHEN_UNAUTHORIZED_ROUTE } from '../constants/url'
import {
  AUTH_COOKIE_CONFIG,
  HEIMDALL_USER_COOKIE_NAME,
  getSessionCookieConfig,
} from './auth-cookie-config'
import { logoutFromKeycloak } from './auth-logout'
import { isBrokerLogoutEnabled } from './broker-logout'
import { resolveHeimdallUser } from './heimdall-user-cache'
import { getLogUserRef, redactCpfForLog } from './log-user-ref'
import { handleSsoLogout } from './sso-logout'
import {
  accessNeedsRefresh,
  accessStillUsable,
  refreshAccessToken,
  refreshStillValid,
} from './token-refresh'

type HeimdallUserFromApi = {
  id: number
  cpf: string
  display_name?: string
  groups?: string[]
  roles?: string[]
}

async function fetchHeimdallUserFromApi(
  accessToken: string
): Promise<HeimdallUser | null> {
  const userRef = await getLogUserRef(accessToken)
  const requestId = Math.random().toString(36).substring(7)

  try {
    const baseUrl = process.env.HEIMDALL_BASE_API_URL

    if (!baseUrl) {
      console.error(
        `[${userRef}] [${requestId}] HEIMDALL_BASE_API_URL is not set`
      )
      return null
    }

    // Construct the URL for Heimdall user info endpoint
    const normalizedBaseUrl = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
    const apiUrl = new URL('api/v1/users/me', normalizedBaseUrl)

    // Make the request to Heimdall API with timeout
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 10000) // 10 second timeout

    try {
      const response = await fetch(apiUrl.toString(), {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        // Add cache control to avoid stale data
        cache: 'no-store',
        signal: controller.signal,
      })

      clearTimeout(timeoutId)

      if (!response.ok) {
        const errorText = await response
          .text()
          .catch(() => 'Unable to read error body')
        console.error(
          `[${userRef}] [${requestId}] Heimdall API returned status ${response.status}. Error body:`,
          redactCpfForLog(errorText)
        )
        return null
      }

      const data = (await response.json()) as HeimdallUserFromApi
      const user: HeimdallUser = {
        id: data.id,
        cpf: data.cpf,
        display_name: data.display_name,
        groups: data.groups,
        roles: data.roles,
      }

      return user
    } catch (fetchError) {
      clearTimeout(timeoutId)

      if (fetchError instanceof Error && fetchError.name === 'AbortError') {
        console.error(
          `[${userRef}] [${requestId}] Heimdall API request timed out after 10 seconds`
        )
      } else {
        console.error(
          `[${userRef}] [${requestId}] Fetch error when calling Heimdall API:`,
          fetchError instanceof Error ? fetchError.message : String(fetchError),
          fetchError instanceof Error ? fetchError.stack : ''
        )
      }
      return null
    }
  } catch (error) {
    console.error(
      `[${userRef}] [${requestId}] Error fetching user from Heimdall in middleware:`,
      error instanceof Error ? error.message : String(error),
      error instanceof Error ? error.stack : ''
    )
    return null
  }
}

export async function getUserFromHeimdallWithCache(
  request: NextRequest,
  response: NextResponse,
  accessToken: string
): Promise<HeimdallUser | null> {
  // O cookie heimdall_user vinha do cliente sem assinatura e não é mais lido:
  // os papéis vêm só do Heimdall (ou do cache do servidor, chaveado pelo
  // próprio access_token). Um cookie legado ou forjado é apagado.
  if (request.cookies.has(HEIMDALL_USER_COOKIE_NAME)) {
    response.cookies.set(HEIMDALL_USER_COOKIE_NAME, '', {
      ...AUTH_COOKIE_CONFIG,
      maxAge: 0,
    })
  }

  return resolveHeimdallUser(accessToken, () =>
    fetchHeimdallUserFromApi(accessToken)
  )
}

const RENEW_SKIP_PATHS = new Set(['/unauthorized', '/login-error'])

export interface SessionCookies {
  accessToken: string
  refreshToken: string
  idToken?: string
}

export type SessionRenewal =
  | { action: 'none' }
  | { action: 'redirect'; response: NextResponse }
  | { action: 'dead'; response: NextResponse }
  | { action: 'unavailable' }

/**
 * Substitui access, refresh e id token no header `Cookie` encaminhado ao
 * handler. O `cookies()` da rota lê esse header, não o `Set-Cookie` da
 * resposta.
 */
export function cookieHeaderWithSession(
  current: string | null,
  session: SessionCookies
): string {
  const kept: string[] = []
  if (current) {
    for (const part of current.split(';')) {
      const trimmed = part.trim()
      if (!trimmed) continue
      const eq = trimmed.indexOf('=')
      const name = eq === -1 ? trimmed : trimmed.slice(0, eq)
      if (
        name === 'access_token' ||
        name === 'refresh_token' ||
        name === 'id_token'
      ) {
        continue
      }
      kept.push(trimmed)
    }
  }
  kept.push(`access_token=${session.accessToken}`)
  kept.push(`refresh_token=${session.refreshToken}`)
  if (session.idToken) kept.push(`id_token=${session.idToken}`)
  return kept.join('; ')
}

export function writeSessionCookies(
  response: NextResponse,
  session: SessionCookies
): void {
  const config = getSessionCookieConfig(
    session.accessToken,
    session.refreshToken
  )
  response.cookies.set('access_token', session.accessToken, config)
  response.cookies.set('refresh_token', session.refreshToken, config)
  if (session.idToken) {
    response.cookies.set('id_token', session.idToken, config)
  }
}

/**
 * Access vencido (ou a menos de 60 s), ou ausente com refresh ainda válido,
 * vira um 307 para a mesma URL com os cookies novos. `next()` deixaria o
 * render e o Heimdall no JWT velho.
 *
 * `dead` é sessão que o Keycloak recusou (ou refresh sem `exp` no futuro):
 * logout SSO, como antes. Rede, timeout e 5xx não derrubam a sessão. Se o
 * access ainda vale, a request segue. Se já venceu, `unavailable` (503) sem
 * apagar cookie, para a próxima navegação tentar de novo.
 */
export async function evaluateSessionRenewal(
  request: NextRequest
): Promise<SessionRenewal> {
  const path = request.nextUrl.pathname
  if (RENEW_SKIP_PATHS.has(path)) return { action: 'none' }

  const accessToken = request.cookies.get('access_token')?.value
  const refreshToken = request.cookies.get('refresh_token')?.value

  if (!accessToken && !refreshToken) return { action: 'none' }
  if (accessToken && !accessNeedsRefresh(accessToken)) return { action: 'none' }
  if (!refreshToken || !refreshStillValid(refreshToken)) {
    return { action: 'dead', response: await handleSsoLogout(request, 'login') }
  }

  const refreshed = await refreshAccessToken(refreshToken)
  if (!refreshed.success || !refreshed.accessToken) {
    if (refreshed.failureKind === 'transient') {
      if (accessStillUsable(accessToken)) return { action: 'none' }
      return { action: 'unavailable' }
    }
    console.error('[AUTH_MIDDLEWARE] Token refresh rejected', {
      path,
      error: refreshed.error,
    })
    return { action: 'dead', response: await handleSsoLogout(request, 'login') }
  }

  const refreshToStore = refreshed.newRefreshToken ?? refreshToken
  const idToken = refreshed.newIdToken ?? request.cookies.get('id_token')?.value
  const session: SessionCookies = {
    accessToken: refreshed.accessToken,
    refreshToken: refreshToStore,
    idToken,
  }

  // Token novo ainda dentro da folga: um 307 voltaria a renovar para sempre.
  // Revoga o refresh que o Keycloak acabou de emitir e faz o logout SSO.
  if (accessNeedsRefresh(refreshed.accessToken)) {
    if (!isBrokerLogoutEnabled()) {
      await logoutFromKeycloak(refreshToStore)
    }
    return { action: 'dead', response: await handleSsoLogout(request, 'login') }
  }

  const response = NextResponse.redirect(request.nextUrl.clone(), 307)
  writeSessionCookies(response, session)
  response.headers.set('Cache-Control', 'private, no-store')
  return { action: 'redirect', response }
}

export async function handleUnauthorizedUser(
  request: NextRequest
): Promise<NextResponse> {
  // Redirect to unauthorized page
  const redirectUrl = request.nextUrl.clone()
  redirectUrl.pathname = REDIRECT_WHEN_UNAUTHORIZED_ROUTE
  return NextResponse.redirect(redirectUrl)
}
