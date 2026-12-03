import { handleSsoLogout } from '@/lib/sso-logout'
import type { NextRequest } from 'next/server'

/**
 * `GET /api/auth/sso-logout`: encerra a sessão SSO do Keycloak por navegação
 * de topo e devolve o navegador a `/api/auth/login` (com `state` novo).
 * A query string é ignorada. Pré-carregamentos recebem 503 sem efeito.
 *
 * No Google Chrome o "Sair" chega aqui depois do logout do Gov.br no iframe.
 * A falha de renovação de token também chega aqui, sem passar pelo 204.
 */
export async function GET(request: NextRequest) {
  return handleSsoLogout(request, 'login')
}
