import {
  clearAuthCookies,
  isSpeculativeRequest,
  logoutFromKeycloak,
} from '@/lib/auth-logout'
import { type NextRequest, NextResponse } from 'next/server'

/**
 * `GET /api/auth/logout`: revoga o refresh token, apaga os cookies da
 * aplicação e responde 204. O `id_token` fica para o SSO logout que vem logo
 * depois (ele é o `id_token_hint` do Keycloak) e é apagado lá.
 *
 * Os cookies da aplicação são apagados mesmo com o Keycloak indisponível.
 * Quem navega para cá no clique de "Sair" segue para `/api/auth/sso-logout`:
 * esta rota sozinha não encerra o cookie SSO do navegador.
 */
export async function GET(request: NextRequest) {
  if (isSpeculativeRequest(request)) {
    return new NextResponse(null, {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    })
  }

  const refreshToken = request.cookies.get('refresh_token')?.value
  if (refreshToken) {
    await logoutFromKeycloak(refreshToken)
  }

  return clearAuthCookies(
    new NextResponse(null, {
      status: 204,
      headers: { 'Cache-Control': 'no-store' },
    }),
    { keepIdToken: true }
  )
}
