import type { HeimdallUser } from '@/types/heimdall-roles'
import { type NextRequest, NextResponse } from 'next/server'
import { REDIRECT_WHEN_UNAUTHORIZED_ROUTE } from '../constants/url'
import {
  AUTH_COOKIE_CONFIG,
  HEIMDALL_USER_COOKIE_NAME,
  getAccessTokenCookieConfig,
  getIdTokenCookieConfig,
  getRefreshTokenCookieConfig,
} from './auth-cookie-config'
import { resolveHeimdallUser } from './heimdall-user-cache'
import { getLogUserRef, redactCpfForLog } from './log-user-ref'
import { handleSsoLogout } from './sso-logout'
import { refreshAccessToken } from './token-refresh'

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

export async function handleExpiredToken(
  request: NextRequest,
  refreshToken: string | undefined,
  requestHeaders?: Headers
): Promise<NextResponse> {
  // Try to refresh the token if we have a refresh token
  if (refreshToken) {
    const refreshResult = await refreshAccessToken(refreshToken)

    if (refreshResult.success && refreshResult.accessToken) {
      // Token refresh successful, create response with new tokens. A página
      // segue para a renderização, então leva os cabeçalhos da requisição que
      // o middleware montou (o nonce e a CSP: DEV-1072)
      const response = NextResponse.next(
        requestHeaders ? { request: { headers: requestHeaders } } : undefined
      )

      // Set new tokens in cookies
      response.cookies.set(
        'access_token',
        refreshResult.accessToken,
        getAccessTokenCookieConfig(refreshResult.accessToken)
      )

      if (refreshResult.newRefreshToken) {
        response.cookies.set(
          'refresh_token',
          refreshResult.newRefreshToken,
          getRefreshTokenCookieConfig(refreshResult.newRefreshToken)
        )
      }

      const idToken =
        refreshResult.newIdToken ?? request.cookies.get('id_token')?.value
      if (idToken) {
        response.cookies.set(
          'id_token',
          idToken,
          getIdTokenCookieConfig(refreshResult.newRefreshToken ?? refreshToken)
        )
      }

      return response
    }
  }

  // Falha de renovação faz o logout SSO aqui mesmo: apaga a sessão e segue ao
  // logout do Keycloak, que volta ao login (PREF-756; o 204 de
  // /api/auth/logout deixava a tela em branco). Não redireciona ao
  // /api/auth/sso-logout: numa navegação que começou em outra origem (link de
  // e-mail), o redirecionamento chegaria lá cross-site e a checagem de origem
  // das rotas de logout o recusaria (DEV-980).
  return handleSsoLogout(request, 'login')
}

export async function handleUnauthorizedUser(
  request: NextRequest
): Promise<NextResponse> {
  // Redirect to unauthorized page
  const redirectUrl = request.nextUrl.clone()
  redirectUrl.pathname = REDIRECT_WHEN_UNAUTHORIZED_ROUTE
  return NextResponse.redirect(redirectUrl)
}
