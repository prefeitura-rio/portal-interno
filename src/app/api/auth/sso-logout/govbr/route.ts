import { handleSsoLogout } from '@/lib/sso-logout'
import type { NextRequest } from 'next/server'

/**
 * `GET /api/auth/sso-logout/govbr`: o mesmo que `/api/auth/sso-logout`, mas o
 * Keycloak segue para o logout do Gov.br por navegação de topo
 * (app → Keycloak → Gov.br).
 *
 * Usado pelo "Sair" fora do Google Chrome: nesses navegadores o iframe oculto
 * não leva o cookie do Gov.br. Sem a URL de retorno cadastrada no Gov.br
 * (INFRAVPIA-322), o usuário termina em `servicos.acesso.gov.br`, deslogado.
 * Sem Gov.br configurado, termina no login do admin.
 */
export async function GET(request: NextRequest) {
  return handleSsoLogout(request, 'govbr')
}
