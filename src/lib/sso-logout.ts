import { LOGIN_ROUTE } from '@/constants/url'
import { type NextRequest, NextResponse } from 'next/server'
import {
  buildKeycloakLogoutUrl,
  buildPortalLoginUrl,
  clearAuthCookies,
  isSpeculativeRequest,
  logoutFromKeycloak,
} from './auth-logout'
import { isBrokerLogoutEnabled } from './broker-logout'
import { buildGovbrLogoutUrl } from './govbr-logout'

/**
 * Para onde o navegador vai depois do logout do Keycloak:
 *
 * - `login`: o login do admin (`GET /api/auth/sso-logout`), que grava um
 *   `state` novo.
 * - `govbr`: o logout do Gov.br por navegação de topo
 *   (`GET /api/auth/sso-logout/govbr`). Sem Gov.br configurado, o login.
 */
export type SsoLogoutFinalTarget = 'login' | 'govbr'

/**
 * Apaga os cookies da aplicação, revoga o refresh token se ainda existir e
 * redireciona (303) para o logout do Keycloak por navegação de topo, que
 * encerra a sessão SSO e segue para o destino final. Sem Keycloak
 * configurado, vai direto para o destino final.
 *
 * Os destinos vêm só do ambiente; a query string é ignorada de propósito,
 * para os endpoints nunca se tornarem open redirect.
 *
 * Pré-carregamentos do navegador (prefetch/prerender) recebem 503 sem efeito
 * nenhum, para o usuário não ser deslogado sem ter clicado em "Sair". Tem de
 * ser um status fora de 2xx: o Chrome guarda um prefetch 2xx (inclusive 204)
 * e o reaproveita na navegação real, que então não chegaria aqui.
 */
export async function handleSsoLogout(
  request: NextRequest,
  finalTarget: SsoLogoutFinalTarget
): Promise<NextResponse> {
  if (isSpeculativeRequest(request)) {
    return new NextResponse(null, {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    })
  }

  // Logout pelo broker: a sessão do Keycloak precisa chegar viva ao logout no
  // navegador, que passa pelo Gov.br (ver `@/lib/broker-logout`).
  const brokerLogout = isBrokerLogoutEnabled()

  const refreshToken = request.cookies.get('refresh_token')?.value
  if (refreshToken && !brokerLogout) {
    await logoutFromKeycloak(refreshToken)
  }

  const loginUrl =
    buildPortalLoginUrl(new URL(request.url).origin) ??
    new URL(LOGIN_ROUTE, request.url).toString()
  const govbrLogoutUrl =
    finalTarget === 'govbr' && !brokerLogout ? buildGovbrLogoutUrl() : null

  const idToken = request.cookies.get('id_token')?.value
  const keycloakLogoutUrl = buildKeycloakLogoutUrl(
    govbrLogoutUrl ?? loginUrl,
    idToken
  )
  const destination = keycloakLogoutUrl ?? govbrLogoutUrl ?? loginUrl

  const response = clearAuthCookies(NextResponse.redirect(destination, 303))
  response.headers.set('Cache-Control', 'no-store')
  return response
}
