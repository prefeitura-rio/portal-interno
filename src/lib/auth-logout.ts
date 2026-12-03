import { LOGIN_ROUTE } from '@/constants/url'
import type { NextRequest, NextResponse } from 'next/server'
import {
  AUTH_COOKIE_CONFIG,
  HEIMDALL_USER_COOKIE_NAME,
} from './auth-cookie-config'

const KEYCLOAK_LOGOUT_TIMEOUT_MS = 5000

const AUTH_COOKIE_NAMES = ['access_token', 'refresh_token', 'id_token'] as const

/**
 * Resultado da revogação do refresh token no Keycloak.
 * Nenhum resultado impede o logout local.
 */
export type KeycloakRevokeResult =
  | 'revoked'
  | 'rejected'
  | 'error'
  | 'missing_credentials'

export async function logoutFromKeycloak(
  refreshToken: string
): Promise<KeycloakRevokeResult> {
  const logoutUrl = `${process.env.NEXT_PUBLIC_IDENTIDADE_CARIOCA_BASE_URL}/logout`
  const clientId = process.env.NEXT_PUBLIC_IDENTIDADE_CARIOCA_CLIENT_ID
  const clientSecret = process.env.IDENTIDADE_CARIOCA_CLIENT_SECRET

  if (!clientId || !clientSecret) {
    console.error('Missing Keycloak client ID or secret')
    return 'missing_credentials'
  }

  const params = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
  })
  try {
    const response = await fetch(logoutUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params,
      signal: AbortSignal.timeout(KEYCLOAK_LOGOUT_TIMEOUT_MS),
    })
    if (!response.ok) {
      console.error(`Keycloak logout failed with status ${response.status}`)
      return 'rejected'
    }
    return 'revoked'
  } catch (e) {
    console.error('Error logging out from Keycloak:', e)
    return 'error'
  }
}

/**
 * Apaga os cookies de sessão com os mesmos atributos usados para criá-los.
 * Com atributos diferentes o navegador manteria o cookie antigo.
 */
export function clearAuthCookies(
  response: NextResponse,
  options: { keepIdToken?: boolean } = {}
): NextResponse {
  for (const name of AUTH_COOKIE_NAMES) {
    if (name === 'id_token' && options.keepIdToken) continue
    response.cookies.set(name, '', { ...AUTH_COOKIE_CONFIG, maxAge: 0 })
  }
  response.cookies.set(HEIMDALL_USER_COOKIE_NAME, '', {
    ...AUTH_COOKIE_CONFIG,
    maxAge: 0,
  })
  return response
}

/**
 * `true` quando o navegador está só pré-carregando a URL (prefetch,
 * prerender, sugestões da barra de endereço), e não navegando de fato.
 * Endpoints de logout por GET não devem ter efeito nesses casos.
 */
export function isSpeculativeRequest(request: NextRequest): boolean {
  const secPurpose = request.headers.get('sec-purpose')?.toLowerCase() ?? ''
  const purpose = request.headers.get('purpose')?.toLowerCase() ?? ''
  const xMoz = request.headers.get('x-moz')?.toLowerCase() ?? ''
  return (
    secPurpose.includes('prefetch') ||
    secPurpose.includes('prerender') ||
    purpose === 'prefetch' ||
    xMoz === 'prefetch'
  )
}

const OIDC_PATH_SUFFIX = '/protocol/openid-connect'

function issuerFromBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/, '')
  return trimmed.endsWith(OIDC_PATH_SUFFIX)
    ? trimmed.slice(0, -OIDC_PATH_SUFFIX.length)
    : trimmed
}

function readIssuer(idToken: string): string | null {
  const payload = idToken.split('.')[1]
  if (!payload) return null
  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/')
    const json = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4))
    const { iss } = JSON.parse(json) as { iss?: unknown }
    return typeof iss === 'string' ? iss : null
  } catch {
    return null
  }
}

/**
 * `true` quando o `iss` do `id_token` é o emissor configurado em
 * `NEXT_PUBLIC_IDENTIDADE_CARIOCA_BASE_URL`. Só lê o payload, não valida a
 * assinatura: quem valida é o Keycloak. Serve para não mandar um `id_token`
 * de outro emissor (por exemplo, um cookie da v1 depois da troca para a v2),
 * porque o Keycloak responde 400 a um `id_token_hint` que não reconhece.
 */
function isIdTokenFromIssuer(idToken: string, baseUrl: string): boolean {
  return readIssuer(idToken) === issuerFromBaseUrl(baseUrl)
}

/**
 * URL http(s) absoluta, ou `null`. `localhost:3000` (sem esquema) o parser
 * trata como esquema `localhost:`; o Keycloak devolve isso no `Location` e o
 * navegador não sai da página de logout.
 */
export function absoluteHttpUrl(value: string | undefined): string | null {
  const trimmed = value?.trim()
  if (!trimmed) return null
  try {
    const url = new URL(trimmed)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return url.toString()
  } catch {
    return null
  }
}

/**
 * URL absoluta de `/api/auth/login` na origem do portal.
 *
 * Sai de `NEXT_PUBLIC_IDENTIDADE_CARIOCA_REDIRECT_URI` (a URL pública
 * cadastrada no Keycloak). Sem ela, usa `fallbackOrigin` (a requisição).
 * `null` quando nenhuma das duas é uma URL http(s).
 */
export function buildPortalLoginUrl(fallbackOrigin?: string): string | null {
  const redirectUri = process.env.NEXT_PUBLIC_IDENTIDADE_CARIOCA_REDIRECT_URI
  if (redirectUri) {
    const redirect = absoluteHttpUrl(redirectUri)
    if (redirect) {
      return new URL(LOGIN_ROUTE, redirect).toString()
    }
  }
  if (fallbackOrigin) {
    try {
      return new URL(LOGIN_ROUTE, fallbackOrigin).toString()
    } catch {
      return null
    }
  }
  return null
}

/**
 * URL do logout do Keycloak por navegação de topo. Ao contrário do
 * `logoutFromKeycloak`, encerra a sessão SSO pelo cookie do Keycloak, então
 * funciona mesmo depois que o refresh token expirou.
 *
 * O destino vem sempre do ambiente (login do admin ou logout do Gov.br),
 * nunca da requisição. `null` quando o Keycloak ou o destino não estão
 * configurados.
 *
 * Sem `id_token_hint`, o Keycloak 18+ (Identidade Carioca v2) mostra uma tela
 * de confirmação. Com o `id_token` da sessão o logout é direto, mesmo com o
 * token já expirado. Um hint que o Keycloak não reconhece derruba o logout
 * com 400, na v1 e na v2; por isso o hint só vai quando o `iss` é o emissor
 * configurado. Sem hint (sessão antiga ou emissor diferente), a URL sai sem ele.
 */
export function buildKeycloakLogoutUrl(
  postLogoutRedirectUri: string | undefined,
  idTokenHint?: string
): string | null {
  const baseUrl = process.env.NEXT_PUBLIC_IDENTIDADE_CARIOCA_BASE_URL?.trim()
  const redirectUri = absoluteHttpUrl(postLogoutRedirectUri)
  if (!baseUrl || !redirectUri) return null

  const params = new URLSearchParams()
  const clientId = process.env.NEXT_PUBLIC_IDENTIDADE_CARIOCA_CLIENT_ID
  if (clientId) params.set('client_id', clientId)
  if (idTokenHint && isIdTokenFromIssuer(idTokenHint, baseUrl)) {
    params.set('id_token_hint', idTokenHint)
  }
  params.set('post_logout_redirect_uri', redirectUri)

  return `${baseUrl}/logout?${params.toString()}`
}
